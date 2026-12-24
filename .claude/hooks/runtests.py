#!/usr/bin/env python3
"""Chạy lệnh test, trả về bản tóm tắt gọn thay vì toàn bộ output, và cache theo trạng thái cây code.

Dùng:
  runtests.py [--by ROLE] [--timeout 600] [--force] [--tail 25] -- <lệnh test...>

Vì sao: output test thô là phần tốn token và thời gian nhất. Script này
  1. không bao giờ in cả output: chỉ in kết quả, các dòng lỗi chính, và đuôi output khi fail;
  2. lưu output đầy đủ vào .claude/logs/tests/<ts>.log để đọc bằng grep/sed khi cần;
  3. nếu cùng lệnh chạy trên cùng trạng thái code đã chạy trước đó thì trả kết quả cache (không chạy lại).
     Dùng --force cho test flaky hoặc phụ thuộc môi trường.
  4. ghi tests.jsonl để phân tích thời gian/chi phí test.
  5. xếp hàng test: tối đa SLOTS (2) lượt test chạy cùng lúc trong dự án, tính chung mọi worktree; một worktree
     chỉ một lượt. Khoá fcntl.flock nằm ở <git-common-dir> (không phải git repo: .claude/logs/playwright*.lock):
       runtests.lock, runtests.2.lock...  các chỗ chạy; người đang giữ ghi ở file cùng tên thêm đuôi .json
       runtests.wt-<băm>.lock             khoá riêng của worktree, lấy trước khi xếp hàng
       runtests.queue.lock                hàng đợi: chỉ người đứng đầu được lấy chỗ, nên không deadlock
     Chưa tới lượt thì in các lượt đang giữ chỗ rồi chờ.
       - RUNTESTS_SLOTS=<n> đổi số chỗ (tối thiểu 1). RUNTESTS_SLOTS=1: lượt đó chạy một mình, tức là lấy đủ mọi
         chỗ và giữ luôn hàng đợi tới khi xong. Dùng khi đo hiệu năng hoặc chạy bài nhạy thời gian.
       - Bản cũ (một khoá) chỉ biết runtests.lock: vẫn tính là một chỗ, cùng worktree thì đợi nó xong.
       - Dự án là CLAUDE_PROJECT_DIR (không đặt thì thư mục hiện tại); nếu đó là submodule thì tính theo repo cha.
       - Ngoại lệ duy nhất: lệnh chỉ gồm typecheck/build/lint thì chạy ngay, không cần khoá.
       - Cache có sẵn thì trả ngay, không chờ. Lấy được chỗ sau khi chờ thì kiểm lại cache.
       - Thời gian chờ không tính vào --timeout; ghi riêng vào "waited_s" trong tests.jsonl.
       - Chỉ tiến trình python này giữ khoá, nên nó chết là khoá nhả. Hết giờ, bị ngắt hay bị kill thì cả cây
         tiến trình test cũng bị dọn (bị kill -9 thì một tiến trình canh nhỏ dọn thay).
  6. nếu dự án có .nvmrc (vd 20.19.5 hoặc v20.19.5) và tồn tại ~/.nvm/versions/node/v<ver>/bin thì đưa thư mục đó
     lên đầu PATH của lệnh con (kể cả các tiến trình con như webServer của Playwright), không có thì giữ nguyên PATH.
  7. ghép lệnh: một đối số -> chạy nguyên chuỗi (shell); nhiều đối số -> shlex.join; bỏ "--" đầu.
"""
import argparse
import fcntl
import glob
import hashlib
import json
import os
import re
import shlex
import signal
import subprocess
import sys
import time
from datetime import datetime, timezone

SLOTS = 2  # số lượt test chạy cùng lúc trong dự án; đổi tạm bằng biến môi trường RUNTESTS_SLOTS
EXCLUDES = [":!.claude", ":!PLAN.md", ":!HANDOFF.md", ":!REVIEW.md"]
FAIL_RE = re.compile(
    r"(FAIL|FAILED|ERROR|Error:|Traceback|AssertionError|panic:|--- FAIL|✗|✘|npm ERR|error\[)", re.I
)


def sh(args, cwd):
    return subprocess.run(args, cwd=cwd, capture_output=True, text=True, errors="replace")


