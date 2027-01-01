/** A player's name over the head, in world px. The caller fills it in every frame; `arrangeNames` sets `row` and `short`. */
export interface NameBox {
  /** Centre of the name where it stands when nobody is near. */
  x: number;
  y: number;
  /** Centre of the name when it stands under the feet (row BELOW). */
  belowY: number;
  height: number;
  /** Width of the whole name, and of the one shortened with "…" (the same when it is short anyway). */
  fullWidth: number;
  shortWidth: number;
  /** What is shown on top of the name and moves with it (the drink in hand); 0 = nothing. */
  aboveWidth: number;
  aboveHeight: number;
  /** Rows the name is moved up, or BELOW. */
  row: number;
  /** Show the shortened name. */
  short: boolean;
}

/** What can be seen: the upper edge of the place (world px), and the HUD over it. */
export interface View {
  top: number;
  hud: readonly HudBox[];
}

/** A part of the HUD that lies over the view, in world px. */
export interface HudBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Row of a name under the feet: for a crowd with no room over the heads. */
export const BELOW = -1;
/** Widest shortened name: players arrive 48 px apart, so every second one has room in the same row. */
export const SHORT_NAME_WIDTH = 88;
const MAX_ROW = 6;

/* A new arrangement needs more room than the one in use, which therefore stays while people move a little. */
const GAP_NEW = 8;
const GAP_KEPT = 3;
/** Share of a row's height between two names above each other. */
const RISE_NEW = 0.85;
const RISE_KEPT = 0.6;
/** Shortened names get their full length back once they would be this far apart (px). */
const GAP_FULL = 20;

/* What an arrangement costs, next to 1 for every row a name goes up. */
const COVERED_NAME = 50;
/** Over the upper edge of the view or under the HUD. Not counted in row 0: a name stays there when nobody is near. */
const OUT_OF_VIEW = 20;
const BELOW_COST = 2.5;
/** So little that all of them together are not WORTH_IT. */
const COVERED_FACE = 0.08;
const OTHER_ROW = 0.01;
/** A valid arrangement is changed only to win a whole row, not for a face or a tie. */
const WORTH_IT = 0.9;

const FACE_HALF_WIDTH = 14;
const FACE_HEIGHT = 34;

const yIn = (n: NameBox, row: number, pitch: number) => (row === BELOW ? n.belowY : n.y - row * pitch);
const widthOf = (n: NameBox) => Math.max(n.short ? n.shortWidth : n.fullWidth, n.aboveWidth);

/** Would `a` and `b` be in each other's way with their whole names and nobody moved up? */
function crowded(a: NameBox, b: NameBox, kept: boolean): boolean {
  return (
    Math.abs(a.x - b.x) < (a.fullWidth + b.fullWidth) / 2 + (kept ? GAP_FULL : 0) &&
    Math.abs(a.y - b.y) < ((a.height + b.height) / 2) * (kept ? 1.5 : 1)
  );
}

/** Three names in each other's way would take three rows: these are shortened. */
function wantsShort(names: readonly NameBox[], n: NameBox): boolean {
  if (n.shortWidth >= n.fullWidth) return false;
  for (let i = 0; i < names.length; i++) {
    if (names[i] === n || !crowded(n, names[i], n.short)) continue;
    for (let j = i + 1; j < names.length; j++) {
      if (names[j] !== n && crowded(n, names[j], n.short) && crowded(names[i], names[j], n.short)) return true;
    }
  }
  return false;
}

/** Do the names cover each other, in these rows? */
function covers(a: NameBox, rowA: number, b: NameBox, rowB: number, pitch: number, kept: boolean): boolean {
  if (Math.abs(a.x - b.x) >= (widthOf(a) + widthOf(b)) / 2 + (kept ? GAP_KEPT : GAP_NEW)) return false;
  const rise = yIn(b, rowB, pitch) - yIn(a, rowA, pitch); // > 0: `a` is the upper one
  const between = rise > 0 ? b.aboveHeight : a.aboveHeight;
  return Math.abs(rise) < between + pitch * (kept ? RISE_KEPT : RISE_NEW);
}

