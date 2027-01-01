# Nguồn hình mini game

Tải ngày 2026-12-31 và 2027-01-01 (các màn 2-6). Thư mục này chỉ giữ những file gốc mà `build_minigame.py` đọc; script ghép ra
`client/public/assets/minigame/` (kèm `LICENSE.txt`) và `client/src/scenes/miniGameAtlas.json`.
Mọi hình đều đã sửa: cắt rời, ghép lại, đổi cỡ; đom đóm và lấp lánh được tô màu,
nền màn 2 (hồng), màn 5 (hoàng hôn) và núi màn 6 được đổi màu từ nền của Seasonal Tilesets.

| Thư mục | Gói, tác giả | Giấy phép | Dùng cho |
|---|---|---|---|
| `seasonal-tilesets/` | [Seasonal Tilesets](https://grafxkid.itch.io/seasonal-tilesets), GrafxKid | CC0 1.0 | nền, đất, cây, bụi, hoa, hàng rào, biển gỗ của bốn mùa; cửa, cầu gỗ, nước biển |
| `pixel-adventure-1/` | [Pixel Adventure 1](https://pixelfrog-assets.itch.io/pixel-adventure-1), Pixel Frog | CC0 1.0 | gai, cờ điểm lưu, cúp, thùng, mũi tên xuất phát; lò xo, cưa, bè, xích, bụi, pháo giấy; đất màn 2 và màn 5 |
| `kenney-pixel-platformer/` | [Pixel Platformer 1.2](https://opengameart.org/content/pixel-platformer-0), Kenney | CC0 1.0 | nút đạp, xương rồng, người tuyết, nấm |
| `kenney-platformer/` | [New Platformer Pack](https://kenney.nl/assets/new-platformer-pack), Kenney | CC0 1.0 | dây |
| `kenney-particles/` | [Particle Pack](https://opengameart.org/content/particle-pack-80-sprites), Kenney | CC0 1.0 | đom đóm, lấp lánh |
| `kenney-mobile-controls/` | [Mobile Controls](https://opengameart.org/content/mobile-controls), Kenney | CC0 1.0 | nút tròn, biểu tượng nhảy |
| `game-icons-net/` | [Rope coil](https://game-icons.net/1x1/delapouite/rope-coil.html), Delapouite, game-icons.net | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), bắt buộc ghi nguồn | biểu tượng dây |

`mat.png` (thảm cổng) thu nhỏ từ hình thảm cói có sẵn trong game, `client/public/assets/decor/rug_jute.png`.

`gate.webp`: hình cổng do chủ dự án cung cấp, không thuộc các gói trên. Đổi cổng: thay file này (nhìn thẳng, nền trắng),
xem lại các số `GATE_...` trong script rồi chạy lại.
