#!/usr/bin/env python3
"""Xem trực tiếp bên trong từng subagent: nhận việc gì, nghĩ gì, đọc/sửa/chạy gì, kết quả ra sao.

Dùng: follow-agents.py [--root <dự-án>] [--all] [--once] [--dir <thư-mục-transcript>]
Mặc định chỉ hiện subagent bắt đầu hoặc được ghi thêm SAU khi script khởi động. --all phát lại cả cũ.
"""
import argparse
import glob
import json
import os
import re
import shutil
import textwrap
import time
from datetime import datetime

R, B, DIM = "\033[0m", "\033[1m", "\033[2m"
RED, GRN, YEL, CYN = "\033[31m", "\033[32m", "\033[33m", "\033[36m"
AGENT_COLOR = {"coder": 36, "reviewer": 33, "review-runner": 90, "review-worker": 93,
               "worker-easy": 32, "worker-medium": 34, "worker-hard": 35, "planner": 95}


def width():
    return max(60, shutil.get_terminal_size((120, 40)).columns - 1)


def clip(s, n):
    s = s.replace("\t", "  ")
    return s if len(s) <= n else s[: max(0, n - 1)] + "…"


def short_path(p):
    """Show paths relative to the project root (CLAUDE_PROJECT_DIR or cwd), or with ~ for the home directory."""
    root = (os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()).rstrip("/") + "/"
    if p.startswith(root):
        return p[len(root):]
    home = os.path.expanduser("~").rstrip("/") + "/"
    return "~/" + p[len(home):] if p.startswith(home) else p


def hms(ts):
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone().strftime("%H:%M:%S")
    except Exception:
        return datetime.now().strftime("%H:%M:%S")


class Agent:
    def __init__(self, path):
        self.path = path
        self.pos = 0
        self.tools = {}  # tool_use_id -> (name, input)
        self.first_user = True
        self.t_in = self.t_out = self.t_cr = 0
        self.kind, self.model, self.desc = "?", "", ""
        self.load_meta()
        self.id = os.path.basename(path)[6:12]
        self.header_done = False

    def load_meta(self):
        try:
            d = json.load(open(re.sub(r"\.jsonl$", ".meta.json", self.path), encoding="utf-8"))
            self.kind = d.get("agentType") or self.kind
            self.model = (d.get("model") or "").replace("claude-", "").replace("-5-5", "")
            self.desc = d.get("description") or ""
        except Exception:
            pass

    def tag(self):
        c = AGENT_COLOR.get(self.kind, 37)
        return f"\033[{c}m{B}[{self.kind}{('/' + self.model) if self.model else ''}]{R}"


def block(prefix, lines, w, indent="    ", color=""):
    """In nhiều dòng, dòng đầu có prefix, các dòng sau thụt vào."""
    out = []
    for i, ln in enumerate(lines):
        head = prefix if i == 0 else indent
        out.append(f"{head}{color}{clip(ln, w - len(re.sub(chr(27) + r'\[[0-9;]*m', '', head)))}{R if color else ''}")
    return out


def wrap_text(text, w, max_lines):
    lines = []
    for para in text.strip().splitlines():
        if not para.strip():
            continue
        lines.extend(textwrap.wrap(para, w) or [""])
    if len(lines) > max_lines:
        extra = len(lines) - max_lines
        lines = lines[:max_lines] + [f"… (+{extra} dòng nữa)"]
    return lines


