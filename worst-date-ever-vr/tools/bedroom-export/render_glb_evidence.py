"""Render the evidence views from the EXPORTED GLB (what the game gets).

Run with:
  blender -b --python tools/bedroom-export/render_glb_evidence.py

Opens an empty Blender scene, imports assets/source/scenarios/bedroom.glb,
recreates the same lighting/world/camera as render_evidence.py, renders the
4 corner views, the top-down plan and all 9 openables (closed + open) into a
temp dir, then calls compare_evidence.py to write side-by-side BLEND | GLB
comparison images into docs/pietra-bedroom/evidence/blender/compare/.
The GLB is never modified; the blend is not opened.
"""
import bpy
import math
import shutil
import os
import subprocess
import tempfile
from pathlib import Path
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
GLB = ROOT / 'assets/source/scenarios/bedroom.glb'
OUT = ROOT / 'docs/pietra-bedroom/evidence/blender'

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(GLB))

scene = bpy.context.scene
view_layer = bpy.context.view_layer

# --- identical render setup to render_evidence.py --------------------------
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 960
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.film_transparent = False
# match the Eevee settings saved in bedroom.blend (screen-space raytracing on
# for the mirror/glossy floor bounce, 2048 shadow pool, 0.5 shadow resolution)
scene.eevee.use_raytracing = True
scene.eevee.ray_tracing_method = 'SCREEN'
scene.eevee.shadow_pool_size = '2048'
scene.eevee.shadow_resolution_scale = 0.5
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = 0.0
scene.view_settings.gamma = 1.0

# world: same soft morning ambient as the source blend
world = bpy.data.worlds.new('World')
world.use_nodes = True
scene.world = world
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs['Color'].default_value = (0.4793201684951782, 0.6038273572921753,
                                    0.7454041838645935, 1.0)
bg.inputs['Strength'].default_value = 0.70

# lights: Sol_Manha (SUN) + Luz_Ceu_Janela (AREA), as saved in bedroom.blend
sun_data = bpy.data.lights.new('Sol_Manha', 'SUN')
sun_data.energy = 5.5
sun_data.color = (1.0, 0.8799999952316284, 0.7200000286102295)
sun_data.angle = 0.03490658476948738
sun_data.use_shadow = True
sun = bpy.data.objects.new('Sol_Manha', sun_data)
sun.location = (-1.0, 4.0, 4.0)
sun.rotation_euler = (-0.9599310755729675, 0.0, -0.2617993950843811)
scene.collection.objects.link(sun)

area_data = bpy.data.lights.new('Luz_Ceu_Janela', 'AREA')
area_data.energy = 450.0
area_data.color = (0.8500000238418579, 0.9200000166893005, 1.0)
area_data.shape = 'RECTANGLE'
area_data.size = 1.399999976158142
area_data.size_y = 1.2000000476837158
area_data.use_shadow = True
area = bpy.data.objects.new('Luz_Ceu_Janela', area_data)
area.location = (-1.0, 2.450000047683716, 1.600000023841858)
area.rotation_euler = (-1.5707963705062866, 0.0, 0.0)
scene.collection.objects.link(area)