def node_env(root):
    """Env cho lệnh con: Node theo .nvmrc của dự án (nếu có và đã cài qua nvm), loại biến trỏ về node khác."""
    env = dict(os.environ)
    try:
        ver = open(os.path.join(root, ".nvmrc"), encoding="utf-8").read().strip().lstrip("vV")
    except Exception:
        return env
    if not re.fullmatch(r"\d+(\.\d+){0,2}", ver):
        return env
    base = os.path.join(os.path.expanduser("~"), ".nvm", "versions", "node")
    cands = [os.path.join(base, "v" + ver, "bin")]
    if ver.count(".") < 2 and os.path.isdir(base):  # "20" hoặc "20.19": lấy bản mới nhất khớp tiền tố
        def key(n):
            return [int(x) for x in n[1:].split(".") if x.isdigit()]
        cands = [os.path.join(base, n, "bin") for n in sorted(os.listdir(base), key=key, reverse=True)
                 if n.startswith("v" + ver + ".") or n == "v" + ver]
    for b in cands:
        if os.path.isfile(os.path.join(b, "node")):
            # chỉ bỏ các thư mục node do trình quản lý phiên bản (nvm/fnm/volta) thêm vào, giữ /usr/bin... nguyên
            parts = [p for p in env.get("PATH", "").split(os.pathsep)
                     if p and not re.search(r"(\.nvm/versions|fnm_multishells|\.fnm|\.volta)", p)]
            env["PATH"] = os.pathsep.join([b] + parts)
            for k in ("npm_node_execpath", "NODE", "npm_execpath"):
                env.pop(k, None)
            break
    return env


def tree_hash(root):
    """Băm trạng thái code (HEAD + diff + file chưa track), bỏ qua .claude và các file handoff."""
    try:
        head = sh(["git", "rev-parse", "HEAD"], root)
        if head.returncode != 0:
            return None
        h = hashlib.sha256()
        h.update(head.stdout.encode())
        h.update(sh(["git", "diff", "HEAD", "--", "."] + EXCLUDES, root).stdout.encode())
        un = sh(["git", "ls-files", "-o", "--exclude-standard", "--", "."] + EXCLUDES, root).stdout.splitlines()
        for f in sorted(un):
            h.update(f.encode())
            try:
                with open(os.path.join(root, f), "rb") as fh:
                    h.update(fh.read())
            except Exception:
                pass
        return h.hexdigest()[:16]
    except Exception:
        return None


BUILD_SCRIPT_RE = re.compile(r"(typecheck|type-check|build|lint)(:[\w-]+)*")
HELPERS = {"cd", "echo", "true", "tail", "head", "grep", "cat"}


def needs_lock(cmdline):
    """False chỉ khi lệnh gồm toàn typecheck/build/lint. Không chắc thì coi là test (phải giữ khoá)."""
    line = re.sub(r"\d?>&\d", " ", cmdline)
    if re.search(r"[`()<>]", line):
        return True
    found = False
    for seg in re.split(r"&&|\|\||[;|\n]", line):
        if "&" in seg:
            return True
        try:
            tok = shlex.split(seg)
        except ValueError:
            return True
        while tok and re.match(r"[A-Za-z_]\w*=", tok[0]):
            tok.pop(0)
        if not tok or tok[0] in HELPERS:
            continue
        words = [t for t in tok[1:] if not t.startswith("-")]
        if tok[0] in ("npm", "pnpm", "yarn"):
            name = words[words.index("run") + 1:][:1] if "run" in words else []
            ok = bool(name and BUILD_SCRIPT_RE.fullmatch(name[0]) and "test" not in name[0])
        else:
            if tok[0] == "npx":
                tok = words
            ok = bool(tok) and (tok[0] in ("tsc", "eslint") or tok[:2] == ["vite", "build"])
        if not ok:
            return True
        found = True
    return not found


def slot_count():
    try:
        return max(1, int(os.environ.get("RUNTESTS_SLOTS") or SLOTS))
    except ValueError:
        return SLOTS


def git_out(cwd, opt):
    try:
        p = sh(["git", "rev-parse", opt], cwd)
        return p.stdout.strip() if p.returncode == 0 else ""
    except OSError:
        return ""


def worktree_top(root):
    """Gốc worktree chứa root; root nằm trong submodule thì lấy worktree của repo cha."""
    top = os.path.abspath(root)
    parent = git_out(top, "--show-superproject-working-tree")
    while parent:
        top, parent = parent, git_out(parent, "--show-superproject-working-tree")
    return os.path.realpath(git_out(top, "--show-toplevel") or top)


def lock_path(top, logs):
    """Chỗ thứ nhất, chung cho mọi worktree. Các khoá khác đặt tên theo nó."""
    common = git_out(top, "--git-common-dir")
    if common:
        return os.path.join(os.path.realpath(os.path.join(top, common)), "runtests.lock")
    return os.path.join(logs, "playwright.lock")


