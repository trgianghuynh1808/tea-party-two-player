# Chuyển server game sang Singapore

> **Đã chuyển xong (01/01/2027).** Server mới: https://tea-party-api.eridev.asia (Singapore). Game: https://tea-party-game.eridev.asia/. Phần dưới giữ lại làm lịch sử.

Làm tay, lúc không ai đang chơi.

## Vì sao

- Server Render hiện ở US West, xa Việt Nam nên thao tác trong game bị trễ.
- Render không cho đổi region của service đã tạo, nên phải tạo service mới ở Singapore.
- Gắn tên miền riêng **không** làm game nhanh hơn. Nó chỉ cho địa chỉ đẹp và ổn định (sau này đổi server không phải đổi địa chỉ).

Trong tài liệu này:

- `api.tenmien.com` là server (Render), `tra.tenmien.com` là client (Vercel). Thay bằng tên miền thật của bạn.
- Địa chỉ server cũ: `https://tea-party-two-player.onrender.com` (ghi trong `vercel.json`).

## 1. Chuẩn bị

- [ ] Chắc chắn không ai đang chơi: mở `https://tea-party-two-player.onrender.com/rooms`, danh sách phòng phải trống.
- [ ] Render → service cũ → **Environment**: chép lại **tất cả** biến và giá trị (lưu nơi riêng tư, không đưa vào git).
  - `NODE_VERSION`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `ADMIN_TOKEN`
  - Biến khác nếu có, ví dụ `PRICE_SCALE`
- [ ] Vercel → project → **Settings → Environment Variables**: chép lại `VITE_SERVER_URL` và `VITE_PRICE_SCALE` (nếu có).
- [ ] Sao lưu dữ liệu chơi (cần `ADMIN_TOKEN`). Xem danh sách người chơi:

  ```bash
  export ADMIN_TOKEN='dán-token-vào-đây'
  curl -fsS -H "Authorization: Bearer $ADMIN_TOKEN" \
    https://tea-party-two-player.onrender.com/admin/users > users.json
  ```

- [ ] Sao lưu từng người chơi (tên có dấu hoặc khoảng trắng phải mã hoá URL, ví dụ `Ngọc` là `Ng%E1%BB%8Dc`):

  ```bash
  curl -fsS -H "Authorization: Bearer $ADMIN_TOKEN" \
    https://tea-party-two-player.onrender.com/admin/users/Ng%E1%BB%8Dc > backup-ngoc.json
  ```

  Mở file kiểm tra có `money` và đồ đạc. Để các file này ngoài thư mục dự án.

  Nếu cần khôi phục: gửi **phần `shop`** trong file (không phải cả file) bằng `PUT /admin/users/<tên>/shop`, xem README mục "Decorating & saving".

Bình thường không cần khôi phục gì: server mới dùng chung database Upstash nên thấy ngay dữ liệu cũ.

## 2. Tạo Web Service mới trên Render

Chọn **New → Web Service** (không chọn Blueprint, vì `render.yaml` không khai báo region).

- [ ] Repo: cùng repo GitHub
- [ ] Branch: `main`
- [ ] Region: **Singapore**
- [ ] Plan (Instance Type): **Free**
- [ ] Runtime: Node
- [ ] Build Command: `npm ci --include=dev && npm run build`
- [ ] Start Command: `npm start`
- [ ] Health Check Path: `/health`
- [ ] Environment:
  - `NODE_VERSION` = `24`
  - `UPSTASH_REDIS_REST_URL` = giống service cũ
  - `UPSTASH_REDIS_REST_TOKEN` = giống service cũ
  - `ADMIN_TOKEN` = giống service cũ
  - Mọi biến còn lại của service cũ (ví dụ `PRICE_SCALE`)
- [ ] Auto-Deploy: **On Commit**
- [ ] Build Filters → Ignored Paths (giống `render.yaml`):
  - `.agents/**`
  - `scripts/**`
  - `tests/**`
  - `**/*.md`
  - `playwright.config.ts`
- [ ] Deploy xong, ghi lại địa chỉ `...onrender.com` của service mới.
- [ ] Mở `https://<service-mới>.onrender.com/health`, phải thấy `"ok":true`.
- [ ] Trong Logs có dòng `Saving shops to Upstash Redis` và `Admin API enabled`.

Chưa vào chơi trên server mới ở bước này.

## 3. Gắn tên miền phụ

