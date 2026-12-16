"""Place the exported prop GLBs inside the exported bedroom GLB and render
per-prop in-room evidence + combined wardrobe-interior views.

Run with:
  blender -b --python tools/bedroom-export/render_props_inroom.py

Outputs:
  docs/pietra-bedroom/evidence/assets/<prop-id>/in_room.png
  docs/pietra-bedroom/evidence/assets/wardrobe-interior/wardrobe_open_*.png
Placement uses MAPPING.md world glTF centres and the exported props.json
local offsets (bbox_center_local for resting props, legacy_anchor.local_offset
for the hanging shirts), so the exported prop GLBs are tested at their real
in-game positions with the wardrobe doors opened 95 degrees.
"""
import bpy
import json
from pathlib import Path
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ROOM_GLB = ROOT / 'assets/source/scenarios/bedroom.glb'
PROPS_DIR = ROOT / 'public/assets/bedroom/props'
OUT = ROOT / 'docs/pietra-bedroom/evidence/assets'
META = json.loads((PROPS_DIR / 'props.json').read_text())

# old item centres / anchors in world glTF coordinates (MAPPING.md §6.2)
PLACEMENT = {
    'wardrobe-storage-box-1': ('center', (-1.140, 0.310, 2.320)),
    'wardrobe-storage-box-2': ('center', (-1.140, 0.510, 2.320)),
    'wardrobe-hanging-shirt-1': ('anchor', (-1.140, 1.430, 2.200)),
    'wardrobe-hanging-shirt-2': ('anchor', (-0.700, 1.700, 2.200)),
    'wardrobe-hanging-shirt-3': ('anchor', (-0.420, 1.700, 2.200)),
    'wardrobe-shoe-box': ('center', (-0.560, 0.280, 2.310)),
    # Round-2 shelf layout: scarf lies flat by itself in the front strip; the
    # three folded shirts are staggered in two rows so all are visible; hat
    # sits in the back-right corner clear of the divider and of shirt-2.
    'wardrobe-shirt-1': ('center', (-1.298, 1.5945, 2.102)),
    'wardrobe-shirt-2': ('center', (-0.996, 1.5945, 2.102)),
    'wardrobe-shirt-3': ('center', (-1.298, 1.5945, 2.376)),
    'wardrobe-hat': ('center', (-1.004, 1.6145, 2.3325)),
    'wardrobe-scarf': ('center', (-1.273, 1.590, 1.9685)),
}
CAM = {
    # prop id: (dx, dy_forward, dz, lens)
    'wardrobe-storage-box-1': (0.10, 0.95, 0.22, 48),
    'wardrobe-storage-box-2': (0.12, 0.90, 0.20, 48),
    'wardrobe-hanging-shirt-1': (0.08, 1.15, 0.06, 44),
    'wardrobe-hanging-shirt-2': (0.10, 1.05, 0.06, 46),
    'wardrobe-hanging-shirt-3': (0.04, 1.05, 0.06, 46),
    'wardrobe-shoe-box': (0.12, 0.85, 0.28, 48),
    'wardrobe-shirt-1': (0.06, 0.95, 0.36, 48),
    'wardrobe-shirt-2': (0.02, 0.95, 0.36, 48),
    'wardrobe-shirt-3': (0.06, 0.95, 0.40, 48),
    'wardrobe-hat': (0.12, 1.00, 0.50, 46),
    'wardrobe-scarf': (0.10, 0.95, 0.52, 48),
}


