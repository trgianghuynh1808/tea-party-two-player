"""Render the T64 "Succulents & Cacti (Free!)" GLB pack into the garden's sprites.

    blender --background --python render_farm_plants.py -- [SRC_GLB_DIR] [OUT_DIR]
    python3 render_farm_plants.py --verify [OUT_DIR]     # plain python3 + Pillow

Offline art tool, like the other scripts in this folder: it is only run when the art
changes (needs a local Blender 4.x CLI); the game itself never depends on a 3D
engine, it only ships the rendered PNGs. Source: Sinclarity's free Succulents &
Cacti set, copied to .agents/attachments/T64/Succulents & Cacti (Free!)/GLB (its
license allows use in games but forbids re-sharing the asset files, so only this
script and the rendered sprites are committed).

Every model of the pack is real-world scale with the pot's pivot at its bottom
center, so all stages of one species go through one fixed orthographic camera
(slightly tilted from above, seen from the front) with one shared world-to-pixel
scale and one bottom anchor: the pot's base lands on the same pixel row in every
image of a species and growth keeps its real proportions. Materials are the pack's
own unlit setup (image texture -> emission, camera rays only) and textures are
sampled with nearest filtering so the 128px painted textures stay crisp; the film
is transparent, so each PNG composites straight onto the garden's soil.

Outputs, all kebab-case, written to OUT_DIR (client/public/assets/farm):
    <model>-pot-<color>.png               <Model>_Seedling_<Color>.glb, plant node hidden
    <model>-seedling-<color>.png          <Model>_Seedling_<Color>.glb
    <model>-young-<color>.png             <Model>_Young_<Color>.glb
    <model>-grown-<color>.png             <Model>_<Color>.glb
    sprout-<family>-sprout-<color>.png    Sprout_<Family>_<Color>.glb (shared per family)
with model in (aloe, echeveria, haworthia, jade-plant, plant-small, barrel-cactus,
saguaro-cactus, bunny-ear-cactus, christmas-cactus, string-of-pearls), color in
(cream, pink, terracotta), and the sprout families matching the pack's sprout
groups: Sprout_Aloe -> aloe/haworthia, Sprout_Crassula -> echeveria/jade-plant/
plant-small, Sprout_Cactus -> the four cacti, Sprout_Senecio -> string-of-pearls.
The pack's SucculentTrio has no growth chain and is not sold, so it is skipped:
10 species x 4 stages + 4 sprout families x 3 colors = 132 PNGs.
"""
import math
import os
import re
import sys

try:
    import bpy
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Vector

    IN_BLENDER = True
except ImportError:  # plain python3: only the --verify mode is available
    IN_BLENDER = False

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "../../../.agents/attachments/T64/Succulents & Cacti (Free!)/GLB")
OUT = os.path.join(HERE, "../../public/assets/farm")

# The shared camera: orthographic, from the front, tilted this many degrees above the horizon.
ELEVATION_DEG = 30.0
DIST = 3.0  # camera distance (m); only clipping depends on it in orthographic mode
SAMPLES = 16  # the unlit materials are deterministic, samples only smooth silhouette edges
MARGIN = 4  # transparent pixels kept around the content on every side
WIDTH_CAP = 150  # max content width in px (the plot is 160 px wide)

COLOR_IDS = {"Cream": "cream", "Pink": "pink", "Terracotta": "terracotta"}
COLORS = tuple(COLOR_IDS)

# Per species: target content height of the biggest stage (grown) in px. Real proportions
# are kept inside a species: every stage uses the same world-to-pixel scale.
SPECIES_TARGETS = {
    "Aloe": 84,
    "Echeveria": 62,
    "Haworthia": 70,
    "JadePlant": 80,
    "Plant_Small": 60,
    "BarrelCactus": 76,
    "SaguaroCactus": 92,
    "BunnyEarCactus": 76,
    "ChristmasCactus": 66,
    # Hanging strands reach far below the pot, so its frame is much taller than the pot:
    # a taller target keeps the pot itself readable next to the other species' pots.
    "StringOfPearls": 116,
}
SPECIES_STAGES = ("pot", "seedling", "young", "grown")
# stage -> (GLB growth suffix, hide the plant node so only the pot renders)
STAGES = {
    "pot": ("Seedling", True),
    "seedling": ("Seedling", False),
    "young": ("Young", False),
    "grown": (None, False),
    "sprout": (None, False),
}
SPROUT_FAMILIES = ("Sprout_Aloe", "Sprout_Crassula", "Sprout_Cactus", "Sprout_Senecio")
SPROUT_TARGET_H = 32  # the shared tiny nursery pot reads clearly at this size

kebab = lambda name: re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "-", name).replace("_", "-").lower()