def side_path(path, name):
    return f"{path[:-len('.lock')]}.{name}.lock"


def slot_paths(path, n):
    return [path] + [side_path(path, i) for i in range(2, n + 1)]


def all_slots(path):
    """Mọi chỗ có thể đang được giữ, kể cả chỗ do lượt có RUNTESTS_SLOTS lớn hơn tạo ra."""
    paths = slot_paths(path, SLOTS)
    pat = re.escape(path[:-len(".lock")]) + r"\.\d+\.lock"
    extra = glob.glob(glob.escape(path[:-len(".lock")]) + ".*.lock")
    return paths + sorted(p for p in extra if re.fullmatch(pat, p) and p not in paths)


def read_holder(path):
    """Thông tin người giữ chỗ, hoặc None nếu chưa kịp ghi hay là của người đã chết."""
    try:
        with open(path + ".json", encoding="utf-8") as f:
            h = json.load(f)
        os.kill(h["pid"], 0)
        return h
    except (OSError, ValueError, KeyError, TypeError):
        return None


def holders_text(path):
    for _ in range(5):
        held = {h["pid"]: h for h in map(read_holder, all_slots(path)) if h}
        if held:
            break
        time.sleep(0.2)
    out = []
    for h in held.values():
        s = max(0, int(time.time() - h.get("started", time.time())))
        cmd = " ".join(str(h.get("cmd", "?")).split())
        cmd = cmd if len(cmd) <= 120 else cmd[:117] + "..."
        solo = " [chạy một mình]" if h.get("solo") else ""
        out.append(f"{h.get('worktree', '?')} ({h.get('by', '?')}, pid {h['pid']}){solo}: {cmd}"
                   f" | đã chạy {s // 60}m{s % 60:02d}s")
    return " ; ".join(out) or "một lượt test khác (chưa rõ thông tin)"


def try_lock(path):
    """File đang giữ khoá, hoặc None nếu người khác giữ. Tiến trình con không thừa kế file này."""
    fh = open(path, "a", encoding="utf-8")
    try:
        fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return fh
    except BlockingIOError:
        fh.close()
        return None


def acquire(held, path, top, info):
    """Lấy khoá worktree, rồi tới lượt trong hàng đợi thì lấy chỗ. Trả số giây đã chờ.

    held nhận dần (file khoá, đường dẫn) để người gọi luôn nhả được, kể cả khi bị ngắt lúc đang chờ.
    """
    n = slot_count()
    info = dict(info, pid=os.getpid(), solo=n == 1)
    t0, told = time.time(), set()

    def tell(why):
        if why not in told:
            told.add(why)
            print(f"ĐANG ĐỢI {why}, đang chạy: {holders_text(path)}", flush=True)

    def wait_lock(p, why):
        end = time.time() + 0.5  # khoá hàng đợi thường chỉ bị giữ vài ms, chưa cần báo
        fh = try_lock(p)
        while not fh and time.time() < end:
            time.sleep(0.05)
            fh = try_lock(p)
        if not fh:
            tell(why)
            fh = open(p, "a", encoding="utf-8")
            fcntl.flock(fh, fcntl.LOCK_EX)
        held.append((fh, p))

    def note(p):
        tmp = f"{p}.json.{os.getpid()}"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(dict(info, started=time.time()), f, ensure_ascii=False)
        os.replace(tmp, p + ".json")

    def waited():
        return max(0.1, round(time.time() - t0, 1)) if told else 0.0

    wt = side_path(path, "wt-" + hashlib.sha256(top.encode()).hexdigest()[:12])
    wait_lock(wt, "lượt trước của cùng worktree")
    queue = side_path(path, "queue")
    if n == 1:  # chạy một mình: giữ hàng đợi suốt lượt để không ai lấy chỗ mới
        wait_lock(queue, "lượt test")
        paths = all_slots(path)
        for p in paths:
            wait_lock(p, "mọi lượt khác xong để chạy một mình")
            note(p)
        for p in paths:
            note(p)
        return waited()

    while True:
        wait_lock(queue, "lượt test")
        unknown_until = time.time() + 2
        while True:
            old_same = False
            for p in slot_paths(path, n):
                fh = try_lock(p)
                if fh:
                    held.append((fh, p))
                    note(p)
                    drop(held, queue)
                    return waited()
                if p == path:
                    # Mình đang giữ khoá worktree, nên người cùng worktree ở chỗ thứ nhất chỉ có thể là bản cũ.
                    h = read_holder(path)
                    if h and worktree_top(str(h.get("worktree", ""))) == top:
                        old_same = True
                        break
                    if not h and time.time() < unknown_until:
                        break  # vừa lấy khoá, chưa kịp ghi thông tin
            else:  # đã thử hết, chỗ nào cũng có người
                tell("lượt test")
            if old_same:
                break
            time.sleep(0.2)
        # nhả hàng đợi cho worktree khác dùng chỗ còn trống trong lúc mình đợi bản cũ
        drop(held, queue)
        tell("lượt trước của cùng worktree (bản cũ)")
        time.sleep(1)


