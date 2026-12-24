#!/usr/bin/env python3
"""Bảng tiến độ dễ đọc từ PLAN.md, HANDOFF.md, REVIEW.md, log và transcript đang chạy.

Dùng: show-plan.py [--root <dự-án>] [--once]   (tự làm mới mỗi 2 giây)
"""
import argparse
import glob
import hashlib
import json
import os
import re
import shutil
import time
import unicodedata
from datetime import datetime

R, B, DIM = "\033[0m", "\033[1m", "\033[2m"
RED, GRN, YEL, CYN, MAG = "\033[31m", "\033[32m", "\033[33m", "\033[36m", "\033[35m"
MODEL_OF = {"easy": "sonnet", "medium": "opus", "hard": "opus"}  # fallback when frontmatter is unreadable
IDLE_LIMIT = 180  # seconds; a long test or build writes nothing to the transcript meanwhile
ICON = {"done": "✅", "failed": "❌", "blocked": "⛔", "running": "🔄", "pending": "⏳"}
VIET = {"done": "xong", "failed": "lỗi", "blocked": "bị chặn", "running": "đang làm", "pending": "chờ"}
COLOR = {"done": GRN, "failed": RED, "blocked": RED, "running": YEL, "pending": DIM}


def dw(s):
    return sum(2 if unicodedata.east_asian_width(c) in "WF" else (0 if unicodedata.combining(c) else 1) for c in s)


def fit(s, n):
    """Cắt theo độ rộng hiển thị (emoji rộng 2 ô)."""
    s = s.replace("\t", " ")
    if dw(s) <= n:
        return s
    out, w = "", 0
    for c in s:
        cw = 2 if unicodedata.east_asian_width(c) in "WF" else (0 if unicodedata.combining(c) else 1)
        if w + cw > n - 1:
            break
        out += c
        w += cw
    return out + "…"


def clip(s, n):
    """Like fit(), but keeps ANSI colour codes, which take no columns."""
    if dw(re.sub(r"\033\[[0-9;]*m", "", s)) <= n:
        return s
    out, w = "", 0
    for part in re.split(r"(\033\[[0-9;]*m)", s):
        if part.startswith("\033"):
            out += part
            continue
        for c in part:
            if w + dw(c) > n - 1:
                return out + "…" + R
            out += c
            w += dw(c)
    return out


def read(p):
    try:
        return open(p, encoding="utf-8").read()
    except Exception:
        return ""


def mtime(p):
    try:
        return os.path.getmtime(p)
    except OSError:
        return 0


def worker_models(root):
    """Model per difficulty, taken from the `model:` frontmatter of .claude/agents/worker-*.md."""
    out = dict(MODEL_OF)
    for diff in out:
        fm = re.match(r"---\s*\n(.*?)\n---", read(os.path.join(root, ".claude", "agents", f"worker-{diff}.md")), re.S)
        m = fm and re.search(r"^model:[ \t]*([^\s#]+)", fm.group(1), re.M)
        if m:
            out[diff] = m.group(1).strip("\"'")
    return out


def parse_plan(text):
    plan = {"goal": "", "open": [], "test_fast": "", "test_full": "", "rounds": []}
    sec, cur, rnd = None, None, None
    for ln in text.splitlines():
        m = re.match(r"^# (.+)", ln)
        if m:
            sec = m.group(1).strip()
            cur = None
            if sec.startswith("Vòng"):
                rnd = {"name": sec, "tasks": []}
                plan["rounds"].append(rnd)
            continue
        if sec == "Mục tiêu" and ln.strip() and not plan["goal"]:
            plan["goal"] = ln.strip()
        elif sec == "Câu hỏi mở" and ln.strip() and not ln.strip().startswith("<"):
            plan["open"].append(ln.strip("- ").strip())
        elif sec == "Test":
            m2 = re.match(r"^- (test_fast|test_full):\s*(.*)", ln)
            if m2:
                plan[m2.group(1)] = m2.group(2).strip("` ")
        elif sec and sec.startswith("Vòng"):
            m3 = re.match(r"^## (T\d+[a-z]*):?\s*(.*)", ln)
            if m3:
                cur = {"id": m3.group(1), "title": m3.group(2).strip(), "status": "", "difficulty": "",
                       "files": "", "depends_on": "", "note": ""}
                rnd["tasks"].append(cur)
                continue
            m4 = re.match(r"^- (status|difficulty|files|depends_on|note):\s*(.*)", ln)
            if m4 and cur is not None:
                cur[m4.group(1)] = m4.group(2).replace("`", "").strip()
    return plan


