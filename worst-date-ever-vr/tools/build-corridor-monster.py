#!/usr/bin/env python3
"""
Build the corridor monster used by Worst Date Ever VR.

The body comes from the CC0 "3D Horror Game Monster" pack by
HorrorGameMaker.com (OpenGameArt).  This script keeps the rigged Idle clip,
makes the creature very thin and tall, replaces the bloody red albedo with a
desaturated near-black skin, and writes a compact GLB plus the face mask made
from the user-provided face-source.png.

Usage
-----
    python3 tools/build-corridor-monster.py --textures
    /path/to/blender -b -P tools/build-corridor-monster.py

Running it without Blender only prepares the textures (needs Pillow).  Running
it inside Blender imports the FBX, builds the model and exports the GLB, and
also calls the texture step automatically when Pillow is available.

Inputs (already in the repository / download folder):
    public/assets/bedroom/monster/face-source.png
    <download>/ogamonster/Poses/Idle.fbx
    <download>/ogamonster/Colors/Black/*.png

Outputs:
    public/assets/bedroom/monster/corridor-monster.glb
    public/assets/bedroom/monster/skin-dark.png
    public/assets/bedroom/monster/skin-normal.png
    public/assets/bedroom/monster/face-mask.png
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MONSTER_DIR = ROOT / 'public' / 'assets' / 'bedroom' / 'monster'
FACE_SOURCE = MONSTER_DIR / 'face-source.png'
GLB_OUT = MONSTER_DIR / 'corridor-monster.glb'
SKIN_OUT = MONSTER_DIR / 'skin-dark.png'
NORMAL_OUT = MONSTER_DIR / 'skin-normal.png'
FACE_OUT = MONSTER_DIR / 'face-mask.png'

DEFAULT_SOURCE = Path('/tmp/claude-1000/-home-archvarius/02c88773-635b-489b-b977-cd901ee2a013/scratchpad/dl/ogamonster')
SOURCE = Path(os.environ.get('WDE_MONSTER_SOURCE', DEFAULT_SOURCE))
IDLE_FBX = SOURCE / 'Poses' / 'Idle.fbx'
ALBEDO = SOURCE / 'Colors' / 'Black' / 'test_StingrayPBS1SG_AlbedoTransparency.png'
NORMAL = SOURCE / 'Colors' / 'Black' / 'test_StingrayPBS1SG_Normal.png'

# Final model height in metres.  The armature node is scaled (never the skinned
# mesh data) so the idle clip keeps working: thin in X, thinner in depth, tall.
TARGET_HEIGHT = 2.22
THIN_X = 0.60
THIN_DEPTH = 0.74


def prepare_textures() -> None:
    """Create the near-black skin, downscaled normal and the face mask."""
    try:
        from PIL import Image
    except ImportError as error:  # pragma: no cover - depends on host
        raise SystemExit(
            'Pillow is required for texture preparation: pip install Pillow'
        ) from error

    MONSTER_DIR.mkdir(parents=True, exist_ok=True)

    if not ALBEDO.exists() or not NORMAL.exists():
        raise SystemExit(f'Monster source textures not found under {SOURCE}')

    # Albedo -> grayscale, no blood.  The body is deliberately 5-13% grey so
    # only the normal map and the face read in a dark corridor.
    with Image.open(ALBEDO) as albedo:
        grey = albedo.convert('RGB').resize((1024, 1024), Image.LANCZOS)
        grey = grey.convert('L')
        # 10..34 out of 255 (4-13% sRGB).  It is intentionally almost black.
        grey = grey.point(lambda value: 10 + int((value / 255) ** 1.15 * 24))
        grey.convert('RGB').save(SKIN_OUT, optimize=True)

    with Image.open(NORMAL) as normal:
        normal.convert('RGB').resize((1024, 1024), Image.LANCZOS).save(
            NORMAL_OUT, optimize=True
        )

    # Crop the user's face to the eyes + grin, with a little black margin.
    with Image.open(FACE_SOURCE) as source:
        rgba = source.convert('RGBA')
        grey = rgba.convert('L')
        mask = grey.point(lambda value: 255 if value > 18 else 0)
        box = mask.getbbox()
        if box is None:
            raise SystemExit('face-source.png is completely black')
        x0, y0, x1, y1 = box
        # A square crop centred on the feature bbox, with 8% breathing room.
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        side = max(x1 - x0, y1 - y0) * 1.16
        left = max(0, int(cx - side / 2))
        top = max(0, int(cy - side / 2))
        right = min(rgba.width, int(cx + side / 2))
        bottom = min(rgba.height, int(cy + side / 2))
        # Make the crop square even when clamped at the source edge.
        side = max(right - left, bottom - top)
        if right - left < side:
            left = max(0, right - side)
        if bottom - top < side:
            top = max(0, bottom - side)
        right = min(rgba.width, left + side)
        bottom = min(rgba.height, top + side)
        face = rgba.crop((left, top, right, bottom)).resize((1024, 1024), Image.LANCZOS)
        # Push the eyes and teeth towards white while keeping the black void
        # black.  Additive blending then makes them the only readable parts.
        face = face.convert('RGB').point(
            lambda value: max(0, min(255, int((value - 12) * 2.55)))
        )

        # Alpha follows the bright features: teeth and eyes stay, the black
        # void becomes transparent.  This is what makes the glimpse a floating
        # pair of eyes and a grin in a dark room instead of a black card.
        lum = face.convert('L')
        alpha = lum.point(lambda value: 0 if value < 10 else min(255, int((value - 10) * 3.8)))
        face.putalpha(alpha)
        face.save(FACE_OUT, optimize=True)

    for path in (SKIN_OUT, NORMAL_OUT, FACE_OUT):
        print(f'texture {path.relative_to(ROOT)} {path.stat().st_size / 1024:.0f} KiB')


def build_in_blender() -> None:
    import bpy  # type: ignore

    if not IDLE_FBX.exists():
        raise SystemExit(f'Idle.fbx not found at {IDLE_FBX}')
    if not SKIN_OUT.exists() or not NORMAL_OUT.exists():
        prepare_textures()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(IDLE_FBX))

    arm = bpy.data.objects.get('Armature.002')
    mesh = bpy.data.objects.get('Creature1')
    if arm is None or mesh is None:
        raise SystemExit('Unexpected FBX layout: Armature.002 / Creature1 missing')

    # Keep only the deform armature and the skinned mesh.  The FBX ships a
    # whole Maya scene (control rigs, grease pencil planes, locators).
    for obj in list(bpy.data.objects):
        if obj not in (arm, mesh):
            bpy.data.objects.remove(obj, do_unlink=True)

    # Keep the original imported hierarchy and transforms.  Re-applying the
    # FBX object transforms breaks the inverse-bind matrices and makes the idle
    # pose explode, so only remove the unrelated Maya helpers.

    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = mesh.evaluated_get(depsgraph)
    baked = evaluated.to_mesh()
    heights = [(mesh.matrix_world @ vertex.co).z for vertex in baked.vertices]
    natural_height = max(heights) - min(heights)
    evaluated.to_mesh_clear()

    # Blender is Z-up here and the armature is rotated X+90, so its local Y is
    # world height and local Z is world depth.  Scale the armature node only:
    # the skinned mesh keeps valid bind matrices and the idle clip still plays.
    tall = TARGET_HEIGHT / max(natural_height, 1e-4)
    arm.scale = (arm.scale.x * THIN_X, arm.scale.y * tall, arm.scale.z * THIN_DEPTH)
    print(f'natural idle height {natural_height:.2f} m, thin x{THIN_X}, tall x{tall:.2f}')

    # --- Material ----------------------------------------------------------
    material = bpy.data.materials.new('CorridorMonsterSkin')
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    nodes.clear()
    output = nodes.new('ShaderNodeOutputMaterial')
    shader = nodes.new('ShaderNodeBsdfPrincipled')
    shader.inputs['Base Color'].default_value = (0.06, 0.06, 0.07, 1)
    shader.inputs['Roughness'].default_value = 0.88
    shader.inputs['Metallic'].default_value = 0.0
    links.new(shader.outputs['BSDF'], output.inputs['Surface'])

    skin = bpy.data.images.load(str(SKIN_OUT), check_existing=True)
    skin.colorspace_settings.name = 'sRGB'
    skin_tex = nodes.new('ShaderNodeTexImage')
    skin_tex.image = skin
    skin_tex.interpolation = 'Linear'
    links.new(skin_tex.outputs['Color'], shader.inputs['Base Color'])

    normal_image = bpy.data.images.load(str(NORMAL_OUT), check_existing=True)
    normal_image.colorspace_settings.name = 'Non-Color'
    normal_tex = nodes.new('ShaderNodeTexImage')
    normal_tex.image = normal_image
    normal_map = nodes.new('ShaderNodeNormalMap')
    normal_map.inputs['Strength'].default_value = 0.85
    links.new(normal_tex.outputs['Color'], normal_map.inputs['Color'])
    links.new(normal_map.outputs['Normal'], shader.inputs['Normal'])

    mesh.data.materials.clear()
    mesh.data.materials.append(material)
    for polygon in mesh.data.polygons:
        polygon.material_index = 0

    # --- Animation ---------------------------------------------------------
    idle = None
    for action in list(bpy.data.actions):
        if arm.name in action.name or action.name == 'Idle':
            if 'Idle' in action.name:
                idle = action
        else:
            bpy.data.actions.remove(action)
    if idle is None:
        raise SystemExit('Idle action not found after FBX import')
    idle.name = 'Idle'
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = idle
    bpy.context.scene.frame_set(1)

    # --- Export ------------------------------------------------------------
    MONSTER_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    mesh.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_OUT),
        export_format='GLB',
        export_yup=True,
        export_apply=False,
        export_animations=True,
        export_animation_mode='ACTIONS',
        export_anim_single_armature=True,
        export_optimize_animation_size=True,
        export_force_sampling=True,
        export_skins=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_cameras=False,
        export_lights=False,
    )

    size = GLB_OUT.stat().st_size / (1024 * 1024)
    print(f'GLB {GLB_OUT.relative_to(ROOT)} {size:.2f} MiB')
    if size >= 3:
        print('WARNING: GLB is above the 3 MiB budget', file=sys.stderr)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--textures', action='store_true', help='only prepare textures')
    # Blender keeps its own -b/-P flags in sys.argv when the script is launched
    # with `blender -b -P script.py`; ignore everything we do not know.
    args, _ = parser.parse_known_args()
    if args.textures:
        prepare_textures()
        return
    try:
        import bpy  # noqa: F401
    except ImportError:
        print('Not running inside Blender; preparing textures only.')
        prepare_textures()
        return
    # Let Blender run the texture step with a normal Python that has Pillow.
    if not SKIN_OUT.exists() or not NORMAL_OUT.exists() or not FACE_OUT.exists():
        python = shutil.which('python3') or shutil.which('python')
        if python:
            subprocess.run([python, str(Path(__file__).resolve()), '--textures'], check=True)
        else:
            prepare_textures()
    build_in_blender()


if __name__ == '__main__':
    main()
