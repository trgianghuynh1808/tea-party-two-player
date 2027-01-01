import "./noel.css";
import { onGraphicsChange } from "../graphics";
import { isTetThemeOn } from "../tet/tetRules";
import { onEventChange, onNoelChange, startEventStore } from "./eventStore";
import { noelEffects } from "./noelEffects";
import { isNoelSnowOn, isNoelThemeOn } from "./noelRules";

const ART = {
  hills: "lobby-hills",
  lights: "lights",
  garland: "garland",
  tree: "tree",
  snowman: "snowman",
  gifts: "gift-pile",
  cane: "candy-cane",
};

/** What stands behind the lobby card, back to front: class, px from the middle of the page, scale, px above the bottom. */
const PIECES: [name: string, distance: number, scale: number, bottom: number][] = [
  ["tree", -355, 2, 46],
  ["gifts", -262, 1.5, 34],
  ["cane", 385, 2, 50],
  ["snowman", 300, 2, 34],
];

/** Dress up the lobby while the event is on. Once per page: the lobby stays behind the rooms, so it never stops. */
export function initNoelLobby(): void {
  startEventStore();
  onNoelChange(refreshNoelLobby);
  onEventChange("tet", refreshNoelLobby);
  onGraphicsChange(refreshNoelLobby);
  refreshNoelLobby();
}

/** Match the lobby to the event and `noelEffects()`; everything goes away again when the event is switched off. */
export function refreshNoelLobby(): void {
  // With both events on, the lobby is dressed for Tet.
  const theme = isNoelThemeOn() && !isTetThemeOn();
  document.body.classList.toggle("noel-theme", theme);
  const shown = document.getElementById("noel-lobby");
  if (!theme) {
    shown?.remove();
    for (const name of Object.keys(ART)) document.body.style.removeProperty(`--noel-${name}`);
    return;
  }
  const layer = shown ?? createLayer();
  layer.classList.toggle("glowing", noelEffects().lobbyGlow);
  layer.querySelector<HTMLElement>(".noel-snow")!.hidden = !isNoelSnowOn();
}

function createLayer(): HTMLElement {
  for (const [name, file] of Object.entries(ART)) {
    document.body.style.setProperty(`--noel-${name}`, `url("${import.meta.env.BASE_URL}assets/noel/${file}.png")`);
  }
  const layer = document.createElement("div");
  layer.id = "noel-lobby";
  layer.setAttribute("aria-hidden", "true");
  const add = (className: string) => {
    const el = document.createElement("div");
    el.className = className;
    layer.append(el);
    return el;
  };
  add("noel-hills");
  for (const [name, distance, scale, bottom] of PIECES) {
    const { style } = add(`noel-${name}`);
    style.setProperty("--d", `${distance}px`);
    style.setProperty("--s", String(scale));
    style.setProperty("--b", `${bottom}px`);
  }
  add("noel-lights");
  add("noel-snow");
  document.body.prepend(layer);
  return layer;
}
