"""Render the 6 standard studio angles of every exported prop GLB.

Run with:
  blender -b --python tools/bedroom-export/render_props_evidence.py [-- prop-id ...]

Imports each public/assets/bedroom/props/<id>.glb into a clean neutral studio
(grey world, soft 3-point area lights, light-grey floor) and renders
front / back / left / right / top / three_quarter into
docs/pietra-bedroom/evidence/assets/<id>/<view>_studio.png.
The GLB files are read-only; sheets are composed by compose_sheets.py.
"""
import bpy
import json
import math
import sys
from pathlib import Path
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PROPS = ROOT / 'public/assets/bedroom/props'
OUT = ROOT / 'docs/pietra-bedroom/evidence/assets'
RES = 640

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
meta = json.loads((PROPS / 'props.json').read_text())
all_ids = list(meta['props'].keys())
ids = argv if argv else all_ids


def build_studio():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = RES
    scene.render.resolution_y = RES
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.eevee.use_raytracing = True
    scene.eevee.ray_tracing_method = 'SCREEN'
    scene.eevee.shadow_pool_size = '2048'
    scene.eevee.shadow_resolution_scale = 0.5
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    world = bpy.data.worlds.new('StudioWorld')
    world.use_nodes = True
    scene.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.52, 0.54, 0.58, 1.0)
    bg.inputs['Strength'].default_value = 0.75

    def area(name, loc, rot, energy, size, color=(1, 1, 1)):
        d = bpy.data.lights.new(name, 'AREA')
        d.energy = energy
        d.shape = 'SQUARE'
        d.size = size
        d.color = color
        o = bpy.data.objects.new(name, d)
        o.location = loc
        o.rotation_euler = rot
        scene.collection.objects.link(o)
        return o

    area('Key', (1.4, 1.9, 2.0), (math.radians(-52), 0, math.radians(140)), 420, 1.6, (1.0, 0.97, 0.93))
    area('Fill', (-1.8, 1.2, 1.1), (math.radians(-68), 0, math.radians(-120)), 150, 1.8, (0.9, 0.95, 1.0))
    area('Rim', (-0.6, -2.0, 2.0), (math.radians(48), 0, math.radians(-15)), 260, 1.4, (1.0, 1.0, 1.0))

    # floor plane
    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.name = 'StudioFloor'
    fm = bpy.data.materials.new('StudioFloorMat')
    fm.use_nodes = True
    b = next(n for n in fm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (0.62, 0.62, 0.64, 1)
    b.inputs['Roughness'].default_value = 0.75
    floor.data.materials.append(fm)

    cd = bpy.data.cameras.new('StudioCam')
    cam = bpy.data.objects.new('StudioCam', cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cd.type = 'ORTHO'
    cd.clip_start = 0.01
    cd.clip_end = 100
    return scene, cam, floor


view_dirs = {
    'front': Vector((0, 1, 0.08)),
    'back': Vector((0, -1, 0.08)),
    'left': Vector((-1, 0, 0.08)),
    'right': Vector((1, 0, 0.08)),
    'top': Vector((0, 0.02, 1)),
    'three_quarter': Vector((0.8, 1.0, 0.62)),
}

for pid in ids:
    scene, cam, floor = build_studio()
    glb = PROPS / f'{pid}.glb'
    bpy.ops.import_scene.gltf(filepath=str(glb))
    meshes = [o for o in scene.objects if o.type == 'MESH' and o.name != 'StudioFloor']
    bpy.context.view_layer.update()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in meshes:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn = Vector((min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)))
            mx = Vector((max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)))
    centre = (mn + mx) / 2
    dims = mx - mn
    floor.location.z = mn.z - 0.0008
    outdir = OUT / pid
    outdir.mkdir(parents=True, exist_ok=True)
    scale = max(dims.x, dims.y, dims.z) * 1.38
    cam.data.ortho_scale = scale
    for vname, d in view_dirs.items():
        dv = d.normalized()
        # top view: keep +Y up on screen
        cam.location = centre + dv * 3.0
        cam.data.ortho_scale = scale
        if vname == 'top':
            cam.rotation_euler = (0, 0, 0)
            cam.data.ortho_scale = max(dims.x, dims.y) * 1.38
        else:
            cam.rotation_euler = (-dv).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(outdir / f'{vname}_studio.png')
        bpy.ops.render.render(write_still=True)
        print('RENDERED', pid, vname)
    # remove imported prop data to keep the next iteration clean
print('DONE_PROPS')
