# Partition walls and doors: sources

Licence of every PNG in this folder and of `client/public/assets/houses/partitions.png` built from them:
[CC-BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). They are **modified** versions of the packs below, so
further changes must be shared under the same licence.

| Part | Pack | Licence |
|---|---|---|
| Walls (top and front) | "[LPC] Walls", https://opengameart.org/content/lpc-walls (`CREDITS-walls.txt`) | CC-BY-SA 3.0 |
| Door leaves | "[LPC] Windows & Doors", https://opengameart.org/content/lpc-windows-doors (`CREDITS-windows-doors.txt`) | CC-BY-SA 3.0 (chosen from CC-BY-SA 3.0 / GPL 3.0) |
| Door frames ("Doorframe A") | "[LPC Revised] Base Structure Kit", https://opengameart.org/content/lpc-revised-base-structure-kit (`CREDITS-structure-doors.txt`) | CC-BY-SA 3.0 |

What was changed: tiles cut out, quarters put together into the 16 ways a wall joins its neighbours, the dark backing
around the tops made transparent, the front put under the top, real edge columns added on open sides, door leaves and
frames combined. The game's picture is lower again (2027-01-01): a wall keeps an 8 px strip of its top and 28 rows of its
front, the cream panels are set to the stretch between corners and door posts, a door is two low posts (the ends of the
lintel as capitals on a shortened shaft) with the lower part of its leaf. Nothing was drawn.

`wall_<look>_<mask>.png` 32x64 (mask N=1 E=2 S=4 W=8, like `connectMask`), `door_h_<look>_{closed,open}.png` 48x64;
full height. `../../tools/build_house_walls.py` makes the low ones from `wall_<look>_10.png` (across), `wall_<look>_5.png`
(down) and the doors, and packs them; the game draws them at 1.25x with the bottom centre on the bottom centre of a 40 px
cell.
