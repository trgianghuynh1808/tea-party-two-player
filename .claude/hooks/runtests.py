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
  5. lệnh chứa "playwright" chạy dưới khoá flock .claude/logs/playwright.lock (mỗi lúc chỉ một lệnh playwright).
  6. nếu dự án có .nvmrc (vd 20.19.5 hoặc v20.19.5) và tồn tại ~/.nvm/versions/node/v<ver>/bin thì đưa thư mục đó
     lên đầu PATH của lệnh con (kể cả các tiến trình con như webServer của Playwright), không có thì giữ nguyên PATH.
  7. ghép lệnh: một đối số -> chạy nguyên chuỗi (shell); nhiều đối số -> shlex.join; bỏ "--" đầu.
"""
import argparse
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone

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
    th = tree_hash(root)
    key = hashlib.sha256((cmdline + "|" + (th or "")).encode()).hexdigest()[:16]
    cpath = os.path.join(logs, "test-cache.json")
    try:
        cache = json.load(open(cpath, encoding="utf-8"))
    except Exception:
        cache = {}

    rec = {"ts": datetime.now(timezone.utc).isoformat(timespec="seconds"), "by": a.by,
           "cmd": cmdline, "tree": th}
    hit = cache.get(key) if (th and not a.force) else None
    if hit:
        text = (f"KẾT QUẢ (cache, cùng code và cùng lệnh đã chạy lúc {hit['ts']}): "
                f"exit={hit['exit']} ({hit['duration_s']}s)\nlog đầy đủ: {hit['log']}\n{hit['summary']}")
        rec.update(cached=True, exit=hit["exit"], duration_s=0.0, saved_s=hit["duration_s"])
    else:
        t0 = time.time()
        try:
            run = cmdline
            if "playwright" in cmdline and shutil.which("flock"):
                run = "flock " + shlex.quote(os.path.join(logs, "playwright.lock")) + " sh -c " + shlex.quote(cmdline)
            p = subprocess.run(run, shell=True, cwd=root, capture_output=True, text=True,
                               errors="replace", timeout=a.timeout, env=node_env(root))
            out, code = (p.stdout or "") + (p.stderr or ""), p.returncode
        except subprocess.TimeoutExpired as e:
            out = ((e.stdout or b"").decode(errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or ""))
            out += f"\n[TIMEOUT sau {a.timeout}s]"
            code = 124
        dur = round(time.time() - t0, 1)
        logf = os.path.join(logs, "tests", datetime.now().strftime("%Y%m%d-%H%M%S") + f"-{os.getpid()}.log")
        with open(logf, "w", encoding="utf-8") as f:
            f.write(f"$ {cmdline}\n\n{out}")
        summ = summarize(out, code, a.tail)
        text = f"KẾT QUẢ: exit={code} ({dur}s, {len(out.splitlines())} dòng output)\nlog đầy đủ: {logf}\n{summ}"
        rec.update(cached=False, exit=code, duration_s=dur, out_lines=len(out.splitlines()))
        if th and code != 124:
            cache[key] = {"ts": rec["ts"], "exit": code, "duration_s": dur, "log": logf, "summary": summ}
            json.dump(cache, open(cpath, "w", encoding="utf-8"))
    rec["printed_chars"] = len(text)
    with open(os.path.join(logs, "tests.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    print(text)
    return 0 if rec["exit"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
