"""Render 6 studio angles + in-room view of every upgraded ROOM asset from
the EXPORTED assets/source/scenarios/bedroom.glb.

Run with:
  blender -b --python tools/bedroom-export/render_assets_evidence.py

Outputs:
  docs/pietra-bedroom/evidence/assets/<asset>/{front,back,left,right,top,three_quarter}_studio.png
  docs/pietra-bedroom/evidence/assets/<asset>/in_room.png
"""
import bpy
import math
from pathlib import Path
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
GLB = ROOT / 'assets/source/scenarios/bedroom.glb'
OUT = ROOT / 'docs/pietra-bedroom/evidence/assets'
RES = 640

# asset key -> (node name, optional Z rotation in degrees to bring front to +Y)
ASSETS = {
    'quadro_gato': ('Quadro_Gato', 0),
    'quadro_lua': ('Quadro_Lua', 0),
    'quadro_paisagem': ('Quadro_Paisagem', 90),
    'quadro_paisagem_grande': ('Quadro_Paisagem_Grande', -90),
    'quadro_por_do_sol': ('Quadro_Por_do_Sol', 0),
    'espelho': ('Espelho', -90),
    'colchao': ('Colchao', 0),
    'edredom': ('Edredom', 0),
    'manta_rosa': ('Manta_Rosa', 0),
    'travesseiro_branco': ('Travesseiro_Branco', 0),
    'travesseiro_verde': ('Travesseiro_Verde', 0),
    'cortina_esq': ('Cortina_Esq', 0),
    'cortina_dir': ('Cortina_Dir', 0),
    'tapete': ('Tapete', 0),
    'cadeira_escritorio': ('Cadeira_Escritorio', 0),
    'cama': ('Cama', 0),
    'ventilador_pas': ('Ventilador_Pas', 0),
    'ventilador_cordinha': ('Ventilador_Cordinha', 0),
}

# in-room cameras in Blender coordinates: (location, target, lens)
INROOM_CAMS = {
    'quadro_gato': ((0.55, -0.85, 1.58), (0.95, -2.50, 1.50), 32),
    'quadro_lua': ((0.85, -0.30, 1.62), (0.95, -2.50, 1.50), 30),
    'quadro_paisagem': ((-0.85, -0.40, 1.55), (-2.25, -0.40, 1.55), 26),
    'quadro_paisagem_grande': ((0.75, -1.20, 1.55), (2.25, -1.35, 1.60), 26),
    'quadro_por_do_sol': ((1.35, -0.75, 1.60), (1.45, -2.50, 1.50), 32),
    'espelho': ((1.00, 0.25, 1.20), (2.25, 0.30, 1.10), 22),
    'colchao': ((0.25, 0.10, 0.95), (1.15, -1.40, 0.42), 22),
    'edredom': ((0.30, -0.10, 1.75), (1.15, -1.25, 0.55), 24),
    'manta_rosa': ((0.35, 0.25, 1.25), (1.15, -0.65, 0.55), 26),
    'travesseiro_branco': ((0.85, -0.70, 1.25), (0.88, -2.18, 0.60), 30),
    'travesseiro_verde': ((1.10, -0.70, 1.30), (1.40, -2.18, 0.60), 30),
    'cortina_esq': ((-1.20, 0.55, 1.70), (-1.58, 2.45, 1.65), 24),
    'cortina_dir': ((-0.80, 0.55, 1.70), (-0.42, 2.45, 1.65), 24),
    'tapete': ((0.30, 1.75, 1.55), (0.30, 0.45, 0.0), 24),
    'cadeira_escritorio': ((-0.45, 0.35, 1.15), (-0.82, 1.55, 0.60), 26),
    'cama': ((0.30, -0.10, 1.75), (1.15, -1.25, 0.55), 22),
    'ventilador_pas': ((0.25, -1.25, 1.55), (0.25, -0.10, 2.42), 26),
    'ventilador_cordinha': ((1.05, -1.10, 1.70), (0.36, -0.10, 2.05), 30),
}

