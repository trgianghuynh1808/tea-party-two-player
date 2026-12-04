"""Build the T90 player sheets from t90-original.jpg (Pillow, NumPy, SciPy).

    python3 client/assets-src/characters/build_t90_walk_sheets.py

Rows: down, left, right, up. Columns: step, stand, step.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage as ndi

HERE = Path(__file__).resolve().parent
OUTPUT = HERE / "../../public/assets/characters"

# The source rows have different heights. Cut in the actual gutters.
X_CUTS = (0, 224, 448, 672, 896)
Y_CUTS = (0, 228, 414, 606, 811, 1001, 1200)
FRAME_H = 72
MIN_FRAME_W = 40
BODY_H = 61
FEET_ROW = 70  # last occupied pixel, one above the game's feetRow anchor


def cut_pose(source, row, col):
    pose = source.crop((X_CUTS[col], Y_CUTS[row], X_CUTS[col + 1], Y_CUTS[row + 1]))
    rgb = np.asarray(pose)
    low = rgb.min(axis=-1)
    # Include enclosed background gaps (e.g. under the wings). Remove nearby
    # nearly neutral JPEG fringe without keying out the purple potion sparks.
    white = low >= 225
    fringe = (low >= 185) & (rgb.max(axis=-1) - low <= 24)
    matte = ndi.binary_dilation(white, iterations=2, mask=white | fringe)
    labels, _ = ndi.label(~matte, structure=np.ones((3, 3)))
    ink = (labels != 0) & (np.bincount(labels.ravel())[labels] >= 6)
    pose.putalpha(Image.fromarray(ink.astype(np.uint8) * 255))
    return pose.crop(pose.getbbox())


def shrink(pose, scale):
    # Pillow's RGBA resize filters premultiplied colors so clear JPEG pixels
    # cannot bleed back into the edges. Retain part coverage on small details.
    size = (round(pose.width * scale), round(pose.height * scale))
    pose = pose.resize(size, Image.Resampling.BOX)
    pose.putalpha(pose.getchannel("A").point(lambda alpha: alpha if alpha >= 96 else 0))
    return pose.crop(pose.getbbox())


def write_sheet(name, rows, scale):
    frames = [[shrink(pose, scale) for pose in row] for row in rows]
    widest = max(pose.width for row in frames for pose in row)
    frame_w = max(MIN_FRAME_W, widest + 2 + widest % 2)
    sheet = Image.new("RGBA", (frame_w * 3, FRAME_H * 4))
    for row, poses in enumerate(frames):
        for col, pose in enumerate(poses):
            x = col * frame_w + (frame_w - pose.width) // 2
            y = row * FRAME_H + FEET_ROW + 1 - pose.height
            sheet.paste(pose, (x, y))
    sheet.save(OUTPUT / f"{name}.png")
    print(f"{name}: sheet {sheet.width}x{sheet.height}, frames {frame_w}x{FRAME_H}, feetRow {FEET_ROW + 1}")


def main():
    with Image.open(HERE / "t90-original.jpg") as original:
        source = original.convert("RGB")
    if source.size != (X_CUTS[-1], Y_CUTS[-1]):
        raise ValueError(f"Unexpected T90 source dimensions: {source.size}")

    def standard_row(row):
        return [cut_pose(source, row, col) for col in (2, 1, 3)]

    mirror = ImageOps.mirror
    bat_right = standard_row(1)
    bat_rows = [standard_row(0), [mirror(pose) for pose in bat_right], bat_right, standard_row(2)]

    left_pose, left_stand, right_step_a, right_step_b = [cut_pose(source, 4, col) for col in range(4)]
    back_step = cut_pose(source, 5, 2)
    # Keep the source side poses in their original directions; mirror only the
    # missing left step and right stand. Skip the back pose with the gray star.
    potion_rows = [
        standard_row(3),
        [left_pose, left_stand, mirror(right_step_b)],
        [right_step_a, mirror(left_stand), right_step_b],
        [back_step, cut_pose(source, 5, 1), mirror(back_step)],
    ]

    scale = BODY_H / max(pose.height for rows in (bat_rows, potion_rows) for row in rows for pose in row)
    write_sheet("bat_girl", bat_rows, scale)
    write_sheet("potion_boy", potion_rows, scale)


if __name__ == "__main__":
    main()