def task_fp(rnd_name, t):
    return hashlib.sha1(f"{rnd_name}|{t['id']}|{t['title']}".encode("utf-8")).hexdigest()[:8]


def last_task_id(tail):
    """TASK_ID of the latest user message (the task the worker was last handed), not any mention in the text."""
    last = None
    for ln in tail.splitlines():
        try:
            o = json.loads(ln)
        except Exception:
            continue
        if o.get("type") != "user":
            continue
        c = (o.get("message") or {}).get("content")
        txt = c if isinstance(c, str) else " ".join(
            b.get("text", "") for b in c or [] if isinstance(b, dict) and b.get("type") == "text")
        m = re.match(r"\s*TASK_ID:\s*([A-Za-z0-9-]+)", txt)
        if m:
            last = m.group(1)
    return last


def finished(meta_path, meta, transcript):
    """Meta is stamped "finished" when an agent ends; a later transcript write means it was resumed."""
    return bool(meta.get("finished")) and mtime(meta_path) >= mtime(transcript) - 5


def active_agents(base):
    """Subagent chưa kết thúc và có transcript được ghi gần đây, kèm task đang xử lý."""
    now, out = time.time(), []
    for p in glob.glob(os.path.join(base, "**", "agent-*.jsonl"), recursive=True):
        if now - mtime(p) > IDLE_LIMIT:
            continue
        kind, desc = "?", ""
        try:
            mp = re.sub(r"\.jsonl$", ".meta.json", p)
            d = json.load(open(mp, encoding="utf-8"))
            if finished(mp, d, p):
                continue
            kind, desc = d.get("agentType", "?"), d.get("description", "")
        except Exception:
            pass
        try:
            with open(p, "rb") as f:
                f.seek(0, 2)
                f.seek(max(0, f.tell() - 300_000))
                tail = f.read().decode("utf-8", "replace")
        except Exception:
            tail = ""
        out.append({"kind": kind, "desc": desc, "task": last_task_id(tail) if kind.startswith("worker") else None})
    return out


def load_jsonl(p):
    out = []
    for ln in read(p).splitlines():
        try:
            out.append(json.loads(ln))
        except Exception:
            pass
    return out


def review_summary(text):
    m = re.search(r"# Tóm tắt cho planner\s*\n(.*?)(?:\n# |\Z)", text, re.S)
    return [l.rstrip() for l in m.group(1).strip().splitlines() if l.strip()] if m else []