- [ ] Render → service **mới** → **Settings → Custom Domains** → thêm `api.tenmien.com`.
- [ ] Vercel → project → **Settings → Domains** → thêm `tra.tenmien.com`.
- [ ] Ở nơi quản lý DNS, tạo 2 bản ghi **CNAME** đúng theo giá trị Render và Vercel hiển thị (`api` và `tra`).
- [ ] Nếu DNS ở Cloudflare: đặt cả hai là **DNS only** (mây xám), không bật proxy.
- [ ] Chờ cả hai báo đã xác minh và có HTTPS (vài phút, đôi khi lâu hơn).
- [ ] Mở `https://api.tenmien.com/health`, phải thấy `"ok":true`.

## 4. Đổi client và các chỗ còn ghi địa chỉ cũ

- [ ] Vercel → **Settings → Environment Variables**: `VITE_SERVER_URL` = `https://api.tenmien.com` (không có `/` ở cuối).
- [ ] Nếu server có `PRICE_SCALE` thì `VITE_PRICE_SCALE` phải cùng giá trị. Nếu server không đặt thì client cũng không đặt.
- [ ] Vercel → **Deployments** → **Redeploy** bản mới nhất (biến `VITE_*` chỉ có tác dụng sau khi build lại).
- [ ] GitHub → repo → **Settings → Secrets and variables → Actions → Variables**: sửa `VITE_SERVER_URL` thành `https://api.tenmien.com`. Workflow `.github/workflows/keep-server-awake.yml` dùng biến này để ping server 5 phút một lần; quên sửa thì server mới sẽ ngủ.
- [ ] `vercel.json`: 2 dòng `redirects` của `/portal` và `/portal/` đang ghi cứng địa chỉ cũ. Đổi `destination` thành `https://api.tenmien.com/portal`.
- [ ] `README.md` (mục "Custom furniture via the portal"): đổi địa chỉ portal cũ thành `https://api.tenmien.com/portal`.
- [ ] Commit 2 file trên và đưa lên `main` theo quy trình thường lệ (push `main` là deploy cả Render lẫn Vercel).

## 5. Kiểm tra

Đến khi tắt server cũ: chỉ xem, **đừng mua, bán, câu cá hay làm gì đổi dữ liệu**, và đừng mở địa chỉ cũ.

- [ ] Mở `https://tra.tenmien.com`. Địa chỉ mới nên trình duyệt không còn nhớ tên: nhập **đúng tên cũ** (dữ liệu lưu theo tên; hoa/thường không quan trọng, nhưng dấu tiếng Việt phải đúng).
- [ ] Tiền, đồ đạc, nhà, vườn còn đủ.
- [ ] Người thứ hai vào được cùng phòng.
- [ ] Mini game chạy được với 2 người, đỡ giật.
- [ ] `https://tra.tenmien.com/portal` chuyển sang `https://api.tenmien.com/portal` và đăng nhập được.

## 6. Tắt server cũ

- [ ] Ngay khi kiểm tra đạt: Render → service **cũ** → **Settings → Suspend**. **Không xoá.** Hai server cùng chạy trên một database có thể ghi đè dữ liệu của nhau.
- [ ] Tải lại (hoặc đóng) mọi tab game đang mở trên cả hai máy. Người chơi kia dùng địa chỉ mới `https://tra.tenmien.com`.
- [ ] GitHub → **Actions** → "Keep Render server awake" → **Run workflow**, phải chạy xanh.
- [ ] Chơi thử một ca, thoát ra vào lại, tiền vẫn đúng.

## Quay lại nếu lỗi

Làm theo đúng thứ tự, lúc không ai đang chơi:

- [ ] Suspend service **mới** (Singapore).
- [ ] Render → service cũ → **Resume**, chờ `/health` trả `"ok":true`.
- [ ] Vercel: `VITE_SERVER_URL` về giá trị đã chép ở bước 1, rồi **Redeploy**.
- [ ] GitHub variable `VITE_SERVER_URL` về giá trị cũ.
- [ ] `vercel.json` và `README.md`: trả `/portal` về `https://tea-party-two-player.onrender.com/portal`, đưa lên `main`.
- [ ] Tải lại mọi tab game.

## Ghi chú: vị trí database

README khuyên đặt Upstash gần server Render, nên database có thể đang ở US West. Kiểm tra trong trang Upstash. Nếu đúng thì sau khi chuyển, việc đọc/ghi dữ liệu (mở phòng, lưu quán) vẫn phải đi sang Mỹ. Chưa cần đổi trong lần này; nếu thấy mở phòng chậm thì tính việc chuyển database thành một đợt riêng, vì phải chép dữ liệu sang.
