# Tiệm Trà Bé Ngọc Giang

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Phaser](https://img.shields.io/badge/Phaser-3.90-8E44AD)
![Colyseus](https://img.shields.io/badge/Colyseus-0.18-F5A623)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white)
![Tests](https://img.shields.io/badge/tests-Playwright-2EAD33?logo=playwright&logoColor=white)

Online co-op boba tea shop game for up to 5 players (npm workspaces monorepo).

- `server/` — Node.js + TypeScript + Colyseus 0.18 (`BobaShopRoom`: up to 5 players per room; `PresenceRoom`: who is online, used for invites; `SharedShop`: money + furniture + garden + livestock farm + progression shared by all rooms)
- `client/` — Vite + TypeScript + Phaser 3.90
- `shared/` — constants, station layout, movement code and Colyseus Schema used by both sides

## Contents

- [Run](#run)
- [Gameplay](#gameplay)
- [Mobile](#mobile)
- [Install as an app](#install-as-an-app)
- [Play online with a friend (free)](#play-online-with-a-friend-free)
- [Dev options](#dev-options)
- [Decorating and saving](#decorating--saving)
- [Controls](#controls)

## Run

Needs Node 22 or newer; `.nvmrc` pins Node 24, the version production runs (`nvm install` once, then `nvm use`).

```bash
npm install
npm run dev   # server: ws://localhost:2567, client: http://localhost:5173
```

Open http://localhost:5173:

1. Pick a username (remembered by the browser) and, the first time, a 4-digit PIN for it, typed twice. Players from before
   PINs are asked at their next sign-in. The PIN is only asked again on a new device or browser (see "Player PINs").
   A name without a character first creates one: one of four people (**Mai**, **Linh**, **Khoa**, **Tuấn**), a free
   hairstyle, and the hair and eye colours. Leaving halfway saves nothing; the name is asked again next time. Players from
   before the wardrobe existed are asked once too: they also pick one whole outfit as a gift, and their money, EXP, shop,
   house, pets, garden, rod and fish stay as they were. The character is saved per username. Later changes of clothes, hair
   and colours are made in the wardrobe (**👗 Thời trang**); the person itself stays.
2. Press **Tạo phòng** to open your own room. The lobby also lists other open rooms (title, who's inside,
   players/2). Press **Xin vào** on someone else's room to ask its host to let you in; the host sees a
   **Đồng ý / Từ chối** popup (several requests queue up). Accepting lets you in straight away if you are still
   waiting in the lobby, and asks you first if you have moved on. If the host declines, leaves or doesn't answer
   within 60 seconds, the lobby shows the reason and you can ask again.
3. To bring a friend in the other way, the host presses **Mời** in-game: it lists everyone online in the system,
   each with a **Mời** button. The invited player sees a popup with the inviter and room name — in the lobby or
   while playing elsewhere — and **Đồng ý** joins that room; **Từ chối** closes it. They only leave the room they
   were in (and its running shift) once they got into the new one; if it is full, **Thử lại** tries again.

**🏆 Xếp hạng** and **👥 Bạn bè** open from the lobby and in a room (on phones from **☰ Menu**):

- Leaderboard: one tab for the overall score and one each for level, money in hand, money earned, tea shop shifts,
  restaurant shifts, fish and harvests. It shows the top 50 and your own place; the chosen player's character stands
  beside the list. The overall score is the average of the other boards, each worth 0–100 by rank.
- Friends: **Người chơi** lists everyone (search by name, who is online), **Bạn bè** your friends, **Lời mời** the
  requests you got and sent. Someone online hears about a request at once (at most once per 10 minutes from the same
  player); otherwise it waits for them, with a number on the button. Two players who ask each other become friends straight away. Friends are saved per username.

**💬 Chat** opens from the lobby and in a room (or press **Enter**). It is a window beside the game, which goes on meanwhile:

- **Chung** is for everyone online; it keeps the last 50 messages until the server restarts. Below it are your friends, for
  private messages: only friends can write to each other. The last 50 messages with each friend are saved, so someone offline
  reads them when they come back.
- Numbers count what you haven't read: on the chat button, on the friend's name in the window and on **💬** in the friends list.
  In the lobby, or while no shift, fishing or mini game is on, a private message also shows as a short notice; tap it to answer.
- What a player in your room writes also shows for a few seconds over their head, or below or beside them where that would cover someone or the HUD. **🔒** marks a private message: only the two of you see it.
- A message has at most 200 characters. After 5 in a row you can send one every 2 seconds.
- What you typed and didn't send stays when the window closes, until you reload the page or change your name.
- In a mini game the window is lower and at the top left, clear of the climbers. On small screens it closes when the game starts.
- Ending a friendship deletes the messages of the two, and so does deleting a player in the portal. Private messages are not
  part of the admin backup of a player.
- Whoever can sign in with a name can read its private messages: anyone while it has no PIN, and a 4-digit PIN is not strong protection. Don't write secrets, passwords or PINs (the window says so above the messages).

Player PINs (`shared/src/pin.ts`, `server/src/auth/`, `client/src/ui/PinPanel.ts`):

- **What it is for**: 4 digits keep friends who know each other from signing in with somebody else's name, by a typo or as a
  joke. It is not real account security: don't reuse a PIN that matters elsewhere.
- The first one to set a PIN for a name keeps the name. Names without a PIN work as before. Setting one ends every other
  session of that name; other tabs of the same browser connect again by themselves, other devices are asked for the PIN.
- The device that set or entered the PIN is remembered (a token in the browser's storage; clearing site data means entering it again).
  **Đổi tên khác** leaves the PIN screen for another name. On phones the screen has its own number keys.
- Setting a PIN fails (server busy, too many set from this network): **Để sau, vào chơi trước** lets you play, and the next sign-in asks again.
- **Wrong tries**: the 5th wrong PIN for a name locks it for 30 seconds, and each further one for twice as long, up to an
  hour; the right PIN, or 24 hours without a wrong one, starts the count over. One network has 20 wrong tries over all names, then
  1 minute doubling up to an hour (forgotten after 6 quiet hours), and can set 20 PINs, then waits 10 minutes or more (forgotten after a quiet hour).
- **Forgotten PIN**: players can't change or recover it themselves, an admin resets it: portal → the player → **Đặt lại mã PIN**, or the
  admin API below. Whoever signs in with the name next sets the new PIN, so tell the player to do it right away.

Rooms & usernames (`shared/src/lobby.ts`, `server/src/rooms/BobaShopRoom.ts`, `server/src/rooms/PresenceRoom.ts`):

- A room holds at most 5 players (2 while somebody in it still runs an older version of the game). Each username has its own shop save (wallet + furniture). A room shows the
  furniture of whoever opened it (the host). Everyone in the room can decorate: everyone may add new pieces (paid from
  their own wallet) and move / turn / sell placed furniture (the refund goes to the host).
- Rooms are private: joining needs a one-time invite token (valid 2 minutes, not used up when the room turns out full) that only the host can send —
  either with **Mời** or by approving a **Xin vào** request. A player coming back to their own seat (dropped,
  or refreshing the page) doesn't need one, nor does the host coming back to their room while a guest is still in it. The e2e server (`DEBUG_WARP=1`) skips the check so old tests can
  join by room id.
- Every named client (lobby or in-game) also keeps a tiny connection to the `presence` room, so the server
  always knows who is online — that's what the invite list, the invite popup, and the lobby's ask-to-join
  requests and answers run on.
- A name can only be used by one connected player. The same name from the same browser replaces a stale tab
  (closed but not detected yet, or open twice); from another browser it is refused while its owner is online.
- Lost connection (closed tab, network): the player stays in the room (shown 💤) for 2 minutes
  (`RECONNECT_GRACE_SECONDS`). Coming back with the same name (**Vào lại** in the lobby, or refreshing the page)
  takes over the same character, position and held cup.
- A room with nobody left (after the 2 minutes for dropped players) is removed.
To play from another machine on the same LAN, open the **Network** URL printed by Vite (e.g. `http://192.168.x.x:5173`).

## Gameplay

- The shop starts closed: walk around and practice, then press **Bắt đầu ca** to open a 4-minute shift.
- At the end of the shift you get 1–3 stars based on shift earnings ($120 / $260 / $420 for one or two players; each further player brings more customers and raises the goals, `venueFor`), plus served/missed stats. The shift's earnings (minus penalties) are split equally between the players in the room
  and added to each player's wallet; leftover dollars go one each to the first players, and no wallet goes below $0.
- Money from $10,000 on is shortened and rounded down (`$12.5K`, `$1.25M`, `$2.4B`); hover or tap your wallet to see every
  digit. Listed prices and buy buttons are short too (`$50K`), but only when no digit gets lost (`$12,550` stays whole).
  Questions to confirm, what is missing and what you get back always show the full amount (`$12,500`).
  Leaving mid-shift forfeits your share. Wallets carry over between shifts and rooms.
- When the shift ends, everyone's hands are emptied in both the tea shop and the restaurant; items already on counters, machines or shelves stay where they are.
- **Thời tiết** (chung cho mọi phòng, chỉ để xem): cứ 10 phút đổi một lần, xen kẽ ban ngày và ban đêm; mỗi mùa gồm 1 buổi
  sáng và 1 buổi tối, theo thứ tự Xuân, Hạ, Thu, Đông rồi lặp lại (chu kỳ 80 phút, tính theo giờ thật của server). Mỗi mùa có màu
  phủ và hạt riêng (cánh hoa, mưa, đom đóm, lá rơi, tuyết) ngoài trời; trong nhà chỉ phủ màu nhẹ, trong mini game thì không phủ. Widget ở giữa phía trên (trước cổng Mini game thì ở góc phải) cho biết
  mùa, buổi và thời gian còn lại tới lần đổi kế tiếp. Thời tiết không ảnh hưởng gameplay.
  Khi trời mưa (Xuân · ban đêm), nhân vật đứng hoặc đi ngoài trời (sân, ao, vườn) cầm dù; trong nhà thì không. Người được cõng hoặc bế
  cầm dù thay người cõng: dù nằm trên đầu người được cõng.
  Ban đêm, các món đèn trong nhà (đèn bàn, đèn lồng, đèn sàn, đèn cong đồng, đèn đầu giường, đèn tường phòng tắm) tỏa một quầng sáng ấm nhỏ, mờ dần sau 3 giây; ban ngày không sáng. Đèn chỉ là hiệu ứng hình ảnh.
- The counters (**Bàn**) in the middle hold one cup each: put a cup down / pick it up with Space to pass it to your teammate.
- **Nhân viên** (free, always there): during a tea-shop shift a staff NPC makes a whole pending drink (toppings included) at the
  machines, then carries it to the table or the delivery counter of the most urgent order that still waits for it. Her payment is the
  same as a player's delivery. A thought bubble beside her head shows what she is doing (the next ingredient, or "Giao" while she carries
  a finished drink). She does nothing in the restaurant.
- **👗 Thời trang** (side panel, while in a room) opens the wardrobe: hair, eye colour, tops, bottoms, whole outfits, shoes, hats
  and ears, glasses, neck, back and tail. Tap a thing to try it on and drag the figure to turn it; only what you buy is paid
  for, from your own wallet, and it is yours for good (nothing can be sold back). Everything fits all four people. A whole outfit
  replaces top and bottom and the other way round; a slot without anything shows the plain default clothes. **Bộ phối** keeps
  three outfits. The others see the change at once. Clothes are for looks only. The Christmas clothes are sold only while
  the Noel event runs, the Tet clothes (brocade áo dài, áo tấc, lion dancer, turbans, blossom branches...) only while the Tet event
  runs; bought ones stay.
- **🗺️ Bản đồ**: the little map in the side panel shows what is around you and who is elsewhere; each face has the color of that player's ring. Press it for the big map: a
  tab for the street, every area and each house you own; press a place (a door, a machine, the dock, a plot, a barn, a bed...) on the
  picture or in the list to be there at once. Not possible during a shift, in a mini game, while fishing or while being carried: the
  map says why. Only what is bought or open is on it. On phones the little map is hidden while building or decorating and is below
  the orders during a shift.
- The actions below work for every character, in the clothes they wear; everybody sees the same. The buttons are in the
  bottom-left corner of the game box (on phones: in the **💃 Cảm xúc** grid).
- **Múa**, **Ăn vạ**, **Ngủ** (**💃 / 😭 / 😴**): dance in place, lie on the floor and kick, or lie down and sleep on the floor.
  Press the button again, or walk, sit, lie down, use a door, interact or fish, to stop. Starting one stops the others.
- **Cõng** and **Bế** (**🫂 / 🤲**): whoever presses carries the nearest free player on the back, or holds them in the arms. The other
  player must be close (within about 110 px, same area) and not busy (in bed, on a seat, fishing, or in another pair action).
  The carried player follows through doors and cannot walk, dance, cry, sleep or interact. The carrier presses
  **⬇ Thả xuống**, or the carried player **⬇ Xuống**, to end it. The two exclude each other.
- **Ôm** and **Hôn** (**🤗 / 😘**): same closeness and busy rules; the other player is pulled next to the one who pressed. Either
  player ends it (**✋ Buông ra** / **✋ Dừng hôn**); walking, using a door, sitting, lying down, fishing or starting a shift ends it
  too. Other actions are refused meanwhile. The two exclude each other.
- **Nhân viên nhà hàng** (free, always there): during a restaurant shift this NPC makes the glass drinks (orange juice, black coffee,
  latte) from start to finish at the restaurant's crates and machines, then carries each one to the table or the take-away
  counter that ordered it. Her payment is the same as a player's delivery. Finished drinks she can't deliver to a waiting order are
  dropped. A thought bubble beside her head shows what she is fetching. She does nothing in the tea shop.
- In the **Đơn hàng** panel, a drink that an NPC is making right now is marked "Nhân viên đang làm" (tea shop) or "Đầu bếp đang làm"
  (restaurant) until it is served.
- Customers order drinks (see the **Đơn hàng** panel). Each order has a timer; serve it before it runs out.
- Every drink has its own recipe (ordered steps), shown on its order card; the **?** next to it opens a step-by-step
  cooking guide (`client/src/ui/RecipeGuide.ts`).
- The back wall holds nine machines: the teas and toppings on the left, the shared **Sữa** in the middle, and the fruit juices
  (🍊 cam, 🍉 dưa hấu, 🍋 chanh) on the right. Two cup shelves stand on the floor: one by the left wall and one by the right wall, near the juice machines.
- Each machine adds one ingredient. Machines marked ⏱ take time: put the cup down, wait for "Xong!", press Space again to pick it up.
- Machines refuse steps that don't lead to any drink on the menu. Throw a cup in the trash bin to start over.
- Delivering pays the drink price, plus a $5 tip per drink if served with more than half of the time left.
- Difficulty ramps up during a shift: customers come every 11s → 7s and wait 85s → 55s.
- A customer walking out costs $10 and resets the combo. Completing 3+ orders in a row gives +20%, 6+ gives +50% (🔥 combo in the HUD).
- Special customers: 👑 VIP (double price, waits only 35s), 🧐 picky (+$10 if fast, half price if slow), 👨‍👩‍👧 group (2–3 drinks, pays once all are delivered).
- A finished cup left on a timed machine spills after 6s (the bar turns red, "Sắp tràn!").
- Beds (furniture with `role: "bed"` in `shared/src/decor.ts`): stand next to one with empty hands and press Space to
  lie down (head on the pillow, 💤). Works for beds in the shop and beds built in the yard. Space or walking gets
  you up in front of it. One player per bed; starting a shift, selling / erasing or moving the bed gets the sleeper
  up / moves them with it (`BedSpot`, `bedSpots`, `findBedSpot` in `shared/src/index.ts`).
- Seats (furniture with `role: "seat"` in `shared/src/decor.ts`): stand next to a chair with empty hands and press
  Space to sit down (the character is drawn sitting on it, in their own clothes). Works for chairs in the tea shop and the restaurant, and for
  chairs built in the yard. Space or walking gets you up in front of it. One player per seat; NPC customers never pick
  a seat a player is using; starting a shift, selling / erasing or moving the seat gets the sitter up / moves them with
  it. While a shift is running the indoor chairs (tea shop and restaurant, whichever venue the shift plays at) are
  locked: no outline, no sit hint and no sitting — station and table service still work; after the shift ends they can
  be used again. Yard chairs stay usable during a shift (`SeatSpot`, `seatSpots`, `findSeatSpot`,
  `isPlayerSeatEnabled` in `shared/src/index.ts`).
- Bath tubs (`bath_tub_empty`, `bath_tub_water`) are seats only players use: press Space next to one to soak ("Ngâm bồn"),
  Space or walking gets you out. A tub holds **2 people**, each in their own place (`seatSlots` in `shared/src/decor.ts`,
  `Player.seatSlot`). The soaker is lifted 14 px onto the tub edge (`sitLift`) and most of the upper body shows
  (`sitVisibleShare` 0.75); the water line stays where it was. A third player is refused ("Bồn tắm đủ người rồi").
  Same shift lock and yard rules as chairs.

- Noel menu: while the Noel event's special menu is on, customers also order **Trà gừng quế** ($30, Trà đen → Chanh dây)
  and **Cacao nóng** ($38, Sữa → Trân châu → Kem cheese) in the tea shop, and **Bánh khúc cây** ($58, blended then boiled
  egg + brewed coffee on a plate) in the restaurant. The staff member and the chef can make them. When it is switched off,
  nobody orders them any more, and orders already taken can still be made and served.

- Tet menu: while the Tet event's special menu is on, customers also order **Trà sen Tết** ($32, Trà xanh → Kem cheese) and
  **Hạt dưa đỏ** ($30, Dưa hấu → Trân châu) in the tea shop, and **Bánh chưng** ($57), **Hộp mứt Tết** ($54) and **Mâm ngũ quả** ($25) in the
  restaurant, with the same rules as the Noel menu.

- Noel gift boxes: while the Noel event's gift boxes are on, a box falls in the yard every 2-4 minutes (the first after
  20 seconds, at most 3 at once), on open ground, never inside a house or a fenced-in place. Walk onto it to open it:
  $15-$40 for whoever gets there first, up to 8 boxes per player per day (Vietnam time). A pointer at the edge of the
  screen shows the way to the nearest box. A box nobody takes disappears after 10 minutes.
  During Tet lucky money envelopes (**bao lì xì**) fall by the same rules and count towards the same 8 a day.

Add or change drinks, ingredients and machines in `shared/src/menu.ts`; shift length, pace and star thresholds per venue in `shared/src/venues.ts`.

### Restaurant

- Outside, walk left from the tea shop to the restaurant (🍽️); its doormat leads into a bigger, scrolling kitchen + dining room.
- The shift card offers two start buttons: **Tiệm trà** or **Nhà hàng** (the place you're standing in is first). The shift's
  customers come to that venue only; combo, special customers, tips and the split work the same.
- Kitchen: crates hand out raw ingredients; cookers process one ingredient each (🔪 board, 🍳 pan, 🍲 pot, 🔥 grill,
  🍟 fryer, 🌀 blender, ☕ coffee machine). Hot cookers burn food left too long (it must go in the trash).
- Shelves hand out plates, bowls and glasses. Plating goes one way only: take the container to the food (a cooker with
  finished food, a counter, or the crate of a part used raw) and press to scoop it in, in any order. Food can't be
  carried to a container. A container matching a dish exactly is served at the table or the take-away counter.
- Trash empties a container but keeps it. Harder dishes appear later in the shift.

- The dining room starts empty: everybody in the room can furnish it in decorate mode (buying with their own wallet and
  moving / turning / selling pieces; everything is saved with the host's furniture).
  Customers sit on seats placed next to a table there; with no seats, everyone orders take-away at **Mang đi**.

Menu, ingredients, cooking methods and the kitchen layout live in `shared/src/restaurant.ts`. Food art is cut
from `client/assets-src/sheets/food/` by `client/assets-src/tools/cut_food.py` (boxes in `food_cuts.json`).
The rooms, building fronts, stations and tables of the shop and the restaurant are drawn by
`python3 client/assets-src/shop-art/build_shop_art.py` (needs Pillow; sources in [CREDITS.md](CREDITS.md)).
Interaction rules live in `shared/src/interaction.ts` (`planInteraction`), used by the server to apply actions and by the client to preview them.

### Fishing pond

- Outside, walk further left past the restaurant to the **🎣 Khu câu cá** gate; its doormat leads into a pond.
  The wooden dock at the top is where you walk, and fish swim back and forth in the water below (everybody
  sees the same fish, a few more of them when more than two are in the room, each species with its own swimming animation). The pond is drawn as a cutaway view, with
  swaying weeds, rising bubbles and drifting lily pads. Every fish shows its name in a small label above it (rare
  and better add their rarity).
- From the yard, the **🎣 Câu cá** card in the **☀️ Sẵn sàng mở quán?** picker walks you into the pond and
  opens a 10-minute fishing session for the room (`FISH_SECONDS` overrides it); once at the pond, **Bắt đầu câu**
  does the same. When the time is up, a summary shows every player's fish count, fishing money and the
  biggest (priciest) fish they landed during the session.
- Space drops the hook straight down from where you stand. The rod you own appears in your hand (each level
  has its own look, and it bends while a fish is on the line), with the line running through the float down to the
  hook. Space again pulls it back up (a hook that reaches the pond floor also rises); it
  climbs back at the same speed, and fish can still take it on the way up. A hook that touches any part of a
  fish's body gets one try at it per cast (the chance depends on your rod and the fish's rarity). A fish that
  shakes it off darts away with a **Hụt!** beside the hook, which everybody sees. When a fish bites, ripples spread
  around the float with a ❗ and a **Cá cắn câu!**
  toast; hold Space, the **🤜 GIỮ để kéo** button, or press-and-hold directly on the control bar to reel it in.
  The reel panel has two separate bars: **🐟 Tiến độ kéo cá (chỉ tăng trong vùng xanh)** fills as the fish gets
  closer, and **🎯 Giữ thanh: con trỏ ▶ phải · thả: ◀ trái** is the control bar with the moving green safe zone
  and the tension pointer (the dark marker). Holding (on the control bar, the button or Space) makes the pointer
  run right; releasing lets it drift left — keep it inside the green zone, since reel progress only grows there.
  The control bar gets a pressed tint while you hold it. A hint under the bars says whether you are reeling
  (✅ Đang kéo cá!) or losing the fish (⚠️ Cá đang tuột — giữ ▶ phải / thả ◀ trái), and the control bar glows
  green inside the zone and turns red outside. The zone
  drifts back and forth and jerks to a new spot every few seconds; rarer fish get a narrower, faster zone with
  more jerks, while a better rod widens it a little. Stay outside too long and the fish escapes. A landed fish
  is sold straight into your own wallet; fishing money is never split.
- **Nàng tiên cá** (VIP, sells for $2,500) is a rare mermaid who swims into the pond for about 40 seconds every
  50–100 seconds, then dives away. Her bite is never missed: a cast that touches her takes the hook. Instead of
  the green zone, she starts a beat-matching duet: 6 beats, 1.1 s apart; the glow ring shrinks onto the target
  ring, and you press Space (or the **🎵 NHỊP!** button) when it lines up. Four hits within the window land her;
  three misses make her swim away. She is listed in the fish guide under **VIP**, and a toast announces when she
  appears.
- **Chàng tiên cá** (VIP, sells for $3,000) is the second VIP and works exactly like her: each scheduled
  appearance is either the mermaid or the merman (random), only one VIP is in the pond at a time, same beat-matching
  duet, listed under **VIP** in the fish guide, and the toast uses the right name.
- There are 15 random fish in 5 rarities (plus the 2 VIPs) and 5 rods. A better rod makes rare fish bite more often and reels faster, and
  its line has its own colour (brown, green, blue, purple, gold for levels 1–5); buy the next level with your own
  money in the pond HUD. The rod level is saved per username (like the wallet).
- While at the pond, the sidebar swaps the orders panel for a read-only fish & rod guide: every species grouped by
  rarity with its sprite icon, name and price, every rod with its price and reel speed, the one you own highlighted
  (`client/src/ui/FishGuide.ts`). Leaving the pond brings the orders back. Every landed fish is also kept in the
  per-username fish log ("sổ cá"): the guide lights up species you have caught with their count (×n), dims the ones
  you have never caught, and shows "Đã bắt X/Y loài"; the log is saved with the shop and survives restarts.
- Fishing is not a shift: a shift can't start during a session, and a session can't start during a shift.
  The pond has no furniture, so decorate mode is off there. Numbers live in `shared/src/fishing.ts`; rendering
  and UI in `client/src/scenes/PondView.ts` and `client/src/ui/FishingPanel.ts`; the pictures are built by scripts in
  `client/assets-src/tools/`: `build_fishing_art.py` (15 fish in `client/public/assets/fish/`, 5 rods in
  `client/public/assets/rod/`; sizes in `client/src/scenes/pondArt.ts`), `build_pond_scene.py`
  (`client/public/assets/pond/`; placement in `client/src/scenes/pondScenery.ts`) and `cut_mermaid.py` (the two VIPs).
  The third-party packs they use are listed in [CREDITS.md](CREDITS.md).

### Kinh nghiệm & hồ sơ nhân vật

- Every player has EXP and lifetime stats, saved per username in the same place as the wallet and the fish log
  (`shared/src/progression.ts`), so levels and stats survive changing rooms and server restarts.
- EXP is earned when a shift finishes (+20 for either venue), when you land your first fish of a fishing session
  (+15 right away, once per session even if you leave the room and come back), and for each successful hand harvest in the garden (the species' own EXP, from 5 for nha đam up to
  48 for saguaro; a hired worker's harvest credits the garden's host the same way, with the harvest count; the
  outcome line shows "Thu hoạch …: +N EXP" for hand harvests). A fishing
  session that ends empty-handed still counts a turn, just no EXP. The shift results and the fishing results show each
  player's "+N EXP", and a green "🎉 Lên cấp N!" message tells you when you reach a new level.
- Levels start at 1; going from level L to L+1 costs `50 × L` EXP and the remainder carries over. There are no
  level rewards yet.
- A profile button sits in the top-left corner (your character's avatar, level and an EXP bar); clicking it opens
  a popup with your character (drag to turn it), the EXP inside the level / total EXP, turns per activity (tea-shop shifts, restaurant shifts,
  fishing sessions, garden harvests), your wallet balance and **Tiền đã kiếm (từ khi ra mắt)**. It keeps updating
  while the popup is open.
- Click another player's character in the room to open their profile in the same popup (name, avatar, level and
  EXP, turns, wallet, earnings); it keeps updating and closes with ✕, Esc or a click outside. It does not open in
  decorate or build mode, or when you click your own character.
- **Tiền đã kiếm** is the total actually received from positive shift splits, fish sold automatically and
  vegetable sales; it does not subtract spending or losses and never counts starting money or refunds.

### Vegetable garden

- Outside, the street's right end (opposite the fishing gate) has the **🌱 Vườn rau** gate; its doormat leads into
  a garden next to the pond.
- The garden has four lands (ô đất), each with six plots (a 3×2 grid of plots): 24 plots in all. Lands are bought
  one by one, in order, at $400, $600, $900 and $1,300; buying a land opens its six plots. Everything is done in the
  **🌱 Vườn / 🛒 Cửa hàng / 🏚️ Nhà kho** sidebar panel while you are in the garden. The **🌱 Vườn** tab shows the
  four land cards with their plots, the workers and the birds; the workers do the tending (sới đất, gieo hạt, tưới,
  thu hoạch, bắt sâu). In the **🛒 Cửa hàng** tab, **Mua Ô** buys the next land in order. You never pick a plot.
- The host sees the first steps **Mua đất → Thuê nhân viên → Mua hạt** at the top of the panel, ticked off as they are
  done and gone once all three are. While the garden has no land or no worker, a warning stays above the seed list:
  seeds bought now can't be sown yet (buying still works).
- A green line in the panel tells what the workers just sowed and harvested, with the EXP the host got
  (`+N EXP`), in batches at least 5 s apart. What they did while the host was offline, or while you were outside the
  garden, comes as one "Lúc bạn vắng..." summary when you walk in.
- A little pixel-art **workers' wooden house** (thatched roof, a clear door) stands on the left of the garden,
  facing the open lawn in front of the plots. It is always there and never covers the plots, their labels or the
  exit; its door's foot is where every hired worker starts and ends each trip.
- There are no pots: a plot only needs to be bought (with its land) and tilled before sowing. Seeds are sold per
  species in the shop's own Hạt giống section — 28 crops, listed cheapest first (cà rốt, xà lách, bắp, lúa mì,
  khoai tây, khoai lang, cà chua, ớt, súp lơ, vú sữa, nấm, dâu tây, bông, lúa gạo, mía, nho, mận, đào, hoa hồng,
  hoa nhài, chanh, chuối, dừa, cây cao su, dứa, dưa hấu, ca cao, cà phê). Each species has its own seed price
  ($5 to $70 before the price scale), sell price (about 2.5× the seed), growth time and harvest EXP (the seed row
  shows the price, the total grow time and the EXP; **Mua mỗi lần: 1 / 10 / 50 / 100** above the list sets how many seeds
  one click buys, the rows then show the total, and a lot you can't afford is locked with what is missing; e.g. cà rốt $5 / $13, grows in about 30s, 5 EXP; cà phê
  $70 / $175, about 105s, 48 EXP). Workers sow one of the species still in the shared seed store (catalog order,
  cà rốt first); a watered crop grows through seed → sprout → mature → ripe (5/5/20s × the species' growth factor);
  an unwatered plot waits at "đã gieo, chờ tưới".
- Every crop is a pixel-art sprite with a young, a mature and a ripe picture, plus an item picture used for the
  harvested vegetable in the warehouse and the shop thumbnails.
- Pests appear while the plant is mature, wiggling on its leaves as one of six pixel-art insects chosen by crop
  species (`PEST_ART_BY_SPECIES` in `farmArt.ts`). Crops can share an insect sprite, but a caught pest is stored by
  crop species in the shared warehouse ("Sâu <tên cây>"). Pests are for sale: one pest sells for 40% of its
  crop's sell price (`farmPestSellPrice`, at least $1; earnings are never scaled by the price scale).
- The garden belongs to the host: the host buys lands / seeds, hires workers, buys birds and sells the
  harvest (money goes to the host's wallet). The **🏚️ Nhà kho** tab shows the warehouse as three grids —
  **Hạt giống** (seeds), **Nông sản** (vegetables) and **Sâu** (pests) — and has one **Bán hết · +$X** button
  (host-only, the `sell_all` action) that sells every vegetable and every pest at once; there are no per-crop sell
  buttons and seeds are not sold. Tending (till, sow, water,
  harvest, catch pests) is done by the hired workers and birds; the panel has no tending buttons.
- The shop's **Nhân viên** section has one hire button, **Thuê nhân viên · $1,500**, and two looks to pick from,
  **Hoa hướng dương** (sunflower) or **Nấm** (mushroom). The look you pick is the one the new worker gets. The garden
  holds up to **8 workers** (the title shows `Nhân viên n/8`); the button is disabled when the garden is full or the
  host has less than $1,500.
- Every worker does all four tasks itself. A free worker takes the first job in the order **thu hoạch → tưới nước →
  gieo hạt → sới đất** that has a plot it can work on, and skips a plot another worker is already walking to, so two
  workers never head for the same plot. A worker first checks for work 6s after being hired and checks again every
  6s if there's nothing to do, even while nobody is in the garden. When it finds work, it walks to that plot in 4s,
  spends 0.8s there, then takes 5s to walk home and rests for 2s before checking again. On arrival it re-checks that
  exact plot (and the seed store, for sowing); if the job was already done meanwhile it skips it and heads home.
  Sowing takes the first species that still has a seed in the shared store (catalog order, cà rốt first) into the
  first owned, tilled, free plot. A worker never buys anything.
- The **🌱 Vườn** tab lists every worker as **Nhân viên 1…n** with what it is doing: resting at home, walking to a
  plot, working on it, or heading home. A worker on a trip is highlighted. Everybody sees the same list.
- Looks are kept across trips and reloads and the same for everybody in the room. Older saves: each old per-task worker becomes
  one general worker, keeping at most 8 (the first ones in the save). An in-progress trip keeps its original schedule
  and task; free workers are saved without a task.
- Everybody sees the same trip: the worker walks the grass lane around the lands, then steps onto the soil and
  stands just right of its plot, then retraces the route home and disappears. Its position
  follows the trip's absolute schedule (someone joining mid-trip sees the worker at the right point). At the plot
  it swings the task's tool (cuốc / xẻng / bình tưới / liềm). The tool gesture
  is just the animation — the server decides the actual work. Sprites live in
  `client/public/assets/farm/workers/<appearance>.png`, loaded by `client/src/scenes/farmWorkerArt.ts`.
- A successful tending action briefly puts the matching tool in the doer's hand — cuốc (sới đất), xẻng (gieo hạt),
  bình tưới (tưới nước), liềm (thu hoạch) — for about 0.8s, following the character as they move or turn; both
  players in the room see it. Catching pests stays bare-handed, and refused actions or panel trades show nothing.
- Birds are bought one at a time from **Cửa hàng**: pick a look (small bird picture + name, like the worker looks),
  then **Mua <tên> · $9,000**. The two looks are **Chim lửa** and **Chim Băng**, with the same price and catch speed;
  The garden holds at most **3 birds** (the title shows `Chim n/3`); the button is
  disabled when the garden is full or the host has less than the price. The server refuses a fourth bird.
- The bird flies its trips on its own schedule. A bird that is due checks the garden and takes the first plot
  that has both a crop and a pest. A bird with no such plot waits its catch interval and checks again. Each trip: 2s to the plot, 0.8s
  hovering above it, then 2.5s back to the nest. On arrival the bird catches one pest into the shared warehouse, but
  only if that plot still has both a crop and a pest; a bird never switches targets mid-flight.
- Bird sprites: Chim Băng is ice-blue; Chim lửa uses the fire-bird sprite. The bird is drawn as a sprite on
  every player's screen, from the nest in the top-right corner of the garden.
- The catch interval is 5s for both looks. A bird checks again once it is home and at least one interval has
  passed since it took off, so a trip never ends sooner than its interval.
- The **🌱 Vườn** tab lists every bird with what it is doing: resting in the nest, flying to plot N, catching a pest on
  plot N, or heading home. Everybody sees the same list.
- Leaving the garden does not stop the workers or birds. The host's shop saves each bird and its in-progress trip,
  along with the plots, crop phases and warehouse. Absolute deadlines let the server catch up when the shop
  reopens without awarding a catch a second time. Older saves load into the two looks: in a bird list, old levels
  II and IV become Chim Băng and I and III become Chim lửa; a save with one bird (`birdLevel`) becomes Chim Băng only
  from old level IV and Chim lửa otherwise. The bird keeps its trip; the old second target is dropped. Older garden saves move to the
  4-land layout: old plot i becomes plot i × 6 (the first plot of land i), and the other five plots of that land are
  owned with it. An old save from the six-plot garden may still own plots 4 and 5: they are removed when the shop
  opens and refunded to the host's wallet ($180 / $250). A save that holds more workers
  or birds than the limits is trimmed the same way ($1,500 per worker, $9,000 per bird). Crops on a removed plot are
  lost.
  Gardens saved before the 28-crop catalog (no `cropsV2` flag in the save) are migrated when the shop opens:
  pots are removed, every plant growing and the whole warehouse (seeds, vegetables, pests) are cleared, and nothing
  is refunded; bought lands, tilled plots, workers and birds are kept. A migrated save is not changed again.
- The garden is not a shift and has no furniture, so build / decorate modes are off there. Numbers live in
  `shared/src/farm.ts`; rendering is in `client/src/scenes/FarmView.ts` (plant sprites picked by
  `client/src/scenes/farmArt.ts`, worker sprites by `client/src/scenes/farmWorkerArt.ts`) and the panel in
  `client/src/ui/FarmPanel.ts`.
- The crop sprites in `client/public/assets/farm/crops/<id>-<young|mature|ripe|item>.png` are cut from the source
  sheet `client/assets-src/sheets/farm-crops.jpg` by `client/assets-src/tools/cut_farm_crops.py`. The six pest
  insects are `client/public/assets/farm/pest-*.png`.
- The scenery pictures in `client/public/assets/farm/scene/` are built from `client/assets-src/farm-country/` by
  `client/assets-src/tools/build_farm_country.py`. They come from third-party packs: see [CREDITS.md](CREDITS.md).

### Livestock farm

- The **🐄 Trại chăn nuôi** gate stands in the street between the fishing gate and the restaurant. The farm belongs to
  the host, who alone buys, hires and sells; the others can walk in, look at everything and pet the animals.
- Like in the garden, hired workers do all the work: there is no button to feed or collect. The sidebar panel leads through
  four steps: **Chuồng → Nhân viên → Con giống → Máy xay và nông sản**. A step that lacks something says what, and a tap
  on it goes to the place that solves it. Young animals can't be bought before their barn and a worker.
- Barns: gà vịt $1,000 (10 animals), dê cừu $2,500 (6), heo $3,000 (4), bò $4,000 (4). Workers cost $1,500 once, at most 3,
  and each looks after 8 animals. The feed mill (**Máy xay cám**) costs $1,500.
- The mill has its fixed place in the farm: buy it by tapping its faint picture there, the box that says it is missing, or
  its entry in **Cửa hàng** or **Kho**. It is there at once and the workers run it. Its sign in the farm says when it is
  grinding; **Kho** says what it grinds and for how long, or why it rests and what to do about it.
- Feed is never bought. The mill turns 10 crops from the garden's warehouse into 60 portions in 20 s, one crop per
  species: corn (gà), wheat (vịt), carrot (dê), lettuce (cừu), potato (heo), sugarcane (bò). In **Kho** the host sets
  how much of each crop the mill must leave, and a row whose feed and crop are both out says what to plant. The garden's **Bán hết** still sells those too, and asks twice.
- Animals grow by meals, not by time: con non (level 1–3), choai (4–6), trưởng thành (7–14) and già (15). Bigger ones eat
  more. A hungry animal just waits: nothing dies, and no level is lost.
- Grown animals give eggs, duck eggs, goat milk, wool, truffles or milk, worth 2% more per level (not truffles); old ones give 4 where
  a grown one gives 5. Collecting gives the host EXP; **Bán hết** in **Kho** sells everything collected.
- **Con vật** has a card for every animal with its price. Old animals can be kept or sold for meat; the game never sells
  one by itself. Pigs sell by weight, $20 per kg and $8 for each kg above 120, best between 100 and 120 kg. An animal that has not
  grown up gives back half its price. A sold animal walks to the truck and is driven off.
- Tap a near animal (or press Space next to it) to pet it: its products are worth 5% more for an hour, which does not add up.
- The workers go on while the host is elsewhere, has left the room or closed the game. The garden and the farm catch
  up together, so animals only eat what was already harvested. What was done meanwhile is told once, in **Lúc bạn vắng, nhân viên đã**.
- Prices above are at the default `PRICE_SCALE`; what the farm sells is never scaled. All numbers are at the top of
  `shared/src/livestock.ts`. Art credits: [CREDITS.md](CREDITS.md).

### Mini games

- The **🎮 Mini game** gate stands in the street, south of the restaurant. Step onto its doormat for the list of games; they
  can't be started while a shift runs. The "Sẵn sàng mở quán?" board is hidden while you stand there,
  and the side panel says to step off the mat to start a shift.
- **🧗 Leo núi buộc dây** is for exactly 2 players. One presses the button in the list (and picks whom to ask, when several others are in the room); that one gets the invite wherever
  they are and accepts or declines it (unanswered, it goes away after 60 s).
- Pick one of 6 levels in the list; all are open, and each shows whether it has been done and the best time of the host's shop.
  Each one brings something new: **Đồi cỏ khởi hành** (head and rope), **Đồi hoa lò xo** (springs),
  **Cổng đá rừng thu** (one stands on a button to open a door or a bridge for the other), **Bến bè biển hè** (rafts),
  **Xưởng cưa hẻm đỏ** (moving saws), **Đỉnh núi tuyết** (lifts, and all of it again).
- It is a side-view climb to the golden cup on the right. A cliff is too high for one: stand on your friend's head to get up,
  tie the rope (you have to be close to each other), walk away from the edge to pull them up, and they press towards the cliff to climb over it.
- Spikes and saws send both back to the last checkpoint, with the rope as it was; so does **↩ Về điểm lưu** (press it twice). A checkpoint counts once both have touched it, and
  the climb is finished when both stand at the cup. Then you see your time and choose
  **Màn tiếp theo**, **Chơi lại** or **Thoát**.
- **🚪 Thoát** ends the game for both and puts them back in front of the gate. Your own character answers at once even on a slow
  connection; you see your friend a moment late. If a player loses the connection the game waits for
  them. Starting a shift ends it. It costs and earns nothing; the best time of each level is saved with the host's shop.
- Art: GrafxKid, Pixel Frog and Kenney (CC0); rope icon by Delapouite, game-icons.net
  ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)). Details: [CREDITS.md](CREDITS.md).

### Your houses

- The host can buy up to 4 houses for the yard: **🔨 Xây** in the yard → **🏠 Nhà**. The houses you own come first, each with
  **Dời**, **Đổi** and **Bán**, then the ones for sale. The catalog (names, prices, sizes) is
  `HOUSES` in `shared/src/houses.ts`.
- Pick a free spot on the build grid: a house can't cover the shop's lot, another house, other built pieces or somebody standing
  there, and every door must stay reachable. Pieces built later can't block the way to a door either.
- Only the host buys, moves, swaps or sells houses, from their own wallet, also during a shift. Moving is free. Selling
  refunds 50% of the price. Swapping pays the new price minus that refund (or gives the difference back); with too
  little money nothing changes. Furniture that does not fit into a smaller house is sold with the swap (the bar says how
  many pieces and for how much).
- Every house has its own room and its own furniture. The rooms are larger than the screen, the more expensive the house
  the larger, and the camera follows you around.
- Step on the doormat to walk in; the others can come in too. Inside, **🔨 Xây** opens the same furniture catalog as in the tea
  shop, with the same rules for everybody (locked while a shift runs; chairs and beds stay usable).
- To furnish the far end of a room, walk there (phones: **🚶 Đi lại**, then **🪑 Xếp đồ tiếp**) or hold the piece you are
  dragging at the edge of the screen: the room scrolls along.
- **Partition walls**: inside a house the catalog starts with **🧱 Tường ngăn**: cream, wooden or blue papered walls, a door and
  (host only) the eraser, at the prices of the yard's walls. Pick one, then drag over the floor: walls draw a line or the outline
  of a room. Pick it again or press **Esc** to put it down. A door goes on one cell of a wall that runs across; in a wall that
  runs down the screen, leave a cell empty instead. The walls are low: you can look over them. They block the
  way, doors open by themselves, and a wall in front of somebody lying on the floor turns see-through. Building over a wall or erasing it gives back 50%.
- Walls can't stand on furniture, on people or right at the way out, can't form a solid block, and never shut anybody in.
  They are saved with the house; those that don't fit into a smaller house are sold with the swap.
- Right after an update, while somebody in the room still has the old version open, only your first house opens, in a small
  room; a note above the other doors (when you stand near one) says so. Partition walls are hidden and can't be built, which
  the **🧱 Tường ngăn** group says too. Once they reload the game everything is back.
- Furniture inside is never lost with a sold house: it is back when you buy another one in its place. Anybody inside when the house is
  sold is put in the yard.

### Noel event

While the Noel event runs, the lobby and every area are dressed for Christmas (snow on the ground, trees, lights,
wreaths, Santa hats on customers, staff and garden workers) and snow falls outdoors. It is only for the eyes: nothing blocks walking or building,
decorations step aside for furniture placed over them, and the season and day/night clock carry on.

Each player also gets a gift: a box opens at the top of the game with a message and the money, which is already in their own
wallet ($2,000 by default, not multiplied by `PRICE_SCALE`). While the "Sẵn sàng mở quán?" board is open the box waits, or
sits below the board if there is room; in a mini game it waits until you are out. It is paid once per username and gift round, whatever the
player does with the page; the box comes back on the next visit until it is closed with **Cảm ơn!**.

The event is off by default and never ends by itself; an admin switches it (see [Events via the portal](#events-via-the-portal)).

### Tet event

While the Tet event runs, the lobby and every area are dressed for the Lunar New Year: apricot and peach blossom trees,
kumquats, lantern strings, firecrackers, a drum and a lion head, couplets and "Chúc Mừng Năm Mới" over the doors, a Tet
flower market across from the restaurant. The players' houses (front and room), the gates and the mini game gate are
dressed too, the screen gets a red and gold frame, customers wear áo dài and khăn vấn, and garden workers wear a leaf
hat. Outdoors apricot and peach blossoms fall and fireworks go off. Like at Noel, nothing blocks walking or building, and everything is gone when the event
is switched off. Tet has no one-off money gift like Noel's; the red
envelopes that drop in the yard pay whoever picks them up.

Tet is on by default. Only one event runs at a time: choosing another in the portal switches it off.
Players in the game see a change within a few seconds, without reloading. Art credits: [CREDITS.md](CREDITS.md).

## Mobile

Phones always play in landscape (`client/src/forceLandscape.ts`):
- Android (and other browsers with the Screen Orientation API): the first tap goes fullscreen and locks landscape.
  ⛶ Full does the same again after leaving fullscreen.
- iPhone Safari can't lock the screen: a phone held upright gets the whole page turned 90° with CSS
  (`body.force-landscape`), so turning the phone sideways shows the game the right way up. Phaser input and the
  furniture drag use `toLayout` / `layoutRect` to read touches through the turn.

Computers are never turned. In an upright browser window there (taller than wide, `body.stacked` in
`client/src/stacked.css`) the game takes the whole width on top, and the buttons, orders and build panels are below it
and scroll. Up to 820px wide, the avatar chip and the weather stand above the canvas, and ☰, 💃 and ☀️ open below their buttons.

The game area scales to fit the screen; the side panel shows the orders, and cooking guides (**?**) open as pop-ups.
Small screens (height up to 560px or width up to 820px) get a compact layout:
- The top of the side panel stays in view with four buttons: **☰ Menu** (invite, clothes, leaderboard, friends, graphics, full screen, leave, room name; at the pond, in a mini game and in narrow windows the chat too),
  **🔨 Xây**, **💃 Cảm xúc** (a pop-up grid with Múa, Ăn vạ, Ngủ, Cõng, Bế, Ôm, Hôn; the last four only show when the
  other player is close enough) and **☀️ Mở ca** (opens and closes the shift card). While one of those actions runs, a
  red stop button sits above the action button.
- On the canvas: money, the avatar chip (tap for the profile), the chat button, the weather and the shift clock in one row at the top,
  the joystick on the left half and the action button at the bottom right.
- The chat takes most of the screen and shrinks to what the on-screen keyboard leaves free. The keyboard opens when you tap the input.
- Texts and the action button on the canvas are sized for the screen (at least 11px, 14px on the button), so long
  names are shortened: the action button may show only **Lấy**, a machine **T.châu**.
- Restaurant orders show pictures only (ingredient ➜ cooker); **?** spells the recipe out.
**🎨 Đồ hoạ** (in ☰, a button in the side panel on big screens, and next to the name in the lobby) has four levels:
Siêu nhẹ, Nhẹ, Bình thường and Đẹp. Every device starts at Bình thường; the choice applies at once, also during a shift,
and is remembered on the device. Lighter levels only drop effects (rain, snow, lamp glows, moving plants), never
anything needed to play. When the game stays slow, one small line suggests the menu; it never changes the level itself.
In build mode one finger either builds or steers: the **🚶 Đi lại / 🔨 Xây tiếp** button (top right of the game)
switches between dragging to build and the joystick. Picking a material switches back to building.
Inside your houses, whose rooms are larger than the screen, decorating has the same button (**🚶 Đi lại / 🪑 Xếp đồ tiếp**).
At the pond, the action button casts / pulls the hook back (it does not reel). To reel a biting fish, press and
hold the control bar with the green safe zone or the **🤜 GIỮ để kéo** button, and keep the pointer inside the zone.
In the garden the sidebar panel is the only input: tap the **🌱 Vườn / 🛒 Cửa hàng / 🏚️ Nhà kho** tabs and the
buttons in them; the action button does nothing there.
In the livestock farm the action button pets the animal next to you. Once there is a barn, a worker and an animal, the
panel shows its four steps as one line (what is missing, else the workers' latest news); **Lọc** next to it picks a kind of animal.
In a mini game the joystick runs, the action button jumps (hold it to jump higher) and a second round button left of it ties
or unties the rope; it is dim while the two of you are too far apart. **🚪 Thoát** is in the side panel.

To test on a phone, open the Vite **Network** URL (e.g. `http://192.168.x.x:5173`) on the same Wi-Fi.

## Install as an app

The game installs as **Quán Trà Sữa** on phones and computers (a PWA: no app store). Scan the QR code, or open
https://tea-party-game.eridev.asia/cai-dat/, and the page shows the one way that device has:

- Android, and Chrome or Edge on a computer: one big **Cài đặt** button, then the browser's own question. When the browser
  doesn't offer that within 5 seconds, or the player refuses it, the steps through its menu are shown instead.
- iPhone and iPad: three steps (Share → **Thêm vào MH chính** → **Thêm**) with an arrow to Safari's button. Apple allows no
  install button.
- Inside Zalo, Messenger, Facebook...: how to open the page in Safari or Chrome, and a button that copies the link
  (on Android also **Mở bằng Chrome**).
- Opened from the installed app, or where the browser knows it is installed: a phone goes straight to the game; a computer
  shows a **Vào chơi** button and keeps the QR code.

On a computer the page also shows the QR code for phones. The game itself never shows the browser's install offer: installing
is done on this page or from the browser's menu. On Android the installed app starts fullscreen and sideways; on an
iPhone held upright the game is turned like in Safari. An iPhone keeps the app's data apart from Safari's: the first time
the player types their name again. Without installing, the game works as before.

The QR code points at the production address, whatever server shows the page. After changing the address or the icon run
`node client/assets-src/pwa/build.mjs poster.png`: it makes the icons, the QR code and a poster to print, and reads the codes back.

## Play online with a friend (free)

`npm run serve` builds the client and starts the game server on port 2567, serving the game and the
WebSocket from the same origin. Then either:

- **Cloudflare Quick Tunnel** (no account, your computer must stay on):
  `brew install cloudflared` then `cloudflared tunnel --url http://localhost:2567` → share the printed
  `https://….trycloudflare.com` URL. The URL changes every time you restart the tunnel.
- **Render free web service** (permanent URL, no computer needed): push the repo to GitHub, then in Render
  choose *New → Blueprint* and select the repo (uses `render.yaml`). Free instances sleep after 15 minutes
  without traffic; the first visit afterwards takes about a minute.
- **Vercel for the client** (static site, `vercel.json`): import the repo in Vercel and set the project env var
  `VITE_SERVER_URL` to the Render server URL (e.g. `https://boba-shop.onrender.com`); changing it needs a redeploy.

## Dev options

- `SHIFT_SECONDS=20 npm run dev` — shorter shifts for testing (server only).
- `FISH_SECONDS=20 npm run dev` — shorter fishing sessions for testing (server only; default 600).
- `WEATHER_SLOT_SECONDS=60 npm run dev` — shorter weather slots (default 600 = 10 minutes; server only; the season/day cycle is 8 slots).
- `FISH_TEST=1 npm run dev` — test fishing mode: every fish is a Cá rô that always bites; the VIPs never appear on their own (summon one with `debug_spawn_mermaid`) (server only).
- `DEBUG_WARP=1 npm run dev` — enables the test-only `debug_warp`, `debug_reel_mode`, `debug_spawn_mermaid`, `debug_order`, `debug_noel`, `debug_tet` and `debug_gift_box` messages (teleport, real reel judging, summon the mermaid under the hook, or the merman with payload `{ species: "chang_tien_ca" }`, or add an ordinary fish with its species id; `debug_reel_mode` with `miss: true` makes every ordinary fish dodge your hook, or add a take-away order `{ drinks: [...] }` during a shift, or set the weather slot with `debug_weather { slot }`; server only; used by e2e).
- `EVENTS_DEFAULT=off npm run dev` — seasonal events start switched off while no event config is saved (server only; unset = Tet on, Noel off). A saved config always wins.
- `EVENTS_RECORD=<name>` — keep the event config in a record of its own instead of `config` (server only; the e2e server uses `e2e`).
- `PRICE_SCALE=<n>` (server) / `VITE_PRICE_SCALE=<n>` (client) — multiplier for everything the player buys (furniture, build tiles, rods, garden land, workers, birds, barns, feed mill, young animals); default 10, so `$40` shows as `$400`. Earnings (drinks, tips, fish, crop sales) are not scaled. Playwright sets both to 1.
- `http://localhost:5173/?test=1&pin=1` — ask for a first PIN in test mode. With `?test=1` alone a name without a PIN is not asked to set one; a name that has one always needs it (the server has no exception).
- `VITE_SERVER_URL=http://host:2567` — point the client at another game server.
- `npm run test:unit` — pure unit tests in `unit-tests/` (no browser, no server).
- `npx playwright test` — e2e tests run on their own ports (server 2568, client 5174) and never reuse your dev server on 2567/5173.
- Loading a room shows a "Đang tải tiệm trà…" progress screen until the shop is drawn. Only the furniture already in the room is loaded up front; the rest of the catalog's artwork loads in the background afterwards (furniture you buy or pick loads on demand), and images are cached by the browser for an hour.
- Each build writes a `version.json` (a fresh `BUILD_ID`, or your `BUILD_ID` env). Open pages fetch it at load,
  every 60s and when the tab is focused again; after a deploy they show an unavoidable **Có phiên bản mới** popup
  whose only button reloads the page (`client/src/updateChecker.ts`). Dev mode reports `"dev"`, so no popup locally.

## Decorating & saving

- One button, **🔨 Xây** (it reads **Xong** while on), covers building and decorating; what it does depends on where
  you stand. In the yard and in the garden it opens the Build panel (below). Inside the tea shop, the restaurant or your house it opens the furniture
  catalog and works between shifts only (not during a shift); it is off at the pond, in the livestock farm and in mini games. In the garden you can build floors, walls, fences and
  props on the open lawn, but not on the four lands, the worker house, the bird nest or the doormat and entry point (red cells in the grid). A wall, fence or
  prop that would close the last way from the entry point to the garden's exit is refused with a message (when drawing a
  line, only the closing cells are left out); erasing and selling always work. Everyone may add new pieces (paid from their own wallet) and move, turn and sell
  placed furniture (the 50% refund goes to the host).
- Drag furniture from the side panel into the shop to buy it (everybody, paid from the buyer's wallet).
  Drag placed furniture to move it, or drop it on **🗑** (or select it and press **Delete**) to sell it back for 50%.
  **Esc** or letting go over the side panel cancels a drag; **Esc** also deselects. Red outline = can't place there (machines, counters, other furniture); dropping
  there changes nothing and shows why. If somebody else sells the piece you are dragging, or a shift starts, the drag
  is cancelled. Rugs lie on the floor, so furniture can
  go on top of them.
- The **⟳** badge on a catalog card means the piece has artwork for all four sides and can be turned: press **R**
  (or the **⟳ Xoay** button) to rotate the piece you're placing or have selected. Pieces with a single image (rugs,
  most beds/chairs/cabinets, outdoor props, custom furniture from the portal) can't be turned and carry no badge.
- **🐱 Thú cưng** (tab in the catalog, prices at the default price scale): **Chó Corgi** ($4,000), **Thỏ trắng** ($3,000),
  **Gấu trúc đỏ** ($6,000), **Capybara** ($5,000), **Chim cánh cụt** ($4,500), **Tuần lộc** ($5,000) and **Vịt con** ($2,500).
  Each one comes with its own little home, included in the price; the two are one piece to move or sell, and pets
  bought earlier have a home now too. They live in the tea shop, the restaurant, the yard or the garden: while anybody
  is in the same room or garden (in the yard: about as far as the screen shows), a pet strolls around its home (within
  80 px) with short rests; left alone for 20 seconds or a little more it goes to sleep in front of it, and wakes up when
  somebody is back. Everybody sees it do nearly the same things. While decorating
  or building it sits at its home so the piece can be selected and dragged. Indoors the home takes up floor like other
  furniture; players walk past pets and homes freely. Art: drawn for this game (`client/assets-src/pets/`).
- **Patting:** click or tap any pet, asleep or awake, and hearts rise over it on both screens. It is only for fun: no
  money, no EXP. It doesn't work while decorating or building, and the action button always comes first.
- The cat Pochi (**Chuồng mèo Pochi**, **Mèo Pochi**) and **Chuồng thú cưng** are no longer sold; the ones already placed
  keep working and can be moved, sold and (the cats) patted. In its cage house Pochi roams within 80 px of the cage and
  sleeps in front of it by the same rules as the pets above; each screen runs this on its own, so two screens can differ slightly. Art: Cat Pack - Pochi by ToffeeCraft (cut by
  `client/assets-src/tools/cut_pet.py`; check the pack's licence before redistributing the art).
- Christmas furniture (group **🎄 Noel**: two trees, fireplace, snowman, gift pile, reindeer chair, wreath, stockings,
  light string, rug) is only sold while the Noel event runs; the group appears and disappears live. Pieces you
  own stay when the event ends and can still be moved and sold.
- Tet furniture (14 pieces: blossom trees, kumquat, bonsai, lantern post, offering table, drum, lion head, wall hangings...) is
  sold the same way while the Tet event's **Bán nội thất Tết** switch is on.
- **🔨 Xây** in the yard or the garden (build mode) uses the same gestures as decorating for the one-cell pieces (trees,
  outdoor props, furniture): with no material picked, click a placed piece to select it, drag it to move it
  (green cell = fits, red = can't; let go over the panel and it stays where it was), drop it on **🗑** or press **Delete** to sell it back for 50%, **R** /
  **⟳ Xoay** to turn it (only pieces with all four side artworks can turn), and **Esc** or a click on an empty cell
  to deselect. With a material picked, **Esc** gives up the drag, or else puts the material down. Everybody can select / move /
  turn / sell; guests can still only build new pieces on empty cells (no replacing, no eraser). The panel starts
  with no material picked. Furniture cards (every one-cell piece, including pets) are dragged straight from
  the panel onto an empty yard cell (**R** turns the ghost, **Esc** or dropping off the grid cancels; a cell that already holds something is refused with a
  message, for the host too); floors / walls /
  fences / doors keep the pick-a-tool-then-drag-to-draw tools (press the selected tool again to unpick it). Walking
  from the yard into the shop (or back) while **Xây** is on switches the panel and the tools to that area.
  Placed pieces keep their rotation when the shop is saved and for the others in the room.
- One shop per username (`server/src/shop/SharedShop.ts`, save id = hash of the name), one instance per server so
  every room using it (as host's furniture or as a player's wallet) sees the same state. Money + furniture + the
  garden + the livestock farm + the fish log + progression (EXP & stats) are saved ~1 s after the last change, and at most 15 s after the
  first unsaved one when changes keep coming. A failed write is retried (after 1 s, doubling up to 30 s) until it
  succeeds. A closing room waits up to 5 s and a stopping server up to 15 s for unsaved shops. Shops are restored when the server starts its first room. (Kept in memory: assumes one server process.)
- Where saves go:
  - **Upstash Redis** when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set. Use this in the
    cloud: Render free wipes its disk on every restart, sleep and deploy.
  - Otherwise JSON files in `server/data/shops/` (`DATA_DIR` env to change the folder) — fine locally.
  - The server logs which one it uses at startup (`Saving shops to …`).
- Database (`server/src/persistence/ShopStore.ts`): a **users** collection (name, createdAt, lastSeenAt, `shopId`)
  and a **shops** collection (money + furniture + house + garden + livestock farm + progression). A user record is created the first time a
  name joins, and links to that user's shop by `shopId`. Redis keys: `boba:user:<id>`, `boba:shop:<shopId>`; files: `data/users/`,
  `data/shops/`. Private messages have a record per pair of friends (`boba:chat:<id>`, `data/chats/`), saved up to 15 s after a message. The event config is one more record (`boba:events:config`, `data/events/config.json`).
  PINs are in records of their own, never in a shop save or its backup: `boba:pin:<id>` (hashed), `boba:pintries:<id>` (wrong tries) and the
  secret they are hashed with, `boba:secret:pin` (files: `data/pins/`, `data/pinTries/`, `data/secrets/pin.json`).
  **Never delete `boba:secret:pin`, and keep a private backup of it**: without it no PIN and no remembered device is valid any more, and an admin has to
  reset every player who has a PIN. The garden's absolute deadlines are replayed on restore (`SharedShop.tickFarm` → `advanceFarmAndLivestock`), so
  crops, workers and birds catch up while the shop was closed without processing the same span twice
  (`farm.processedAt`). The garden catches up to now before it accepts any action, so new seeds always need their full
  grow time; while it is still behind, actions are refused with "Vườn đang cập nhật, thử lại sau giây lát".
- Admin API for backups / restores, enabled when `ADMIN_TOKEN` is set (header `Authorization: Bearer <token>`):
  - `GET /admin/users/<name>`: user record + shop (money + furniture + house + progression).
    `shop.social` holds their friends and friend requests: restoring it links both sides again, with players that still
    exist and only while this player has no friends or requests. Backups without it leave friends alone.
    Private messages are not in it: they are gone for good when the player or the friendship is deleted.
  - `PUT /admin/users/<name>/shop` with a shop save as JSON body (`{"money": 100, "decorations": [...]}`): replaces
    those parts of that user's shop, live (open rooms update right away). Fields missing from the body keep their
    current value, so a body with only `money` leaves the furniture, EXP, rod, garden and livestock farm alone. The answer has
    `saved`: `false` means the change is applied but the storage write failed and is being retried. Example:
    `curl -X PUT -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" --data @backup.json https://<host>/admin/users/Ng%E1%BB%8Dc/shop`
  - `PATCH /admin/users/<name>/money` with `{"set": 300000}` or `{"delta": -50}`: writes the shop to storage right away, reads
    it back and compares the money, then answers `{ok, money, applied, shopId, storage}` (`storage` = backend name, e.g.
    "Upstash Redis"). A failed write or read-back mismatch answers HTTP 500 with a message, never `ok: true`.
  - `PATCH /admin/users/<name>/level` with `{"set": 5}` (integer, 1 to 999): sets the EXP total to the minimum of that level, so
    the EXP inside the level restarts at 0 (also when setting the current level); money and the other stats stay. Written,
    read back and compared like the money, then answers `{ok, level, xp, shopId, storage}`. Players in a room see it right away.
  - `GET /admin/users/<name>/pin`: `{name, hasPin, createdAt, lockedMs}` (`lockedMs` > 0: locked after wrong tries), never the PIN.
    `DELETE /admin/users/<name>/pin` removes the PIN and the lock and ends every remembered device. Both also work for a name without a user
    record, e.g. a PIN set by somebody who never created a character: the portal doesn't list those. Deleting a player deletes their PIN too.
- If the save can't be read (storage down), rooms can't be opened ("Không tải được quán") until it can, so an
  empty shop never overwrites the real save.
- Catalog and placement rules: `shared/src/decor.ts`.

### Custom furniture via the portal

The admin portal (`http://localhost:2567/portal`, requires `ADMIN_TOKEN`) has **🪑 Nội thất tuỳ chỉnh**: upload one
PNG/JPG showing several items on a plain background, press **Phân tích** to cut them out in the browser, then define
each piece (name, price, category, floor/wall type, footprint, art height, role)
and press **Lưu**. Saved pieces apply to both decorate and build mode for every player; players already in the game
must reload the page to see them. Definitions and cut-out PNGs are stored with the same backend as the shops
(Upstash Redis or `server/data/`, see below) and served at `/custom-decor/<kind>.png`. The portal also lists the added
pieces and can delete them, unless a shop still owns one.

In production the portal runs on the game server at `https://tea-party-api.eridev.asia/portal`; `/portal` on the
game domain redirects there (`redirects` in `vercel.json`).

### Money in the portal

Amounts are written like in the game (`$12.5K`, hover for every digit; tap the wallet in a user's detail). The fields for
setting or adding money and for the event gift put commas in while you type (`1,250,000`); pasted amounts such as
`1.250.000` work too, and anything that is not a whole number is refused. **Cộng/trừ** takes a negative amount (`-12,500`).

### Events via the portal

**🎄 Event** in the admin portal (works on a phone) shows for each event (Tết, Noel) whether it is running, and for Noel how many players
took the current gift.

- **Sự kiện đang bật**: choose **Tết**, **Noel** or **Tắt sự kiện**. One event at a time, Tết by default; the choice applies at once.
  Each event keeps its own settings and gift round, so choosing it again pays nobody the same gift twice.
- The switches of each event apply at once too: **Trang trí**, **Tuyết rơi**, **Menu Noel**, **Hộp quà ngoài sân** and the gift.
  Noel furniture is on sale while the event as a whole runs. Tet has its own switches: decorations, fireworks and falling
  blossoms, menu, furniture and envelopes in the yard.
- Gift (Noel only): amount (up to $100,000) and message. **Phát lại quà** starts a new round, so everyone can take the gift once more.
- Optional start and end dates; with no end the event runs until it is switched off or another one is chosen.
- API: `GET /events` (public) gives the config and the server time. With the admin token: `GET /admin/events`,
  `PUT /admin/events` with `{"on": "tet"}` (or `"noel"`, or `null` for none),
  `PUT /admin/events/<noel or tet>` with any part of the config (`{"enabled": false}`, `{"gift": {"amount": 500}}`, `{"endAt": null}`; `{"enabled": true}` switches the other event off)
  and `POST /admin/events/noel/replay-gift` with `{"round": <current round>}`. Tet has no money gift: its `gift` is ignored.
- Rolling the server back to a version without gifts loses the "already taken" marks of every shop it saves meanwhile:
  those players get the current gift again after the next deploy.

### Setting up Upstash (free)

1. Create a free account at upstash.com → **Create Database** (Redis, pick a region near the Render server,
   e.g. US West for Oregon).
2. In the database page, open the **REST API** section and copy `UPSTASH_REDIS_REST_URL` and
   `UPSTASH_REDIS_REST_TOKEN`.
3. Render dashboard → your service → **Environment** → add both variables → save (the service redeploys).
4. Check the Render logs for `Saving shops to Upstash Redis`.

## Controls

- WASD / arrow keys: move
- Space: interact with the nearest station (highlighted). The hint at the bottom right shows what Space will do.
- At the pond: Space casts the hook / pulls it back (the hook then rises, and can still hook a fish on the way up).
  To reel a biting fish, hold Space or press-and-hold the control bar with the green safe zone (mouse or touch) —
  the pointer runs right while held and drifts left when released; the **🤜 GIỮ để kéo** button does the same.
  When the mermaid or merman is on the line, press Space (or **🎵 NHỊP!**) on each beat instead.
  The action button only casts / retracts. You can also start a session from the yard with the **🎣 Câu cá** card
  in the shift picker.
- In the garden: watch the plots and staff in the **🌱 Vườn** tab; buy lands and seeds, hire and buy birds in the
  **🛒 Cửa hàng** tab, and sell the harvest and pests with the single **Bán hết** button in **🏚️ Nhà kho**. The action key does nothing there.
- In the livestock farm: Space (or a tap on a near animal) pets it. A tap on a far animal opens its card; a tap on a worker or a
  barn opens the panel, a tap on the mill opens it where the mill is bought, or on what the mill is doing. Everything else is in the panel: **Con vật**, **Cửa hàng**, **Kho**.
- In **Leo núi buộc dây**: A / D or ← / → run, Space, W or ↑ jumps (hold it to jump higher), E ties or unties the rope.
- **🔨 Xây** (yard, garden, tea shop, restaurant, house): **R** (or **⟳ Xoay**) turns the piece being placed or selected (only pieces with all four
  side artworks can turn), **Delete** sells the selected piece, **Esc** (or a click on an empty cell) deselects. In the yard and in a house
  **Esc** also gives up what is being drawn, or else puts down the picked material, wall, door or eraser.
- Actions below: on phones the buttons are in the **💃 Cảm xúc** grid of the side panel instead of the bottom-left bar, and a red button above the action button stops the running one. An action that is running always keeps its stop button, also at the pond during a fishing session; actions you can't start while holding, hugging or kissing the other player are hidden. You can't cast while holding someone, being held or sleeping, and starting a shift ends every action.
- Buttons **💃 Múa**, **😭 Ăn vạ**, **😴 Ngủ**, **🫂 Cõng**, **🤲 Bế**, **🤗 Ôm**, **😘 Hôn** (bottom-left of the game box) start and stop an action. They are hidden while lying or sitting and while fishing at the pond; the last four also need the other player close by.
- Chat: **Enter** opens it and sends, **Esc** closes it. While you type, no key reaches the game; click the game to walk on with the window open.
- Map: press the little map in the side panel; **Esc**, **✕ Đóng** or a click beside the map closes it.
- Wardrobe: **👗 Thời trang** in the side panel; drag the figure sideways to turn it, also in both profile popups.
- Touch devices: touch anywhere on the left half for a floating joystick (8 directions); the round button on the right is the action button and shows what it will do. Add `?touch=1` to the URL to force touch controls on desktop.