def drop(held, path):
    for item in [x for x in held if x[1] == path]:
        held.remove(item)
        item[0].close()


def release(held):
    while held:
        fh, p = held.pop()
        h = read_holder(p)
        if h and h["pid"] == os.getpid():
            try:
                os.unlink(p + ".json")
            except OSError:
                pass
        fh.close()


def proc_stat(pid):
    """(state, ppid, pgrp, session, starttime) từ /proc, hoặc None nếu tiến trình không còn."""
    try:
        with open(f"/proc/{pid}/stat", encoding="utf-8", errors="replace") as f:
            st = f.read().rsplit(")", 1)[1].split()
        return st[0], int(st[1]), int(st[2]), int(st[3]), st[19]
    except (OSError, IndexError):
        return None


def proc_tree(pid):
    """{(pid, starttime)} còn sống: con cháu của pid, cộng các tiến trình cùng nhóm/phiên với nó."""
    procs = {int(d): proc_stat(d) for d in os.listdir("/proc") if d.isdigit()}
    procs = {p: v for p, v in procs.items() if v}
    found = {p for p, v in procs.items() if p == pid or pid in v[2:4]}
    grew = True
    while grew:  # playwright tách server/trình duyệt sang nhóm riêng nên phải lần theo cha-con
        more = {p for p, v in procs.items() if v[1] in found} - found
        grew = bool(more)
        found |= more
    return {(p, procs[p][4]) for p in found if procs[p][0] != "Z"}


def alive(item):
    st = proc_stat(item[0])
    return bool(st) and st[0] != "Z" and st[4] == item[1]


def kill_tree(pid, grace):
    """SIGTERM cả cây, chờ tối đa grace giây rồi SIGKILL phần còn lại."""
    def send(items, sig):
        for it in items:
            if alive(it):
                try:
                    os.kill(it[0], sig)
                except OSError:
                    pass
    items = proc_tree(pid)
    if grace:
        send(items, signal.SIGTERM)
        end = time.time() + grace
        while time.time() < end and any(alive(i) for i in items):
            time.sleep(0.1)
    send(items | proc_tree(pid), signal.SIGKILL)


def start_guard(pid):
    """Tiến trình canh: nếu script này chết đột ngột (kill -9) thì dọn cây test. Không giữ khoá."""
    r, w = os.pipe()
    g = os.fork()
    if g:
        os.close(r)
        return g, w
    try:
        os.setsid()
        for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
            signal.signal(s, signal.SIG_IGN)
        null = os.open(os.devnull, os.O_RDWR)
        for fd in (0, 1, 2):
            os.dup2(null, fd)
        os.closerange(3, r)  # gồm cả file khoá và đầu ghi của ống
        os.closerange(r + 1, 4096)
        if not os.read(r, 1):
            kill_tree(pid, 0)
    finally:
        os._exit(0)


def stop_guard(guard):
    g, w = guard
    try:
        os.write(w, b"x")
    except OSError:
        pass
    os.close(w)
    os.waitpid(g, 0)


def run_cmd(cmdline, root, timeout):
    """Chạy lệnh trong phiên riêng; hết giờ hoặc bị ngắt thì dọn cả cây tiến trình. Trả (output, exit)."""
    p = subprocess.Popen(cmdline, shell=True, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         text=True, errors="replace", env=node_env(root), start_new_session=True)
    guard = None
    try:
        guard = start_guard(p.pid)
        try:
            out, err = p.communicate(timeout=timeout)
            return (out or "") + (err or ""), p.returncode
        except subprocess.TimeoutExpired:
            kill_tree(p.pid, 5)
            try:
                out, err = p.communicate(timeout=5)
            except subprocess.TimeoutExpired as e:
                out, err = e.stdout, e.stderr
            parts = [x.decode(errors="replace") if isinstance(x, bytes) else (x or "") for x in (out, err)]
            return "".join(parts) + f"\n[TIMEOUT sau {timeout}s]", 124
    except BaseException:
        kill_tree(p.pid, 5)
        raise
    finally:
        if guard:
            stop_guard(guard)