def glb_name(model, stage, color):
    suffix = STAGES[stage][0]
    return f"{model}_{suffix}_{color}.glb" if suffix else f"{model}_{color}.glb"


# ---------------------------------------------------------------- Blender helpers

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_camera(scene, ortho_scale, anchor=None):
    data = bpy.data.cameras.new("farm-cam")
    data.type = "ORTHO"
    data.ortho_scale = ortho_scale
    # VERTICAL: the ortho scale is the world height of a frame and the width follows the
    # canvas aspect (AUTO would swap the two on landscape canvases and shift the anchor).
    data.sensor_fit = "VERTICAL"
    data.clip_start = 0.01
    data.clip_end = 50.0
    cam = bpy.data.objects.new("farm-cam", data)
    scene.collection.objects.link(cam)
    cam.location = (0.0, -math.cos(math.radians(ELEVATION_DEG)) * DIST, math.sin(math.radians(ELEVATION_DEG)) * DIST)
    cam.rotation_euler = (math.radians(90.0 - ELEVATION_DEG), 0.0, 0.0)
    scene.camera = cam
    bpy.context.view_layer.update()
    if anchor:
        # Orthographic projection is affine: one shift along the camera's right/up axes moves
        # the pot-bottom origin exactly onto its anchor pixel (the second pass is a safety no-op).
        right = cam.matrix_world.col[0].xyz
        up = cam.matrix_world.col[1].xyz
        extent_x = ortho_scale * anchor["w"] / anchor["h"]
        for _ in range(2):
            bpy.context.view_layer.update()
            p = world_to_camera_view(scene, cam, Vector((0.0, 0.0, 0.0)))
            cam.location -= right * ((anchor["fx"] - p.x) * extent_x)
            cam.location -= up * ((anchor["fy"] - p.y) * ortho_scale)
        bpy.context.view_layer.update()
    return cam


def measure_bounds(src, glbs):
    """Projected extent (meters, camera plane, relative to the pot-bottom origin) of the
    union of the given GLBs, through the shared camera at ortho scale 1."""
    reset_scene()
    for glb in glbs:
        bpy.ops.import_scene.gltf(filepath=os.path.join(src, glb))
    scene = bpy.context.scene
    scene.render.resolution_x = 100  # square: both ortho extents are 1 m, fractions == meters
    scene.render.resolution_y = 100
    make_camera(scene, ortho_scale=1.0)
    bpy.context.view_layer.update()
    cam = scene.camera
    origin = world_to_camera_view(scene, cam, Vector((0.0, 0.0, 0.0)))
    xs, ys = [], []
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        for corner in obj.bound_box:
            f = world_to_camera_view(scene, cam, obj.matrix_world @ Vector(corner))
            xs.append(f.x)
            ys.append(f.y)
    return {"x0": min(xs) - origin.x, "x1": max(xs) - origin.x, "y0": min(ys) - origin.y, "y1": max(ys) - origin.y}


def framing_for(bounds, target_h, cap_w):
    """One species' shared framing: canvas, ortho scale and where the pot-bottom origin
    must land so the content keeps MARGIN pixels on every side (nothing ever clipped)."""
    ppm = min(target_h / (bounds["y1"] - bounds["y0"]), cap_w / (bounds["x1"] - bounds["x0"]))
    w = math.ceil((bounds["x1"] - bounds["x0"]) * ppm) + 2 * MARGIN
    h = math.ceil((bounds["y1"] - bounds["y0"]) * ppm) + 2 * MARGIN
    return {
        "w": w,
        "h": h,
        "ortho_scale": h / ppm,
        "fx": (MARGIN - bounds["x0"] * ppm) / w,
        "fy": 1.0 - (MARGIN + bounds["y1"] * ppm) / h,
    }


def setup_render(scene, framing):
    render = scene.render
    render.engine = "CYCLES"
    render.resolution_x = framing["w"]
    render.resolution_y = framing["h"]
    render.resolution_percentage = 100
    render.film_transparent = True
    render.image_settings.file_format = "PNG"
    render.image_settings.color_mode = "RGBA"
    render.image_settings.color_depth = "8"
    scene.view_settings.view_transform = "Standard"  # keep the painted palette exact (no AgX)
    cycles = scene.cycles
    cycles.samples = SAMPLES
    cycles.use_denoising = False  # denoising would smear the painted pixel art
    cycles.pixel_filter_type = "BLACKMAN_HARRIS"
    cycles.filter_width = 1.0
    world = bpy.data.worlds.new("void")
    world.use_nodes = True
    for node in world.node_tree.nodes:
        if node.type == "BACKGROUND":
            node.inputs[1].default_value = 0.0  # no environment contribution: pure alpha
    scene.world = world
    make_camera(scene, framing["ortho_scale"], framing)


