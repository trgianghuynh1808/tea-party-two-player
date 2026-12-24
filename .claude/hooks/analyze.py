#!/usr/bin/env python3
"""Tổng hợp log để tối ưu việc chia model. Dùng: analyze.py [thư-mục-dự-án]"""
import json
import os
import sys
from collections import defaultdict

root = sys.argv[1] if len(sys.argv) > 1 else os.getcwd()
d = os.path.join(root, ".claude", "logs")


def load(name):
    p = os.path.join(d, name)
    if not os.path.exists(p):
        return []
    out = []
    for ln in open(p, encoding="utf-8"):
        try:
            out.append(json.loads(ln))
        except Exception:
            pass
    return out


raw_runs, tasks = load("runs.jsonl"), load("tasks.jsonl")
# SubagentStop có thể bắn nhiều lần cho cùng một agent (mỗi lần trả quyền điều khiển), mỗi bản ghi là số liệu tích lũy.
# Giữ bản mới nhất theo agent_id, bỏ bản không có transcript (vd. phiên chính của planner).
latest = {}
for r in raw_runs:
    if not r.get("models"):
        continue
    latest[r.get("agent_id") or r.get("transcript") or id(r)] = r
runs = list(latest.values())
print(f"{len(runs)} lần chạy subagent, {len(tasks)} lần giao task\n")


def toks(r):
    return {
        k: sum(m[k] for m in r["models"].values())
        for k in ("input", "output", "cache_write", "cache_read")
    }


print("== Theo model (tổng token; cache_read tính riêng vì rẻ hơn nhiều) ==")
by_model = defaultdict(lambda: defaultdict(int))
for r in runs:
    for m, a in r["models"].items():
        for k, v in a.items():
            by_model[m][k] += v
        by_model[m]["runs"] += 1
for m, a in sorted(by_model.items()):
    print(f"{m:24} runs={a['runs']:3} in={a['input']:>9} out={a['output']:>8} "
          f"cache_w={a['cache_write']:>9} cache_r={a['cache_read']:>10}")

print("\n== Theo vai trò (agent_type) ==")
by_type = defaultdict(lambda: defaultdict(float))
for r in runs:
    t = toks(r)
    a = by_type[r.get("agent_type") or "?"]
    a["runs"] += 1
    a["out"] += t["output"]
    a["new_in"] += t["input"] + t["cache_write"]
    a["secs"] += r.get("duration_s") or 0
for k, a in sorted(by_type.items()):
    print(f"{k:16} runs={int(a['runs']):3} output={int(a['out']):>8} "
          f"input_moi={int(a['new_in']):>9} thoi_gian={a['secs']:.0f}s")

print("\n== Theo độ khó: tỉ lệ pass lần đầu và tỉ lệ phải nâng model ==")
by_diff = defaultdict(lambda: {"first": 0, "first_pass": 0, "esc": 0})
for t in tasks:
    s = by_diff[t["difficulty"]]
    if t.get("attempt", 1) == 1:
        s["first"] += 1
        s["first_pass"] += t["result"] == "pass"
    if t.get("escalated_from"):
        s["esc"] += 1
for k in ("easy", "medium", "hard"):
    s = by_diff.get(k)
    if s and s["first"]:
        print(f"{k:7} lan_dau={s['first']:3} pass={s['first_pass'] / s['first']:.0%} "
              f"nang_model={s['esc']}")

print("\n== Theo task: tốn bao nhiêu, qua mấy lần thử ==")
pt = defaultdict(lambda: defaultdict(int))
models_of = defaultdict(set)
for r in runs:
    for tid, v in (r.get("per_task") or {}).items():
        for k in ("input", "output", "cache_write", "cache_read", "msgs"):
            pt[tid][k] += v[k]
        models_of[tid].update(v["models"])
for tid, v in sorted(pt.items()):
    print(f"{tid:10} msgs={v['msgs']:3} output={v['output']:>7} input_moi={v['input'] + v['cache_write']:>9} "
          f"cache_r={v['cache_read']:>9}  {', '.join(sorted(models_of[tid]))}")

print("\n== Test: thời gian, cache, lượng chữ trả về cho model ==")
tests = load("tests.jsonl")
if tests:
    by = defaultdict(lambda: {"n": 0, "cached": 0, "secs": 0.0, "saved": 0.0, "chars": 0, "fail": 0})
    for t in tests:
        s = by[t.get("by", "?")]
        s["n"] += 1
        s["cached"] += bool(t.get("cached"))
        s["secs"] += t.get("duration_s") or 0
        s["saved"] += t.get("saved_s") or 0
        s["chars"] += t.get("printed_chars") or 0
        s["fail"] += (t.get("exit") not in (0, None))
    for k, s in sorted(by.items()):
        print(f"{k:14} lan_chay={s['n']:3} cache_hit={s['cached']:3} fail={s['fail']:3} "
              f"thoi_gian={s['secs']:.0f}s tiet_kiem={s['saved']:.0f}s chu_tra_ve={s['chars']}")
    from collections import Counter
    c = Counter((t["cmd"], t.get("tree")) for t in tests if not t.get("cached"))
    dup = sum(v - 1 for v in c.values() if v > 1)
    print(f"Chạy lại cùng lệnh trên cùng code (lẽ ra cache được, hoặc dùng --force): {dup}")
else:
    print("(chưa có)")
