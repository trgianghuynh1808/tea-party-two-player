#!/usr/bin/env bash
# Mở tmux với planner ở bên trái và các pane theo dõi ở bên phải.
# Dùng: .claude/team.sh [thư-mục-dự-án]     (chạy lại thì gắn vào phiên đang có)
# Thoát hẳn: tmux kill-session -t <tên>   |   rời tạm: Ctrl+b rồi d
set -euo pipefail
ROOT="$(cd "${1:-$(pwd)}" && pwd)"
cd "$ROOT"
S="team-$(basename "$ROOT" | sed 's/[^A-Za-z0-9_-]/_/g')"
CMD="${TEAM_CMD:-claude --agent planner}"
command -v tmux >/dev/null || { echo "cần cài tmux"; exit 1; }
mkdir -p .claude/logs

# Đang ở trong tmux thì chuyển client sang phiên team (attach lồng sẽ báo lỗi).
go() { if [ -n "${TMUX:-}" ]; then exec tmux switch-client -t "$S"; else exec tmux attach -t "$S"; fi; }

if tmux has-session -t "$S" 2>/dev/null; then
  go
fi

tmux new-session -d -s "$S" -c "$ROOT" -x 240 -y 60
# Chuột: cuộn bằng bánh xe, bấm chọn pane, KÉO CHUỘT để tô chữ trong đúng một pane (thả chuột là chép vào clipboard qua OSC52).
# Ctrl+b rồi m: chuyển qua lại giữa "tô chữ" và "kéo-thả file vào terminal" (hai việc này xung đột nhau).
# Bắt đầu ở chế độ kéo-thả file: TEAM_SELECT=0 .claude/team.sh   |   Tắt hẳn chuột: TEAM_MOUSE=0 .claude/team.sh
tmux set-option -t "$S" mouse "$([ "${TEAM_MOUSE:-1}" = "0" ] && echo off || echo on)"
tmux set-option -g set-clipboard on
tmux set-option -ga terminal-features ',xterm*:clipboard'
tmux bind m if -F '#{==:#{@drag},on}' \
  "unbind -n MouseDrag1Pane ; set -g @drag off ; display 'Kéo-thả file: BẬT (không tô chữ bằng chuột)'" \
  "bind -n MouseDrag1Pane copy-mode -M ; set -g @drag on ; display 'Tô chữ bằng chuột: BẬT (kéo trong một pane)'"
if [ "${TEAM_SELECT:-1}" = "0" ]; then
  tmux unbind -n MouseDrag1Pane 2>/dev/null || true; tmux set-option -g @drag off
else
  tmux bind -n MouseDrag1Pane copy-mode -M; tmux set-option -g @drag on
fi
tmux set-option -t "$S" pane-border-status top
tmux set-option -t "$S" pane-border-format " #{@label} "

L="$(tmux display-message -p -t "$S:0" '#{pane_id}')"                       # trái: planner
R1="$(tmux split-window -h -l 45% -t "$L" -c "$ROOT" -P -F '#{pane_id}')"    # phải trên: bên trong subagent
R2="$(tmux split-window -v -l 32% -t "$R1" -c "$ROOT" -P -F '#{pane_id}')"   # phải dưới: bảng kế hoạch

tmux set-option -p -t "$L" @label "planner (bạn làm việc ở đây)"
tmux set-option -p -t "$R1" @label "bên trong subagent (trực tiếp)"
tmux set-option -p -t "$R2" @label "kế hoạch và tiến độ"

tmux send-keys -t "$R1" "python3 -I .claude/hooks/follow-agents.py --root '$ROOT'" C-m
tmux send-keys -t "$R2" "python3 -I .claude/hooks/show-plan.py --root '$ROOT'" C-m
tmux send-keys -t "$L" "$CMD" C-m
tmux select-pane -t "$L"

[ "${TEAM_NO_ATTACH:-}" = "1" ] && exit 0
go
