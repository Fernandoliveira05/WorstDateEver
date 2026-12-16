"""Export the cleaned bedroom to a Y-up glTF 2.0 binary with baked textures.

Reads  : <repo>/assets/source/scenarios/bedroom.blend
Writes : <repo>/assets/source/scenarios/bedroom.glb   (staging; step 2 replaces public/assets/bedroom/scene.*)

Run with:
  blender -b --python tools/bedroom-export/export.py

Pipeline:
  1. Every mesh gets a world-space box-projected UV layer (per-face material
     tile scale, see baking_lib.TILE_SPECS).
  2. Every procedural QT_* material (Noise/Wave/Voronoi/Brick + Color Ramp
     networks) is baked to a tileable base-colour JPEG swatch in Cycles
     (diffuse colour only, 1 sample).  Large tiling surfaces get 1024/512 px
     tiles sized in world metres (floor 1.6 m, walls/ceiling 1 m, wood 0.5 m).
     Flat materials stay glTF factors.
  3. In memory only, materials are reduced to Principled BSDF + Image Texture
     (Base Color) and the glTF exporter embeds the JPEGs.  The blend file is
     never saved by this script.
  4. Cameras and Exterior_Ceu are excluded (game renders its own sky/street).
     Lights stay in the blend; no lights/cameras/animations in the GLB.
  5. No Draco / meshopt here: the GLB is exported uncompressed; the project's
     lossless meshopt pass (scripts/optimize-assets.mjs) runs at integration.
"""
import bpy
import os
import shutil
import tempfile
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from baking_lib import (  # noqa: E402
    is_procedural, ensure_material_specs, material_tile_map, ensure_box_uvs,
    bake_swatch, convert_materials_for_export,
)

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(os.environ.get('BEDROOM_SRC_BLEND', str(ROOT / 'assets/source/scenarios/bedroom.blend')))
DST = Path(os.environ.get('BEDROOM_DST_GLB', str(ROOT / 'assets/source/scenarios/bedroom.glb')))
DST.parent.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.open_mainfile(filepath=str(SRC))
scene = bpy.context.scene
view_layer = bpy.context.view_layer

materials = [m for m in bpy.data.materials if m.name.startswith('QT_')]
procedural = [m for m in materials if is_procedural(m)]
specs = ensure_material_specs(materials)
tile_by_mat = material_tile_map(materials, specs)

# --- 1. UVs ----------------------------------------------------------------
for o in bpy.data.objects:
    if o.type == 'MESH':
        ensure_box_uvs(o, tile_by_mat)
print('UVS_DONE', len([o for o in bpy.data.objects if o.type == 'MESH']), 'meshes')

# --- 2. Bake tileable swatches (temp dir; embedded in GLB then deleted) ----
tmp_dir = Path(tempfile.mkdtemp(prefix='bedroom-bake-'))
baked = {}
bake_stats = {}
# Optional developer cache (never used unless BEDROOM_BAKE_CACHE is set);
# final exports run uncached from the blend's procedural networks.
cache_dir = Path(os.environ['BEDROOM_BAKE_CACHE']) if os.environ.get('BEDROOM_BAKE_CACHE') else None
if cache_dir:
    cache_dir.mkdir(parents=True, exist_ok=True)
try:
    for m in sorted(procedural, key=lambda m: m.name):
        tile, res, mode = specs[m.name]
        cached = cache_dir / f'{m.name}_{res}_{mode}.jpg' if cache_dir else None
        if cached and cached.exists():
            jpg = tmp_dir / (m.name + '.jpg')
            shutil.copy2(cached, jpg)
            stats = dict(res=res, tile=tile, mode=mode, jpeg_bytes=jpg.stat().st_size,
                         mean_srgb=[0.5, 0.5, 0.5], cached=True)
            print('CACHED', m.name, res, tile, mode)
        else:
            jpg, stats = bake_swatch(m, tile, res, mode, tmp_dir)
            if cached:
                shutil.copy2(jpg, cached)
        baked[m.name] = jpg
        bake_stats[m.name] = stats

    # --- 3. Flatten materials in memory for glTF ---------------------------
    convert_materials_for_export(materials, baked)

    # remove cameras + the source sky slab from the export scene (in memory only)
    for o in list(bpy.data.objects):
        if o.type == 'CAMERA' or o.name == 'Exterior_Ceu':
            bpy.data.objects.remove(o, do_unlink=True)

    for o in bpy.context.selected_objects:
        o.select_set(False)
    selected = []
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.select_set(True)
            selected.append(o)
    view_layer.objects.active = selected[0]
    view_layer.update()

    print('EXPORTING', len(selected), 'meshes;', len(baked), 'baked textures')

    kwargs = dict(
        filepath=str(DST),
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_materials='EXPORT',
        export_normals=True,
        export_tangents=False,
        export_texcoords=True,
        export_extras=False,
        export_image_format='AUTO',
        export_image_quality=90,
        export_jpeg_quality=90,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError as exc:
        print('retry without optional args:', exc)
        for k in ('export_texcoords', 'export_extras', 'export_morph', 'export_skins',
                  'export_animations', 'export_image_format', 'export_image_quality',
                  'export_jpeg_quality'):
            kwargs.pop(k, None)
        bpy.ops.export_scene.gltf(**kwargs)

    # texture summary for the record
    total_rgba = sum(s['res'] * s['res'] * 4 for s in bake_stats.values())
    print('TEXTURES', len(bake_stats), 'uncompressed_rgba_bytes', total_rgba,
          'image_bytes', sum(s['jpeg_bytes'] for s in bake_stats.values()))
    print('WROTE', DST, DST.stat().st_size, 'bytes')
finally:
    shutil.rmtree(tmp_dir, ignore_errors=True)