def render_tool_use(b, w):
    n, i = b.get("name", "?"), b.get("input") or {}
    if n == "Read":
        extra = f" (từ dòng {i['offset']}, {i.get('limit', '?')} dòng)" if i.get("offset") else ""
        return [f"📖 Đọc {short_path(i.get('file_path', ''))}{extra}"]
    if n == "Grep":
        where = short_path(i.get("path", "")) or "."
        flt = i.get("glob") or i.get("type") or ""
        return [f"🔎 Tìm “{i.get('pattern', '')}” trong {where} {flt}".rstrip()]
    if n == "Glob":
        return [f"🔎 Liệt kê file {i.get('pattern', '')}"]
    if n == "Edit":
        old, new = (i.get("old_string") or "").splitlines(), (i.get("new_string") or "").splitlines()
        out = [f"✏️  Sửa {short_path(i.get('file_path', ''))}: {len(old)} dòng → {len(new)} dòng"]
        out += [f"{RED}- {clip(l.strip(), w - 10)}{R}" for l in old[:3]]
        out += [f"{GRN}+ {clip(l.strip(), w - 10)}{R}" for l in new[:3]]
        return out
    if n == "Write":
        c = (i.get("content") or "").count("\n") + 1
        return [f"📝 Ghi file {short_path(i.get('file_path', ''))} ({c} dòng)"]
    if n == "Bash":
        raw_cmd = re.sub(r"^cd\s+\S+\s*(;|&&)\s*", "", (i.get("command") or "").strip())
        cmd = raw_cmd.splitlines()
        d = f"  # {i['description']}" if i.get("description") else ""
        out = [f"⚙️  $ {cmd[0] if cmd else ''}{d}"]
        out += [f"     {l}" for l in cmd[1:3]]
        if len(cmd) > 3:
            out.append(f"     … (+{len(cmd) - 3} dòng lệnh)")
        return out
    if n in ("Agent", "Task"):
        p = (i.get("prompt") or "").strip().splitlines()
        out = [f"🤖 Giao cho {i.get('subagent_type', '?')}"
               f"{' · model ' + i['model'] if i.get('model') else ''}: {i.get('description', '')}"]
        out += [f"     {l}" for l in p[:4] if l.strip()]
        return out
    if n == "SendMessage":
        m = i.get("message")
        txt = m if isinstance(m, str) else json.dumps(m, ensure_ascii=False)
        ls = [l for l in txt.strip().splitlines() if l.strip()]
        out = [f"📨 Nhắn tiếp tới {i.get('to', '?')}"]
        out += [f"     {l}" for l in ls[:4]]
        return out
    if n == "SubagentHandback":
        ls = [l for l in str(i.get("message", "")).strip().splitlines() if l.strip()]
        return ["↩️  Báo cáo trả về:"] + [f"     {l}" for l in ls[:8]]
    return [f"🔧 {n} {clip(json.dumps(i, ensure_ascii=False), w - 12)}"]


def result_text(c):
    if isinstance(c, str):
        return c
    if isinstance(c, list):
        return "\n".join(x.get("text", "") for x in c if isinstance(x, dict) and x.get("type") == "text")
    return ""


def render_result(name, b, w):
    txt = result_text(b.get("content")).rstrip()
    lines = txt.splitlines()
    if b.get("is_error"):
        return [f"{RED}   ✗ lỗi:{R}"] + [f"{RED}     {clip(l, w - 6)}{R}" for l in lines[:5]]
    if name == "Read":
        return [f"{DIM}   ↳ {len(lines)} dòng{R}"]
    if name in ("Edit", "Write"):
        return [f"{DIM}   ↳ {clip(lines[0] if lines else 'ok', w - 6)}{R}"]
    if name in ("Grep", "Glob"):
        first = [clip(l, w - 8) for l in lines[:3]]
        return [f"{DIM}   ↳ {len(lines)} kết quả{R}"] + [f"{DIM}     {l}{R}" for l in first]
    if name == "Bash":
        if len(lines) <= 8:
            body = lines
        else:
            body = lines[:3] + [f"… ({len(lines) - 6} dòng bị ẩn)"] + lines[-3:]
        return [f"{DIM}   ↳ output ({len(lines)} dòng):{R}"] + [f"{DIM}     {clip(l, w - 6)}{R}" for l in body] if lines else [f"{DIM}   ↳ (không có output){R}"]
    if name in ("Agent", "Task"):
        return [f"{CYN}   ↩ agent con trả lời:{R}"] + [f"     {clip(l, w - 6)}" for l in lines[:6]]
    return [f"{DIM}   ↳ {clip(lines[0], w - 6) if lines else 'ok'}{R}"]


