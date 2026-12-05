# Cấu hình scripts/run-task.sh cho tea-party-two-players

# Model theo nhãn: [dễ] [vừa] [khó]
MODELS=(
  "anthropic/claude-haiku-5-5"   # [dễ] bậc rẻ nhất; fail thì leo lên bậc kế (xuống dưới)
  "anthropic/claude-sonnet-5-5"       # [vừa] mặc định (bước không thuộc client/ hay server/, vd tests/)
  "anthropic/claude-sonnet-5-5"       # [khó] (shared/ hoặc cả 2 phía); kẹt nữa thì chuyển Claude
)

# [vừa] chọn model theo thư mục của file đầu tiên trong bước
MEDIUM_RULES=(
  "client/=anthropic/claude-sonnet-5-5"       # UI/Phaser: dùng model mạnh hơn
  "server/=anthropic/claude-sonnet-5-5"   # server: bậc giữa, fail thì leo lên
  "tests/=anthropic/claude-haiku-5-5"    # tests/: bậc rẻ, fail thì leo lên
)

# Bước viết test chạy phiên OpenCode mới (không --continue): plan đã mô tả test từng bước nên không cần lịch sử phiên
FRESH_RULES=("tests/")

# Verify do Claude làm (gõ "verify" sau khi OpenCode xong) để tiết kiệm quota OpenCode
DEFAULT_VERIFY_AGENT="claude"
DEFAULT_VERIFY_MODEL="openai/gpt-6.2-sol"   # chỉ dùng khi VERIFY_AGENT=opencode
DEFAULT_VERIFY_URL="http://localhost:5173/?test=1"
DEFAULT_CHECK_HINT="npm run typecheck và chỉ các Playwright spec mà bước nêu tên (npx playwright test tests/<file>.spec.ts -g \"T1\"), không chạy cả bộ test"
DEFAULT_VERIFY_HINT="Game 2 người chơi: tính năng liên quan tới phòng/đồng bộ thì mở 2 session và cho cả 2 vào cùng phòng."

BATCH_MAX="${BATCH_MAX:-4}"
MAX_RUNS="${MAX_RUNS:-20}"

# Node mặc định của máy là v20.9.0: quá cũ cho `import ... with { type: "json" }` của Colyseus, nên web server của Playwright chết
# và mỗi bước test của Dev mất 2 phút timeout. Ghim Node 20.19.5 cho mọi bước (opencode và Playwright kế thừa PATH này).
[[ -x "$HOME/.nvm/versions/node/v20.19.5/bin/node" ]] && export PATH="$HOME/.nvm/versions/node/v20.19.5/bin:$PATH"
