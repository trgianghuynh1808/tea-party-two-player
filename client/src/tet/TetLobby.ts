import "./tet.css";
import { tetPicture } from "@boba/shared";
import { onGraphicsChange } from "../graphics";
import { onEventChange, startEventStore } from "../noel/eventStore";
import { ATLAS_SIZE, atlasUrl, FIREWORKS, FIREWORK_FRAMES, FIREWORK_PX, PETALS, PETAL_PX, PETAL_TURNS, artBox, type TetArt } from "./tetArt";
import { tetEffects } from "./tetEffects";
import { loadPicture } from "./tetPictures";
import { isTetFireworksOn, isTetThemeOn } from "./tetRules";

/** What stands beside the lobby card: picture, px from the middle of the page, scale, px above the bottom. */
const PIECES: [art: TetArt, distance: number, scale: number, bottom: number][] = [
  ["hoa_mai", -400, 2, 26],
  ["hoa_dao", 400, 2, 26],
  ["trong_hoi", -560, 1.5, 14],
  ["dau_lan", -300, 1, 14],
  ["de_bong", 300, 1, 14],
  ["cay_quat", 550, 1, 14],
];
/** px from the middle of the page, share of its height, ms it starts late. */
const SKY: [distance: number, top: number, delay: number][] = [
  [-330, 16, 0],
  [360, 12, 900],
  [-540, 34, 1700],
  [540, 38, 2500],
];
const FIREWORK_MS = 3400;
const LOBBY_PETALS = 16;

/** What the frames of tet.css draw (the lobby card, the game screen): custom property name, picture. */
const FRAME_ART: [name: string, art: TetArt][] = [
  ["string", "day_nho"],
  ["phao", "phao_treo"],
];

/** Hand the frames their pictures, cut out of the atlas; nothing is fetched while the event is off. */
function frame(): void {
  for (const [name, art] of FRAME_ART) {
    void loadPicture(tetPicture(art)).then(
      (image) => {
        // Switched off while it was loading.
        if (isTetThemeOn()) document.body.style.setProperty(`--tet-${name}`, `url("${image.src}")`);
      },
      () => {},
    );
  }
}

/** Dress up the lobby while the event is on. Once per page: the lobby stays behind the rooms, so it never stops. */
export function initTetLobby(): void {
  startEventStore();
  onEventChange("tet", refreshTetLobby);
  onGraphicsChange(refreshTetLobby);
  refreshTetLobby();
}

/** Match the lobby to the event and the graphics level; everything goes away again when the event is switched off. */
function refreshTetLobby(): void {
  const theme = isTetThemeOn();
  document.getElementById("tet-lobby")?.remove();
  document.body.classList.toggle("tet-theme", theme);
  if (!theme) {
    for (const [name] of FRAME_ART) document.body.style.removeProperty(`--tet-${name}`);
    return;
  }
  frame();
  const layer = document.createElement("div");
  layer.id = "tet-lobby";
  layer.setAttribute("aria-hidden", "true");
  const lanterns = document.createElement("div");
  lanterns.className = "tet-lanterns";
  // As many strings as a wide screen needs; the row is centred and cut off at the edges.
  for (let i = 0; i < 9; i++) lanterns.append(picture("day_long_den", "tet-string", 1.5));
  layer.append(lanterns);
  const { fireworks, petals } = tetEffects();
  if (isTetFireworksOn() && fireworks) SKY.forEach((at, i) => layer.append(firework(FIREWORKS[i % FIREWORKS.length], ...at)));
  for (const [art, distance, scale, bottom] of PIECES) {
    const el = picture(art, "tet-piece", scale);
    el.style.setProperty("--d", `${distance}px`);
    el.style.setProperty("--b", `${bottom}px`);
    layer.append(el);
  }
  if (isTetFireworksOn() && petals > 0) for (let i = 0; i < LOBBY_PETALS; i++) layer.append(petal(i));
  document.body.prepend(layer);
}

/** A piece of the atlas as an element, `scale` times its size. */
function picture(art: TetArt, className: string, scale: number, [dx, size]: [number, number?] = [0]): HTMLElement {
  const [x, y, w, h] = artBox(art);
  const el = document.createElement("div");
  el.className = className;
  Object.assign(el.style, {
    width: `${(size ?? w) * scale}px`,
    height: `${h * scale}px`,
    backgroundImage: `url("${atlasUrl()}")`,
    backgroundSize: `${ATLAS_SIZE[0] * scale}px ${ATLAS_SIZE[1] * scale}px`,
    backgroundPosition: `${-(x + dx) * scale}px ${-y * scale}px`,
  });
  return el;
}

function firework(art: TetArt, distance: number, top: number, delay: number): HTMLElement {
  const scale = 2;
  const el = picture(art, "tet-firework", scale, [0, FIREWORK_PX]);
  el.style.setProperty("--d", `${distance}px`);
  el.style.top = `${top}%`;
  const [x, y] = artBox(art);
  // One frame after the other, then dark until the next one.
  const open = 0.3;
  const keyframes: Keyframe[] = Array.from({ length: FIREWORK_FRAMES }, (_, i) => ({
    backgroundPosition: `${-(x + i * FIREWORK_PX) * scale}px ${-y * scale}px`,
    opacity: 1,
    offset: (i / FIREWORK_FRAMES) * open,
    easing: "step-end",
  }));
  keyframes.push({ ...keyframes[FIREWORK_FRAMES - 1], opacity: 0, offset: open }, { ...keyframes[FIREWORK_FRAMES - 1], opacity: 0, offset: 1 });
  el.animate(keyframes, { duration: FIREWORK_MS, delay, iterations: Infinity });
  return el;
}

function petal(i: number): HTMLElement {
  const small = i % 3 > 0;
  const el = picture(PETALS[i % PETALS.length], "tet-petal", small ? 1.4 : 1.6, [(small ? PETAL_TURNS : 0) * PETAL_PX, PETAL_PX]);
  el.style.left = `${(i * 61) % 100}%`;
  el.style.animationDuration = `${9 + ((i * 7) % 8)}s`;
  el.style.animationDelay = `${-((i * 37) % 17)}s`;
  return el;
}