def render_variant(src, out_dir, model, stage, color, framing):
    """Import one GLB, drop its plant node when only the pot should show, and render it
    through the shared camera into <model>-<stage>-<color>.png. Returns the output path."""
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(src, glb_name(model, stage, color)))
    if STAGES[stage][1]:
        for obj in [o for o in bpy.data.objects if o.name.endswith("_Plant")]:
            bpy.data.objects.remove(obj, do_unlink=True)
    for mat in bpy.data.materials:  # defensive: keep the GLB's nearest samplers crisp
        if mat.use_nodes:
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE":
                    node.interpolation = "Closest"
    scene = bpy.context.scene
    setup_render(scene, framing)
    out_path = os.path.join(out_dir, f"{kebab(model)}-{stage}-{COLOR_IDS[color]}.png")
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    return out_path


def render_all(src, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    written = 0
    for model, target in SPECIES_TARGETS.items():
        bounds = measure_bounds(src, [glb_name(model, s, "Cream") for s in ("seedling", "young", "grown")])
        framing = framing_for(bounds, target, WIDTH_CAP)
        for color in COLORS:
            for stage in SPECIES_STAGES:
                render_variant(src, out_dir, model, stage, color, framing)
                written += 1
        print(f"{kebab(model)}: canvas {framing['w']}x{framing['h']} px, {framing['ortho_scale']:.3f} m/frame", flush=True)
    for family in SPROUT_FAMILIES:
        bounds = measure_bounds(src, [glb_name(family, "sprout", "Cream")])
        framing = framing_for(bounds, SPROUT_TARGET_H, WIDTH_CAP)
        for color in COLORS:
            render_variant(src, out_dir, family, "sprout", color, framing)
            written += 1
        print(f"{kebab(family)}: canvas {framing['w']}x{framing['h']} px", flush=True)
    print(f"rendered {written} sprites into {out_dir}", flush=True)


# ---------------------------------------------------------------- Verification (plain python3 + Pillow)

def expected_pngs():
    names = []
    for model in SPECIES_TARGETS:
        for color in COLOR_IDS.values():
            for stage in SPECIES_STAGES:
                names.append(f"{kebab(model)}-{stage}-{color}.png")
    for family in SPROUT_FAMILIES:
        for color in COLOR_IDS.values():
            names.append(f"{kebab(family)}-sprout-{color}.png")
    return names


def verify(out_dir):
    from PIL import Image

    expected = expected_pngs()
    problems = []
    found = os.listdir(out_dir) if os.path.isdir(out_dir) else []
    missing = [n for n in expected if n not in found]
    extra = [n for n in found if n.endswith(".png") and n not in expected]
    if missing:
        problems.append(f"{len(missing)} missing sprites: {missing[:5]}")
    if extra:
        problems.append(f"{len(extra)} unexpected PNGs: {extra[:5]}")
    for name in expected:
        if name in missing:
            continue
        with Image.open(os.path.join(out_dir, name)) as im:
            if im.mode != "RGBA":
                problems.append(f"{name}: mode {im.mode}, want RGBA")
                continue
            alpha = im.getchannel("A")
            w, h = im.size
            corners = [alpha.getpixel(p) for p in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
            if any(c != 0 for c in corners):
                problems.append(f"{name}: opaque corner, background not transparent")
            bbox = alpha.getbbox()
            if bbox is None:
                problems.append(f"{name}: fully transparent")
                continue
            if bbox[0] == 0 or bbox[1] == 0 or bbox[2] == w or bbox[3] == h:
                problems.append(f"{name}: content touches the canvas edge (cut off) {bbox}")
            opaque = sum(1 for v in alpha.getdata() if v == 255)
            if opaque < 40:  # tiny nursery pots legitimately have few fully-opaque pixels
                problems.append(f"{name}: only {opaque} opaque pixels")
    if problems:
        for p in problems:
            print("FAIL", p)
        raise SystemExit(f"{len(problems)}/{len(expected)} sprites failed verification in {out_dir}")
    print(f"verified {len(expected)} sprites in {out_dir}: RGBA, transparent background, nothing cut off")


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    if argv and argv[0] == "--verify":
        verify(argv[1] if len(argv) > 1 else OUT)
        return
    if not IN_BLENDER:
        raise SystemExit("rendering needs Blender: blender --background --python render_farm_plants.py -- [SRC] [OUT]")
    src = argv[0] if len(argv) > 0 else SRC
    out_dir = argv[1] if len(argv) > 1 else OUT
    render_all(src, out_dir)


if __name__ == "__main__":
    main()