def render(root, w, h):
    enc = re.sub(r"[^A-Za-z0-9-]", "-", os.path.abspath(root))
    base = os.path.expanduser(f"~/.claude/projects/{enc}")
    pp, hp, rp = (os.path.join(root, n) for n in ("PLAN.md", "HANDOFF.md", "REVIEW.md"))
    logs = os.path.join(root, ".claude", "logs")
    L = []
    now = datetime.now().strftime("%H:%M:%S")

    if not os.path.exists(pp):
        return [f"{B}KẾ HOẠCH{R}  {DIM}cập nhật {now}{R}", "",
                "Chưa có kế hoạch.", "Hãy nói yêu cầu với planner ở pane bên trái.", "",
                f"{DIM}Planner sẽ hỏi lại, ghi PLAN.md, rồi chờ bạn đồng ý trước khi giao việc.{R}"]

    plan = parse_plan(read(pp))
    rounds = plan["rounds"]
    cur = rounds[-1] if rounds else {"name": "(chưa có vòng)", "tasks": []}
    tasks = cur["tasks"]
    # Task ids repeat across plans: only trust log records stamped with the current plan key.
    pkey = hashlib.sha1(plan["goal"].encode("utf-8")).hexdigest()[:8] if plan["goal"] else ""
    # A record counts only for its own task: new records carry "fp" (round+id+title) which must match.
    # Legacy records (no "fp") count only if they sit in the unbroken run of this plan's records at the log's tail.
    recs = load_jsonl(os.path.join(logs, "tasks.jsonl"))
    start = 0
    for i, r in enumerate(recs):
        if r.get("plan") != pkey:
            start = i + 1
    fps = {t["id"]: task_fp(cur["name"], t) for t in tasks}
    task_log = {}
    for i, r in enumerate(recs):
        if not pkey or r.get("plan") != pkey:
            continue
        if r.get("fp"):
            ok = r["fp"] == fps.get(r.get("task_id"))
        else:
            ok = i >= start
        if ok:
            task_log[r["task_id"]] = r
    act = active_agents(base)
    running = {a["task"] for a in act if a["task"] and not a["task"].startswith("REV")}

    def status(t):
        s = t["status"].split()[0].lower() if t["status"] else ""
        if s in ("done", "failed", "blocked"):
            return s
        lg = task_log.get(t["id"])
        if t["id"] in running or s in ("running", "in_progress"):
            return "running"
        if lg and lg["result"] == "pass":
            return "done"
        return "pending"

    sts = {t["id"]: status(t) for t in tasks}
    done = sum(1 for v in sts.values() if v == "done")
    total = len(tasks)

    # ---- giai đoạn
    kinds = {a["kind"] for a in act}
    if kinds & {"reviewer", "review-worker", "review-runner"}:
        runner = "đang chạy test" if "review-runner" in kinds else "đang đọc code"
        stage = f"{MAG}🔍 REVIEWER{R} {runner}"
    elif kinds & {"coder", "worker-easy", "worker-medium", "worker-hard"}:
        who = ", ".join(sorted(f"{a['kind']}" + (f"({a['task']})" if a["task"] else "") for a in act
                               if a["kind"].startswith(("worker", "coder"))))
        stage = f"{YEL}⚙️  CODER{R} đang triển khai: {who}"
    elif act:
        stage = f"{YEL}⚙️  AGENT{R} đang chạy: {', '.join(sorted(a['kind'] for a in act))}"
    elif "running" in sts.values():
        ids = ",".join(i for i, v in sts.items() if v == "running")
        stage = f"{YEL}⚙️  CODER{R} đang làm {ids} ({done}/{total} xong)"
    elif plan["open"]:
        stage = f"{YEL}❓ Planner đang chờ bạn trả lời câu hỏi mở (xem bên dưới){R}"
    elif mtime(rp) and mtime(rp) >= max(mtime(hp), mtime(pp)):
        stage = f"{GRN}✔ Review xong{R}, planner sẽ báo kết quả cho bạn"
    elif mtime(hp) and mtime(hp) >= mtime(pp) and done > 0:
        stage = f"{CYN}📄 Coder xong, chờ review{R}"
    elif total and done < total and not (mtime(hp) and mtime(hp) >= mtime(pp)) and (
            task_log or time.time() - max(mtime(os.path.join(logs, n)) for n in
                                          ("events.jsonl", "tests.jsonl", "tasks.jsonl")) < 300):
        stage = f"{YEL}⚙️  CODER{R} đang làm/kiểm thử ({done}/{total} task xong, chưa có HANDOFF)"
    elif total and done == 0 and not running:
        stage = f"{CYN}📋 Kế hoạch sẵn sàng{R}, chờ bạn đồng ý để giao việc"
    elif total and done == total:
        stage = f"{GRN}✔ Mọi task đã xong{R}, chờ review"
    else:
        stage = f"{DIM}Đang chờ (không có agent nào chạy){R}"

    count = f"{done}/{total}"
    bar_n = max(0, min(20, w - dw(f"{cur['name']}  [] {count} xong  {now}")))
    fill = int(bar_n * done / total) if total else 0
    bar = "█" * fill + "░" * (bar_n - fill)
    head = f"{B}{cur['name']}{R}  [{GRN}{bar}{R}] {B}{count}{R} xong"
    gap = max(1, w - dw(f"{cur['name']}  [{bar}] {count} xong{now}"))
    L.append(f"{head}{' ' * gap}{DIM}{now}{R}")
    L.append(f"Giai đoạn: {stage}")
    L.append(f"Mục tiêu : {fit(plan['goal'], w - 11)}")
    L.append("─" * w)

    # ---- danh sách task
    detailed = (h - len(L) - 7) >= total * 2
    models = worker_models(root)
    for t in tasks:
        s = sts[t["id"]]
        diff = t["difficulty"] or "?"
        lg = task_log.get(t["id"])
        model = (lg["model"] if lg else models.get(diff, "?"))
        extra = ""
        if s == "pending" and t["depends_on"] and t["depends_on"].lower() != "none":
            deps = [d.strip() for d in re.split(r"[,\s]+", t["depends_on"]) if d.strip()]
            wait = [d for d in deps if sts.get(d) != "done"]
            if wait:
                extra = f" · chờ {','.join(wait)}"
        head = f"{ICON[s]} {t['id']:<3} {diff:<6}→ {model:<6} {VIET[s]:<9}"
        L.append(f"{COLOR[s]}{fit(head, 34)}{R}{fit(t['title'], w - 34)}")
        if detailed:
            sub = t["files"] or ""
            if t["note"]:
                sub = (sub + " · " if sub else "") + "ghi chú: " + t["note"]
            L.append(f"{DIM}     {fit(sub + extra, w - 6)}{R}")
    if not tasks:
        L.append("(vòng này chưa có task)")
    if len(rounds) > 1:
        for r in rounds[:-1]:
            if not r["tasks"]:
                continue
            d = sum(1 for t in r["tasks"] if t["status"].startswith("done"))
            L.append(f"{DIM}{r['name']}: {d}/{len(r['tasks'])} xong{R}")

    # ---- chân trang
    L.append("─" * w)
    if plan["open"]:
        L.append(f"{YEL}Câu hỏi mở:{R} " + fit(" | ".join(plan["open"]), w - 12))
    tests = load_jsonl(os.path.join(logs, "tests.jsonl"))
    if tests:
        t = tests[-1]
        ok = "✅ pass" if t.get("exit") == 0 else "❌ fail"
        src = "cache" if t.get("cached") else f"{t.get('duration_s', 0):.0f}s"
        L.append(f"Test gần nhất: {ok} ({src}, bởi {t.get('by', '?')}) · {len(tests)} lần chạy, "
                 f"{sum(1 for x in tests if x.get('cached'))} lần dùng cache")
        L.append(f"{DIM}  {fit(t.get('cmd', ''), w - 4)}{R}")
    if mtime(rp):
        sm = review_summary(read(rp))
        verdict = next((l.split(":", 1)[1].strip() for l in sm if l.startswith("verdict")), "?")
        col = GRN if verdict.startswith("approve") else RED
        issues = next((l.split(":", 1)[1].strip() for l in sm if l.startswith("vấn đề")), "")
        L.append(f"Review: {col}{B}{verdict}{R}  {issues}")
        fixes = [l for l in sm if l.lstrip().startswith("- [")]
        for l in fixes[:3]:
            L.append(f"{RED}  {fit(l.strip(), w - 4)}{R}")
    return [clip(l, w) for l in L[: max(h, 8)]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.getcwd())
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--width", type=int)
    a = ap.parse_args()
    while True:
        sz = shutil.get_terminal_size((110, 24))
        w, h = (a.width or sz.columns) - 1, sz.lines
        lines = render(a.root, w, h)
        if a.once:
            print("\n".join(lines))
            return
        # No trailing newline: on a full pane it would scroll the header away.
        print("\033[H\033[2J" + "\n".join(lines), end="", flush=True)
        time.sleep(2)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