# temporary camera
cam_data = bpy.data.cameras.new('EvidenceCam')
cam = bpy.data.objects.new('EvidenceCam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.clip_start = 0.03
cam_data.clip_end = 100.0

TMP = Path(tempfile.mkdtemp(prefix='bedroom-glb-render-'))


def look_at(loc, target, lens=15.0, ortho_scale=None):
    cam.location = loc
    direction = Vector(target) - Vector(loc)
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    if ortho_scale is not None:
        cam_data.type = 'ORTHO'
        cam_data.ortho_scale = ortho_scale
    else:
        cam_data.type = 'PERSP'
        cam_data.lens = lens


def render(name):
    scene.render.filepath = str(TMP / name)
    bpy.ops.render.render(write_still=True)
    print('RENDERED_GLB', name)


def set_vis(names, visible):
    for n in names:
        o = bpy.data.objects.get(n)
        if o:
            o.hide_render = not visible


# --- full room from four corners at eye height 1.6 m ----------------------
look_at((2.06, -2.30, 1.60), (-0.80, 1.25, 1.02), lens=15.0)
render('room_corner_SE.png')
look_at((-2.06, -2.32, 1.60), (0.75, 1.25, 1.02), lens=15.0)
render('room_corner_SW.png')
look_at((-2.06, 2.22, 1.60), (0.80, -1.25, 1.00), lens=15.0)
render('room_corner_NW.png')
look_at((2.06, 2.18, 1.60), (-0.80, -1.30, 1.00), lens=15.0)
render('room_corner_NE.png')

# --- top-down plan ---------------------------------------------------------
HIDE_TOP = ['Teto', 'Ventilador_Corpo', 'Ventilador_Pas',
            'Ventilador_Lampada', 'Ventilador_Cordinha']
set_vis(HIDE_TOP, False)
look_at((0.0, 0.0, 8.0), (0.0, 0.0, 0.0), ortho_scale=7.2)
render('room_top_down.png')
set_vis(HIDE_TOP, True)

# --- openables closed / open (same poses as render_evidence.py) -----------
OPENABLES = [
    ('Criado_Mudo_Gaveta', (0.98, -1.02, 1.10), (0.30, -2.02, 0.54), 26, 'drawer', (0, 1, 0), 0.34),
    ('Comoda_Gaveta_1', (0.62, 0.62, 1.10), (0.55, 2.02, 0.62), 28, 'drawer', (0, -1, 0), 0.41),
    ('Comoda_Gaveta_2', (0.62, 0.72, 0.95), (0.55, 2.02, 0.31), 28, 'drawer', (0, -1, 0), 0.41),
    ('Escrivaninha_Gaveta_1', (-0.85, 0.72, 1.10), (-1.51, 1.80, 0.60), 26, 'drawer', (0, -1, 0), 0.57),
    ('Escrivaninha_Gaveta_2', (-0.85, 0.72, 0.98), (-1.51, 1.80, 0.39), 26, 'drawer', (0, -1, 0), 0.57),
    ('Escrivaninha_Gaveta_3', (-0.85, 0.72, 0.85), (-1.51, 1.80, 0.17), 26, 'drawer', (0, -1, 0), 0.57),
    ('Guarda_Roupa_Gaveta', (-0.55, 0.55, 1.02), (-0.85, -1.95, 0.18), 26, 'drawer', (0, 1, 0), 0.52),
    ('Guarda_Roupa_Porta_Esq', (-1.05, 0.65, 1.40), (-1.10, -1.92, 1.08), 24, 'door', (0, 0, 1), math.radians(95)),
    ('Guarda_Roupa_Porta_Dir', (-0.55, 0.65, 1.40), (-0.60, -1.92, 1.08), 24, 'door', (0, 0, 1), math.radians(-95)),
]

for name, cam_loc, target, lens, kind, axis, amount in OPENABLES:
    o = bpy.data.objects[name]
    o.rotation_mode = 'XYZ'  # glTF importer defaults to quaternion
    look_at(cam_loc, target, lens=lens)
    o.rotation_euler = (0, 0, 0)
    o.hide_render = False
    render(f'openable_{name}_closed.png')
    if kind == 'drawer':
        o.location = o.location + Vector(axis) * amount
    else:
        o.rotation_euler = (0, 0, amount)
    view_layer.update()
    render(f'openable_{name}_open.png')
    if kind == 'drawer':
        o.location = o.location - Vector(axis) * amount
    else:
        o.rotation_euler = (0, 0, 0)
    view_layer.update()

print('GLB_RENDER_DIR', TMP)
# side-by-side comparisons + metrics (system python3 has Pillow; scrub Blender's
# Python env so the system interpreter does not pick up Blender's modules)
env = {k: v for k, v in os.environ.items()
       if k not in ('PYTHONHOME', 'PYTHONPATH', 'LD_LIBRARY_PATH')}
res = subprocess.run([shutil.which('python3') or '/usr/bin/python3',
                      str(HERE / 'compare_evidence.py'), str(TMP), str(OUT)],
                     check=False, env=env)
print('COMPARE_EXIT', res.returncode)
shutil.rmtree(TMP, ignore_errors=True)
print('DONE')
