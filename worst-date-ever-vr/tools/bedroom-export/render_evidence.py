"""Render evidence images of the cleaned bedroom with Blender Eevee (960x720).

Run with:
  blender -b assets/source/scenarios/bedroom.blend --python tools/bedroom-export/render_evidence.py

Outputs into docs/pietra-bedroom/evidence/blender/:
  room_corner_{SE,SW,NW,NE}.png   full room from 4 corners at eye height 1.6 m
  room_top_down.png               orthographic plan (ceiling/fan hidden)
  openable_<name>_closed.png / _open.png  for the 9 openables
Open pose is applied in memory only; the blend is never saved here.
"""
import bpy
import math
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'docs/pietra-bedroom/evidence/blender'
OUT.mkdir(parents=True, exist_ok=True)

scene = bpy.context.scene
view_layer = bpy.context.view_layer
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 960
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.film_transparent = False

# temporary camera
cam_data = bpy.data.cameras.new('EvidenceCam')
cam = bpy.data.objects.new('EvidenceCam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.clip_start = 0.03
cam_data.clip_end = 100.0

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
    scene.render.filepath = str(OUT / name)
    bpy.ops.render.render(write_still=True)
    print('RENDERED', name)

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
HIDE_TOP = ['Teto', 'Exterior_Ceu', 'Ventilador_Corpo', 'Ventilador_Pas',
            'Ventilador_Lampada', 'Ventilador_Cordinha',
            'Camera_Acordar', 'Camera_Visao_Geral']
set_vis(HIDE_TOP, False)
look_at((0.0, 0.0, 8.0), (0.0, 0.0, 0.0), ortho_scale=7.2)
render('room_top_down.png')
set_vis(HIDE_TOP, True)

# --- openables closed / open ----------------------------------------------
OPENABLES = [
    # name, closed camera, target, lens, kind, axis (Blender world), amount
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
    look_at(cam_loc, target, lens=lens)
    # closed
    o.rotation_euler = (0, 0, 0)
    o.hide_render = False
    render(f'openable_{name}_closed.png')
    # open
    if kind == 'drawer':
        o.location = o.location + Vector(axis) * amount
    else:
        o.rotation_euler = (0, 0, amount)
    view_layer.update()
    render(f'openable_{name}_open.png')
    # restore
    if kind == 'drawer':
        o.location = o.location - Vector(axis) * amount
    else:
        o.rotation_euler = (0, 0, 0)
    view_layer.update()

print('DONE')