const coversFace = (a: NameBox, row: number, b: NameBox, pitch: number) => {
  if (!row || Math.abs(a.x - b.x) >= widthOf(a) / 2 + FACE_HALF_WIDTH) return false;
  const y = yIn(a, row, pitch);
  return y + a.height / 2 > b.y + b.height / 2 && y - a.height / 2 < b.y + b.height / 2 + FACE_HEIGHT;
};

function outOfView(n: NameBox, row: number, pitch: number, view: View, kept: boolean): boolean {
  const y = yIn(n, row, pitch);
  if (row > 0 && y - n.height / 2 - n.aboveHeight < view.top) return true;
  const gap = kept ? 0 : 4;
  for (const hud of view.hud) {
    if (Math.abs(2 * n.x - hud.left - hud.right) < widthOf(n) + hud.right - hud.left + 2 * gap && y + n.height / 2 > hud.top - gap && y - n.height / 2 < hud.bottom + gap) return true;
  }
  return false;
}

/** Cost of name `i` in `row` beside the names before it, which are in `rows`. */
function costOf(names: readonly NameBox[], i: number, row: number, rows: readonly number[], pitch: number, view: View, kept: boolean): number {
  const n = names[i];
  let cost = row === BELOW ? BELOW_COST : row;
  if (row && outOfView(n, row, pitch, view, kept)) cost += OUT_OF_VIEW;
  if (row === BELOW && n.aboveHeight) cost += COVERED_NAME; // the drink stays over the head, with its name
  if (row !== n.row) cost += OTHER_ROW;
  for (let j = 0; j < i; j++) {
    if (covers(n, row, names[j], rows[j], pitch, kept)) cost += COVERED_NAME;
    if (coversFace(n, row, names[j], pitch) || coversFace(names[j], rows[j], n, pitch)) cost += COVERED_FACE;
  }
  return cost;
}

// Used again in every frame, so that nothing is left for the garbage collector.
const kept: number[] = [];
const tried: number[] = [];
const best: number[] = [];
let bestCost = 0;

function search(names: readonly NameBox[], i: number, cost: number, pitch: number, view: View) {
  if (i === names.length) {
    bestCost = cost;
    for (let k = 0; k < i; k++) best[k] = tried[k];
    return;
  }
  for (let row = BELOW; row <= MAX_ROW && cost + row < bestCost; row++) {
    const sum = cost + costOf(names, i, row, tried, pitch, view, false);
    if (sum >= bestCost) continue;
    tried[i] = row;
    search(names, i + 1, sum, pitch, view);
  }
}

/**
 * Which names go up a row or more, and which are shortened, so that people standing close can all be read: as few rows
 * as possible, and nothing changes while the names stay readable and no row is to be won, so they don't jump while
 * people walk past each other. Cheap enough for every frame with a full room.
 */
export function arrangeNames(names: readonly NameBox[], view: View): void {
  let pitch = 0;
  let moved = false;
  for (let i = 0; i < names.length; i++) {
    const n = names[i];
    n.short = wantsShort(names, n);
    pitch = Math.max(pitch, n.height);
    moved ||= n.row !== 0;
  }
  let cost = 0;
  for (let i = 0; i < names.length; i++) {
    kept[i] = names[i].row;
    cost += costOf(names, i, kept[i], kept, pitch, view, true);
  }
  if (!moved && cost < COVERED_NAME) return; // nearly always: everyone has their own room
  bestCost = cost - WORTH_IT;
  best.length = 0;
  search(names, 0, 0, pitch, view);
  for (let i = 0; i < best.length; i++) names[i].row = best[i];
}

/** `name` cut to `width` px with "…", never in the middle of a letter with its marks. */
export function shortenName(name: string, width: number, measure: (text: string) => number): string {
  if (measure(name) <= width) return name;
  const letters = name.match(/\P{M}\p{M}*/gu) ?? [];
  for (let count = letters.length - 1; count > 1; count--) {
    const text = `${letters.slice(0, count).join("").trimEnd()}…`;
    if (measure(text) <= width) return text;
  }
  return `${letters[0] ?? ""}…`;
}
