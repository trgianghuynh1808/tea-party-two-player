import Phaser from "phaser";
import { loadPicture, tetArtOf } from "./tetPictures";

/** A piece of the Tet atlas in the scene's loader: a texture of its own, like a picture with its own file. */
class PieceFile extends Phaser.Loader.FileTypes.ImageFile {
  constructor(loader: Phaser.Loader.LoaderPlugin, key: string, private readonly picture: string) {
    super(loader, key, picture);
  }

  load() {
    this.state = Phaser.Loader.FILE_LOADING;
    // The loader is gone once the scene is.
    loadPicture(this.picture).then(
      (image) => {
        this.data = image;
        this.state = Phaser.Loader.FILE_LOADED;
        this.loader?.nextFile(this, true);
      },
      () => this.loader?.nextFile(this, false),
    );
  }

  onProcess() {
    this.state = Phaser.Loader.FILE_PROCESSING;
    this.onProcessComplete();
  }
}

/** `scene.load.image` for a catalog picture, which may be a piece of the Tet atlas. */
export function queuePicture(scene: Phaser.Scene, key: string, url: string) {
  if (tetArtOf(url)) scene.load.addFile(new PieceFile(scene.load, key, url));
  else scene.load.image(key, url);
}
