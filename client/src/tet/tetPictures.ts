import { TET_ATLAS } from "@boba/shared";
import atlas from "./atlas.json";

/**
 * The Tet pictures that are shown one by one (furniture, menu, envelopes): cut out of the event's atlas in the browser.
 * The licences of the packs forbid single picture files, see CREDITS.md. Their paths read `assets/tet/atlas.png#<name>`
 * (`tetPicture` in shared/src/tetExtras.ts); every place that shows a catalog or menu picture goes through here.
 */
export type TetArt = keyof typeof atlas.pictures;
/** A function: unit tests import this without Vite's `import.meta.env`. */
export const atlasUrl = () => `${import.meta.env.BASE_URL}${TET_ATLAS}?v=${atlas.version}`;
/** x, y, width, height in the atlas. */
export const artBox = (art: TetArt) => atlas.pictures[art] as [number, number, number, number];

/** The piece of the atlas a path stands for; undefined for a picture with a file of its own. */
export function tetArtOf(url: string): TetArt | undefined {
  const [file, name] = url.split("#");
  return name && file.endsWith(TET_ATLAS) && name in atlas.pictures ? (name as TetArt) : undefined;
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
}

let sheet: Promise<HTMLImageElement> | undefined;
const pieces = new Map<TetArt, Promise<HTMLImageElement>>();

async function cutOut(art: TetArt): Promise<HTMLImageElement> {
  const [x, y, width, height] = artBox(art);
  const image = await (sheet ??= load(atlasUrl()));
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d")!.drawImage(image, x, y, width, height, 0, 0, width, height);
  return load(canvas.toDataURL());
}

/** A picture, ready to draw: a piece of the atlas (the atlas is fetched once) or a file. After a failure, asking again tries again. */
export function loadPicture(url: string): Promise<HTMLImageElement> {
  const art = tetArtOf(url);
  if (!art) return load(url);
  let piece = pieces.get(art);
  if (!piece) {
    piece = cutOut(art);
    pieces.set(art, piece);
    piece.catch(() => {
      pieces.delete(art);
      sheet = undefined;
    });
  }
  return piece;
}

/** Shows a picture in an <img>. `lazy`: nothing is fetched before the element is on screen (hidden catalog cards). */
export function showPicture(img: HTMLImageElement, url: string, lazy = false) {
  if (!tetArtOf(url)) {
    if (lazy) img.loading = "lazy";
    img.src = url;
    return;
  }
  const show = () => void loadPicture(url).then((piece) => (img.src = piece.src), () => {});
  if (!lazy) return show();
  const watch = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    show();
  });
  watch.observe(img);
}