view_dirs = {
    'front': Vector((0, 1, 0.08)),
    'back': Vector((0, -1, 0.08)),
    # pure side orthographic views (no elevation): a +0.08 Z elevation caused
    # ~4.5 cm parallax between the two chair armrests 0.56 m apart on the view
    # axis even though both pads are at identical world Z.
    'left': Vector((-1, 0, 0.0)),
    'right': Vector((1, 0, 0.0)),
    'top': Vector((0, 0.02, 1)),
    'three_quarter': Vector((0.8, 1.0, 0.62)),
}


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

    area('Key', (1.4, 1.9, 2.0), (math.radians(-52), 0, math.radians(140)), 420, 1.6, (1.0, 0.97, 0.93))
    area('Fill', (-1.8, 1.2, 1.1), (math.radians(-68), 0, math.radians(-120)), 150, 1.8, (0.9, 0.95, 1.0))
    area('Rim', (-0.6, -2.0, 2.0), (math.radians(48), 0, math.radians(-15)), 260, 1.4, (1.0, 1.0, 1.0))

    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.name = 'StudioFloor'
    fm = bpy.data.materials.new('StudioFloorMat')
    fm.use_nodes = True
    bs = next(n for n in fm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value = (0.62, 0.62, 0.64, 1)
    bs.inputs['Roughness'].default_value = 0.75
    floor.data.materials.append(fm)

    cd = bpy.data.cameras.new('StudioCam')
    cam = bpy.data.objects.new('StudioCam', cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cd.type = 'ORTHO'
    cd.clip_start = 0.005
    cd.clip_end = 100
    return scene, cam, floor


for key, (node_name, rot_deg) in ASSETS.items():
    scene, cam, floor = build_studio()
    bpy.ops.import_scene.gltf(filepath=str(GLB))
    objs = [o for o in scene.objects if o.type == 'MESH' and o.name != 'StudioFloor']
    target = None
    for o in objs:
        if o.name == node_name:
            target = o
        else:
            o.hide_render = True
    assert target is not None, f'missing node {node_name}'
    bpy.context.view_layer.update()
    # isolate: rotate about Z to bring the decorated front to +Y, then centre
    if rot_deg:
        target.rotation_mode = 'XYZ'
        target.rotation_euler.rotate_axis('Z', math.radians(rot_deg))
    bpy.context.view_layer.update()
    pts = []
    for c in target.bound_box:
        pts.append(target.matrix_world @ Vector(c))
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre = (mn + mx) / 2
    target.location -= centre
    bpy.context.view_layer.update()
    dims = mx - mn
    floor.location.z = -dims.z / 2 - 0.001
    outdir = OUT / key
    outdir.mkdir(parents=True, exist_ok=True)
    scale = max(dims.x, dims.y, dims.z) * 1.38
    asset_views = list(view_dirs.items())
    if key == 'cadeira_escritorio':
        # explicit zero-elevation orthographic front elevation for the
        # armrest-level measurement proof
        asset_views.append(('front_orthographic', Vector((0, 1, 0.0))))
    for vname, d in asset_views:
        dv = d.normalized()
        cam.location = dv * 3.0
        cam.data.ortho_scale = scale
        if vname == 'top':
            cam.rotation_euler = (0, 0, 0)
            cam.data.ortho_scale = max(dims.x, dims.y) * 1.38
        else:
            cam.rotation_euler = (-dv).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(outdir / f'{vname}_studio.png')
        bpy.ops.render.render(write_still=True)
        print('RENDERED', key, vname)

print('STUDIO_DONE')

# ---------------------------------------------------------------------------
# In-room renders from the same exported GLB (full room lighting/cameras)
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(GLB))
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
bg.inputs['Color'].default_value = (0.4793201684951782, 0.6038273572921753, 0.7454041838645935, 1.0)
bg.inputs['Strength'].default_value = 0.70
sd = bpy.data.lights.new('Sol_Manha', 'SUN')
sd.energy = 5.5
sd.color = (1.0, 0.88, 0.72)
sd.angle = 0.03490658476948738
sun = bpy.data.objects.new('Sol_Manha', sd)
sun.location = (-1.0, 4.0, 4.0)
sun.rotation_euler = (-0.9599310755729675, 0.0, -0.2617993950843811)
scene.collection.objects.link(sun)
ad = bpy.data.lights.new('Luz_Ceu_Janela', 'AREA')
ad.energy = 450.0
ad.color = (0.85, 0.92, 1.0)
ad.shape = 'RECTANGLE'
ad.size = 1.4
ad.size_y = 1.2
area = bpy.data.objects.new('Luz_Ceu_Janela', ad)
area.location = (-1.0, 2.45, 1.6)
area.rotation_euler = (-1.5707963705062866, 0.0, 0.0)
scene.collection.objects.link(area)
cd = bpy.data.cameras.new('AssetCam')
cam = bpy.data.objects.new('AssetCam', cd)
scene.collection.objects.link(cam)
scene.camera = cam
cd.clip_start = 0.03
cd.clip_end = 100

for key, (loc, target, lens) in INROOM_CAMS.items():
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cd.lens = lens
    scene.render.filepath = str(OUT / key / 'in_room.png')
    bpy.ops.render.render(write_still=True)
    print('RENDERED_INROOM', key)

print('INROOM_DONE')
