#!/usr/bin/env python3
"""Ghi log cho team planner/coder/worker/reviewer. Chỉ dùng stdlib.

Chế độ:
  log.py hook              đọc JSON payload của hook từ stdin (SubagentStart/SubagentStop/PostToolUse/SessionStart)
  log.py task --id T3 ...  coder ghi bản ghi ngữ nghĩa cho một lần giao task

File ghi ra (trong <project>/.claude/logs/):
  events.jsonl  mọi sự kiện thô, nhẹ
  runs.jsonl    một dòng cho mỗi subagent/teammate đã kết thúc: model, token, tool, thời gian
  tasks.jsonl   một dòng cho mỗi lần coder giao task: độ khó, model, lần thử, kết quả
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time
from datetime import datetime, timezone


def log_dir(payload=None):
    root = os.environ.get("CLAUDE_PROJECT_DIR") or (payload or {}).get("cwd") or os.getcwd()
    d = os.path.join(root, ".claude", "logs")
    os.makedirs(d, exist_ok=True)
    return d


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def append(path, rec):
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def parse_ts(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception:
        return None


def first_user_text(lines):
    for o in lines:
        if o.get("type") != "user":
            continue
        c = (o.get("message") or {}).get("content")
        if isinstance(c, str):
            return c
        if isinstance(c, list):
            for b in c:
                if isinstance(b, dict) and b.get("type") == "text":
                    return b.get("text", "")
        return ""
    return ""


def user_texts(o):
    c = (o.get("message") or {}).get("content")
    if isinstance(c, str):
        return [c]
    if isinstance(c, list):
        return [b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text"]
    return []


def summarize_transcript(path):
    """Gộp token theo model, đếm tool, tính thời gian từ một transcript JSONL."""
    out = {"models": {}, "tools": {}, "assistant_msgs": 0, "per_task": {}}
    cur_task = None
    if not path or not os.path.exists(path):
        return out, ""
    lines = []
    with open(path, encoding="utf-8") as f:
        for ln in f:
            try:
                lines.append(json.loads(ln))
            except Exception:
                pass
    seen = set()
    first_ts = last_ts = None
    for o in lines:
        t = parse_ts(o.get("timestamp") or "")
        if t:
            first_ts = first_ts or t
            last_ts = t
        if o.get("type") == "user":
            for tx in user_texts(o):
                mt = re.search(r"TASK_ID:\s*(\S+)", tx)
                if mt:
                    cur_task = mt.group(1)
            continue
        if o.get("type") != "assistant":
            continue
        m = o.get("message") or {}
        # một message có thể xuất hiện nhiều dòng (mỗi content block một dòng), chỉ tính một lần
        key = m.get("id") or o.get("requestId") or o.get("uuid")
        for b in m.get("content") or []:
            if isinstance(b, dict) and b.get("type") == "tool_use":
                out["tools"][b.get("name", "?")] = out["tools"].get(b.get("name", "?"), 0) + 1
        if key in seen:
            continue
        seen.add(key)
        u = m.get("usage") or {}
        model = m.get("model") or "unknown"
        agg = out["models"].setdefault(
            model, {"input": 0, "output": 0, "cache_write": 0, "cache_read": 0, "msgs": 0}
        )
        agg["input"] += u.get("input_tokens", 0) or 0
        agg["output"] += u.get("output_tokens", 0) or 0
        agg["cache_write"] += u.get("cache_creation_input_tokens", 0) or 0
        agg["cache_read"] += u.get("cache_read_input_tokens", 0) or 0
        agg["msgs"] += 1
        out["assistant_msgs"] += 1
        pt = out["per_task"].setdefault(
            cur_task or "(none)", {"input": 0, "output": 0, "cache_write": 0, "cache_read": 0, "msgs": 0, "models": []}
        )
        pt["input"] += u.get("input_tokens", 0) or 0
        pt["output"] += u.get("output_tokens", 0) or 0
        pt["cache_write"] += u.get("cache_creation_input_tokens", 0) or 0
        pt["cache_read"] += u.get("cache_read_input_tokens", 0) or 0
        pt["msgs"] += 1
        if model not in pt["models"]:
            pt["models"].append(model)
    if first_ts and last_ts:
        out["duration_s"] = round((last_ts - first_ts).total_seconds(), 1)
        out["start"] = first_ts.isoformat()
        out["end"] = last_ts.isoformat()
    return out, first_user_text(lines)


def cmd_hook():
    try:
        p = json.load(sys.stdin)
    except Exception:
        return 0
    d = log_dir(p)
    ev = p.get("hook_event_name", "?")
    base = {
        "ts": now(),
        "event": ev,
        "session_id": p.get("session_id"),
        "agent_id": p.get("agent_id"),
        "agent_type": p.get("agent_type"),
    }

    if ev == "PostToolUse" and p.get("tool_name") in ("Agent", "Task", "SendMessage"):
        ti = p.get("tool_input") or {}
        base.update(
            {
                "tool": p.get("tool_name"),
                "requested_subagent_type": ti.get("subagent_type"),
                "requested_model": ti.get("model"),  # None nghĩa là kế thừa/mặc định của agent file
                "description": ti.get("description"),
                "prompt_chars": len(ti.get("prompt") or ""),
                "task_id": (re.search(r"TASK_ID:\s*(\S+)", ti.get("prompt") or "") or [None, None])[1],
            }
        )
        append(os.path.join(d, "events.jsonl"), base)
        return 0

    if ev == "SubagentStop":
        tpath = p.get("agent_transcript_path")
        summ, first = summarize_transcript(tpath)
        meta = {}
        if tpath:
            mp = re.sub(r"\.jsonl$", ".meta.json", tpath)
            try:
                with open(mp, encoding="utf-8") as f:
                    meta = json.load(f)
            except Exception:
                pass
        m = re.search(r"TASK_ID:\s*(\S+)", first or "")
        run = {
            **base,
            "task_id": m.group(1) if m else None,  # task đầu tiên; xem per_task cho phiên giữ nhiều task
            "meta_model": meta.get("model"),
            "meta_description": meta.get("description"),
            "spawn_depth": meta.get("spawnDepth"),
            "transcript": tpath,
            **summ,
        }
        append(os.path.join(d, "runs.jsonl"), run)
        base["task_id"] = run["task_id"]
        append(os.path.join(d, "events.jsonl"), base)
        return 0

    # SubagentStart, SessionStart, ...
    append(os.path.join(d, "events.jsonl"), base)
    return 0


def plan_key():
    """Short id of the current plan (hash of the first line under "# Mục tiêu").
    Task ids (T1, T2...) repeat across plans, so records carry this key."""
    root = os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
    try:
        text = open(os.path.join(root, "PLAN.md"), encoding="utf-8").read()
    except OSError:
        return ""
    m = re.search(r"^# Mục tiêu[ \t]*\n\s*(\S[^\n]*)", text, re.M)
    goal = m.group(1).strip() if m else ""
    return hashlib.sha1(goal.encode("utf-8")).hexdigest()[:8] if goal else ""


def task_fp(task_id):
    """Fingerprint of a task in the current plan: hash of round name + id + title.
    Ids (T1...) get reused by new plans, so a log record only counts for the task it was written for."""
    root = os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
    try:
        text = open(os.path.join(root, "PLAN.md"), encoding="utf-8").read()
    except OSError:
        return ""
    rnd, found = "", ""
    for ln in text.splitlines():
        m = re.match(r"^# (.+)", ln)
        if m:
            rnd = m.group(1).strip()
            continue
        m = re.match(r"^## (T\d+[a-z]*):?\s*(.*)", ln)
        if m and rnd.startswith("Vòng") and m.group(1) == task_id:
            found = f"{rnd}|{m.group(1)}|{m.group(2).strip()}"  # keep the last (newest round)
    return hashlib.sha1(found.encode("utf-8")).hexdigest()[:8] if found else ""


def cmd_task(a):
    d = log_dir()
    rec = {
        "ts": now(),
        "task_id": a.id,
        "plan": plan_key(),
        "fp": task_fp(a.id),
        "difficulty": a.difficulty,
        "worker": a.worker,
        "model": a.model,
        "attempt": a.attempt,
        "result": a.result,
        "escalated_from": a.escalated_from,
        "verify": a.verify,
        "note": a.note,
    }
    append(os.path.join(d, "tasks.jsonl"), rec)
    print("logged", a.id, a.result)
    return 0


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("hook")
    t = sub.add_parser("task")
    t.add_argument("--id", required=True)
    t.add_argument("--difficulty", required=True, choices=["easy", "medium", "hard"])
    t.add_argument("--worker", required=True)
    t.add_argument("--model", required=True)
    t.add_argument("--attempt", type=int, default=1)
    t.add_argument("--result", required=True, choices=["pass", "fail", "blocked"])
    t.add_argument("--escalated-from", dest="escalated_from", default=None)
    t.add_argument("--verify", default="")
    t.add_argument("--note", default="")
    a = ap.parse_args()
    return cmd_hook() if a.cmd == "hook" else cmd_task(a)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # hook không bao giờ được làm hỏng phiên làm việc
        if len(sys.argv) > 1 and sys.argv[1] == "hook":
            sys.exit(0)
        raise