def handle(ag, o, w):
    t = o.get("type")
    m = o.get("message") or {}
    c = m.get("content")
    ts = hms(o.get("timestamp") or "")
    stamp = f"{DIM}{ts}{R} "
    out = []
    if t == "user":
        items = [c] if isinstance(c, str) else (c or [])
        for b in items:
            if isinstance(b, str):
                b = {"type": "text", "text": b}
            if not isinstance(b, dict):
                continue
            if b.get("type") == "text":
                tx = b.get("text", "").strip()
                if not tx or tx.startswith("<"):
                    continue
                label = "📥 NHẬN VIỆC" if ag.first_user else "📥 GIAO THÊM"
                ag.first_user = False
                ls = [l for l in tx.splitlines() if l.strip()]
                out += block(f"{stamp}{B}{label}:{R} ", ls[:10], w, "      ")
                if len(ls) > 10:
                    out.append(f"      … (+{len(ls) - 10} dòng nữa)")
            elif b.get("type") == "tool_result":
                name = (ag.tools.get(b.get("tool_use_id")) or ("?", {}))[0]
                out += render_result(name, b, w)
    elif t == "assistant":
        for b in c or []:
            if not isinstance(b, dict):
                continue
            bt = b.get("type")
            if bt == "thinking" and (b.get("thinking") or "").strip():
                ls = wrap_text(b["thinking"], w - 8, 5)
                out += block(f"{stamp}{DIM}🧠 ", ls, w, "      ", DIM)
            elif bt == "text" and b.get("text", "").strip():
                out += block(f"{stamp}💬 ", wrap_text(b["text"], w - 8, 14), w, "      ")
            elif bt == "tool_use":
                ag.tools[b.get("id")] = (b.get("name"), b.get("input") or {})
                ls = render_tool_use(b, w)
                out += block(f"{stamp}", ls, w, "         ")
        u = m.get("usage") or {}
        if u and m.get("stop_reason") not in (None, "tool_use"):
            out.append(f"{DIM}      · hết lượt: in {u.get('input_tokens', 0) + u.get('cache_creation_input_tokens', 0)}"
                       f" · out {u.get('output_tokens', 0)} · cache đọc {u.get('cache_read_input_tokens', 0)}{R}")
    return out


def header(ag, w):
    bar = "━" * (w - 2)
    d = f"  “{ag.desc}”" if ag.desc else ""
    return ["", f"{B}{bar}{R}", f"{ag.tag()} #{ag.id}{d}", f"{B}{bar}{R}"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.getcwd())
    ap.add_argument("--dir")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--once", action="store_true")
    a = ap.parse_args()
    enc = re.sub(r"[^A-Za-z0-9-]", "-", os.path.abspath(a.root))
    base = a.dir or os.path.expanduser(f"~/.claude/projects/{enc}")
    start = time.time()
    agents = {}
    print(f"{B}Theo dõi subagent{R} · {short_path(base)}\n{DIM}Chờ agent bắt đầu… (planner làm việc ở pane bên trái){R}", flush=True)
    while True:
        w = width()
        paths = sorted(glob.glob(os.path.join(base, "**", "agent-*.jsonl"), recursive=True), key=os.path.getmtime)
        for p in paths:
            ag = agents.get(p)
            if ag is None:
                ag = agents[p] = Agent(p)
                if not a.all and os.path.getmtime(p) < start:
                    ag.pos = os.path.getsize(p)
                    ag.header_done = True
                    ag.first_user = False
            try:
                size = os.path.getsize(p)
            except OSError:
                continue
            if size <= ag.pos:
                continue
            with open(p, "rb") as f:
                f.seek(ag.pos)
                raw = f.read()
            nl = raw.rfind(b"\n")
            if nl < 0:
                continue
            ag.pos += nl + 1
            if ag.kind == "?":
                ag.load_meta()
            for ln in raw[: nl + 1].decode("utf-8", "replace").splitlines():
                try:
                    o = json.loads(ln)
                except Exception:
                    continue
                lines = handle(ag, o, w)
                if lines and not ag.header_done:
                    for h in header(ag, w):
                        print(h)
                    ag.header_done = True
                for s in lines:
                    print(s, flush=True)
        if a.once:
            return
        time.sleep(1)


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, BrokenPipeError):
        pass