def gltf_to_bl(v):
    return Vector((v[0], -v[2], v[1]))


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(ROOM_GLB))
scene = bpy.context.scene
view_layer = bpy.context.view_layer
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 800
scene.render.resolution_y = 600
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.eevee.use_raytracing = True
scene.eevee.ray_tracing_method = 'SCREEN'
scene.eevee.shadow_pool_size = '2048'
scene.eevee.shadow_resolution_scale = 0.5
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
world = bpy.data.worlds.new('World')
world.use_nodes = True
scene.world = world
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs['Color'].default_value = (0.4793, 0.6038, 0.7454, 1.0)
bg.inputs['Strength'].default_value = 0.70
sd = bpy.data.lights.new('Sol_Manha', 'SUN')
sd.energy = 5.5
sd.color = (1.0, 0.88, 0.72)
sd.angle = 0.035
sun = bpy.data.objects.new('Sol_Manha', sd)
sun.location = (-1.0, 4.0, 4.0)
sun.rotation_euler = (-0.959931, 0.0, -0.261799)
scene.collection.objects.link(sun)
ad = bpy.data.lights.new('Luz_Ceu_Janela', 'AREA')
ad.energy = 450.0
ad.color = (0.85, 0.92, 1.0)
ad.shape = 'RECTANGLE'
ad.size = 1.4
ad.size_y = 1.2
area = bpy.data.objects.new('Luz_Ceu_Janela', ad)
area.location = (-1.0, 2.45, 1.6)
area.rotation_euler = (-1.570796, 0.0, 0.0)
scene.collection.objects.link(area)
# extra soft fill inside the wardrobe opening for evidence legibility
fd = bpy.data.lights.new('WardrobeFill', 'AREA')
fd.energy = 55.0
fd.color = (1.0, 0.97, 0.92)
fd.shape = 'RECTANGLE'
fd.size = 0.9
fd.size_y = 0.9
fill = bpy.data.objects.new('WardrobeFill', fd)
fill.location = (-0.85, -0.85, 1.85)
fill.rotation_euler = (Vector((-0.85, -2.25, 1.20)) - Vector(fill.location)).to_track_quat('-Z', 'Y').to_euler()
scene.collection.objects.link(fill)
cd = bpy.data.cameras.new('PropsCam')
cam = bpy.data.objects.new('PropsCam', cd)
scene.collection.objects.link(cam)
scene.camera = cam
cd.clip_start = 0.03
cd.clip_end = 100

# open both wardrobe doors 95 degrees
for name, ang in (('Guarda_Roupa_Porta_Esq', 95), ('Guarda_Roupa_Porta_Dir', -95)):
    o = bpy.data.objects.get(name)
    if o:
        o.rotation_mode = 'XYZ'
        o.rotation_euler = (0.0, 0.0, __import__('math').radians(ang))
view_layer.update()

placed = {}
for pid in PLACEMENT:
    meta = META['props'][pid]
    kind, target_gltf = PLACEMENT[pid]
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(PROPS_DIR / f'{pid}.glb'))
    new_objs = [o for o in scene.objects if o not in before]
    meshes = [o for o in new_objs if o.type == 'MESH']
    assert len(meshes) == 1, (pid, meshes)
    obj = meshes[0]
    obj.name = 'PROP_' + pid
    target_bl = gltf_to_bl(target_gltf)
    if kind == 'anchor':
        off_gltf = meta['legacy_anchor']['local_offset']
    else:
        off_gltf = meta['bbox_center_local']
    off_bl = gltf_to_bl(off_gltf)
    obj.location = target_bl - off_bl
    view_layer.update()
    # report resulting bbox centre vs MAPPING for the record
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    ctr = (mn + mx) / 2
    placed[pid] = (obj, (mn, mx, ctr))
    print(f'PLACED {pid:26s} bbox_gltf_center=({ctr.x:.3f},{ctr.z:.3f},{-ctr.y:.3f})')

for pid, (obj, (mn, mx, ctr)) in placed.items():
    dx, dy, dz, lens = CAM[pid]
    loc = Vector((ctr.x + dx, ctr.y + dy, ctr.z + dz))
    cam.location = loc
    cam.rotation_euler = (ctr - loc).to_track_quat('-Z', 'Y').to_euler()
    cd.lens = lens
    outdir = OUT / pid
    outdir.mkdir(parents=True, exist_ok=True)
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.render.filepath = str(outdir / 'in_room.png')
    bpy.ops.render.render(write_still=True)
    print('RENDERED_INROOM', pid)

# combined wardrobe interior views (960x720)
scene.render.resolution_x = 960
scene.render.resolution_y = 720
wi = OUT / 'wardrobe-interior'
wi.mkdir(parents=True, exist_ok=True)
for name, loc, target, lens in [
    ('wardrobe_open_front.png', (-0.85, -0.72, 1.36), (-0.85, -2.20, 1.08), 26),
    ('wardrobe_open_left.png', (-1.12, -0.50, 1.42), (-1.14, -2.22, 1.08), 26),
    ('wardrobe_open_right.png', (-0.58, -0.50, 1.42), (-0.56, -2.22, 1.08), 26),
    ('wardrobe_open_shelf.png', (-0.58, -1.02, 1.82), (-1.02, -2.15, 1.58), 40),
]:
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cd.lens = lens
    scene.render.filepath = str(wi / name)
    bpy.ops.render.render(write_still=True)
    print('RENDERED_WARDROBE', name)
print('PROPS_INROOM_DONE')