def on_signal(sig, _frame):
    for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(s, signal.SIG_IGN)  # đừng để tín hiệu thứ hai cắt ngang lúc dọn
    sys.exit(128 + sig)


def load_cache(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def summarize(output, code, tail):
    lines = output.splitlines()
    if code == 0:
        return "\n".join(lines[-5:])
    picked, seen = [], set()
    for ln in lines:
        if FAIL_RE.search(ln) and ln not in seen:
            seen.add(ln)
            picked.append(ln)
        if len(picked) >= 30:
            break
    tl = lines[-tail:]
    return "[dòng lỗi chính]\n" + "\n".join(picked) + "\n\n[đuôi output]\n" + "\n".join(tl)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--by", default="unknown")
    ap.add_argument("--timeout", type=int, default=600)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--tail", type=int, default=25)
    ap.add_argument("cmd", nargs=argparse.REMAINDER)
    a = ap.parse_args()
    cmd = a.cmd[1:] if a.cmd and a.cmd[0] == "--" else a.cmd
    if not cmd:
        print("thiếu lệnh test", file=sys.stderr)
        return 2
    cmdline = cmd[0] if len(cmd) == 1 else shlex.join(cmd)
    root = os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
    logs = os.path.join(root, ".claude", "logs")
    os.makedirs(os.path.join(logs, "tests"), exist_ok=True)
    cpath = os.path.join(logs, "test-cache.json")
    rec = {"ts": datetime.now(timezone.utc).isoformat(timespec="seconds"), "by": a.by, "cmd": cmdline}

    def lookup():
        th = tree_hash(root)
        key = hashlib.sha256((cmdline + "|" + (th or "")).encode()).hexdigest()[:16]
        rec["tree"] = th
        return th, key, (load_cache(cpath).get(key) if (th and not a.force) else None)

    for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(s, on_signal)
    th, key, hit = lookup()
    held, waited = [], 0.0
    try:
        if not hit and needs_lock(cmdline):
            top = worktree_top(root)
            lpath = lock_path(top, logs)
            try:
                waited = acquire(held, lpath, top, {"worktree": os.path.abspath(root), "cmd": cmdline, "by": a.by})
            except OSError as e:
                print(f"không dùng được khoá test {lpath}: {e}. Chưa chạy lệnh.", file=sys.stderr)
                return 2
            if waited:  # trong lúc chờ, code có thể đã đổi hoặc người khác đã chạy đúng lệnh này
                th, key, hit = lookup()
        rec["waited_s"] = waited
        if hit:
            text = (f"KẾT QUẢ (cache, cùng code và cùng lệnh đã chạy lúc {hit['ts']}): "
                    f"exit={hit['exit']} ({hit['duration_s']}s)\nlog đầy đủ: {hit['log']}\n{hit['summary']}")
            rec.update(cached=True, exit=hit["exit"], duration_s=0.0, saved_s=hit["duration_s"])
        else:
            t0 = time.time()
            out, code = run_cmd(cmdline, root, a.timeout)
            dur = round(time.time() - t0, 1)
            logf = os.path.join(logs, "tests", datetime.now().strftime("%Y%m%d-%H%M%S") + f"-{os.getpid()}.log")
            with open(logf, "w", encoding="utf-8") as f:
                f.write(f"$ {cmdline}\n\n{out}")
            summ = summarize(out, code, a.tail)
            q = f", đợi lượt {waited}s" if waited else ""
            text = f"KẾT QUẢ: exit={code} ({dur}s{q}, {len(out.splitlines())} dòng output)\nlog đầy đủ: {logf}\n{summ}"
            rec.update(cached=False, exit=code, duration_s=dur, out_lines=len(out.splitlines()))
            if th and code != 124:
                cache = load_cache(cpath)  # đọc lại: lượt khác có thể vừa ghi thêm
                cache[key] = {"ts": rec["ts"], "exit": code, "duration_s": dur, "log": logf, "summary": summ}
                tmp = f"{cpath}.{os.getpid()}"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(cache, f)
                os.replace(tmp, cpath)
    finally:
        release(held)
    rec["printed_chars"] = len(text)
    with open(os.path.join(logs, "tests.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    print(text)
    return 0 if rec["exit"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
