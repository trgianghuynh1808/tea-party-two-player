import type Phaser from "phaser";

/** Pauses before trying again after a failure; when they are used up the pictures are given up on. */
export const IMAGE_RETRY_MS = [4_000, 15_000, 60_000];

/**
 * Fetch pictures with plain <img> elements (the scene's loader may be busy with the furniture catalog for a while) and
 * hand them over once all are there. Nothing happens any more once the scene is gone; the pauses run on its clock.
 */
export function loadImages(scene: Phaser.Scene, urls: string[], onReady: (images: HTMLImageElement[]) => void, attempt = 0) {
  const load = (url: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(url));
      img.src = url;
    });
  void Promise.all(urls.map(load)).then(
    (images) => {
      if (scene.sys?.isActive()) onReady(images);
    },
    () => {
      if (attempt >= IMAGE_RETRY_MS.length || !scene.sys?.isActive()) return;
      scene.time.delayedCall(IMAGE_RETRY_MS[attempt], () => loadImages(scene, urls, onReady, attempt + 1));
    },
  );
}
