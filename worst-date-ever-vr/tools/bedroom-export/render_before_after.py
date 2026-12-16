"""Render BEFORE (pre-upgrade GLB) and AFTER (upgraded exported GLB) room
corners + plan with identical world, lights, cameras and Eevee settings.

Run with:
  blender -b --python tools/bedroom-export/render_before_after.py
Then:
  python3 tools/bedroom-export/compose_before_after.py

tools/bedroom-export/bedroom_pre_upgrade.glb is the exact 3,453,436-byte
staging GLB described in MAPPING.md (regenerated from bedroom_pre_upgrade.blend
with BEDROOM_NO_FABRIC_PBR=1).
"""
import bpy
from pathlib import Path
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BEFORE_GLB = HERE / 'bedroom_pre_upgrade.glb'
AFTER_GLB = ROOT / 'assets/source/scenarios/bedroom.glb'
OUT = ROOT / 'docs/pietra-bedroom/evidence/assets/before_after'
OUT.mkdir(parents=True, exist_ok=True)


def render_glb_views(glb_path, prefix):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 960
    scene.render.resolution_y = 720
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
    bg.inputs['Color'].default_value = (0.4793201684951782, 0.6038273572921753,
                                        0.7454041838645935, 1.0)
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
    cd = bpy.data.cameras.new('CompareCam')
    cam = bpy.data.objects.new('CompareCam', cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cd.clip_start = 0.03
    cd.clip_end = 100

    def look_at(loc, target, lens=15.0, ortho_scale=None):
        cam.location = loc
        cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        if ortho_scale is not None:
            cd.type = 'ORTHO'
            cd.ortho_scale = ortho_scale
        else:
            cd.type = 'PERSP'
            cd.lens = lens

    def render(name):
        scene.render.filepath = str(OUT / name)
        bpy.ops.render.render(write_still=True)
        print('RENDERED', name)

    look_at((2.06, -2.30, 1.60), (-0.80, 1.25, 1.02), lens=15.0)
    render(f'{prefix}_room_corner_SE.png')
    look_at((-2.06, -2.32, 1.60), (0.75, 1.25, 1.02), lens=15.0)
    render(f'{prefix}_room_corner_SW.png')
    look_at((-2.06, 2.22, 1.60), (0.80, -1.25, 1.00), lens=15.0)
    render(f'{prefix}_room_corner_NW.png')
    look_at((2.06, 2.18, 1.60), (-0.80, -1.30, 1.00), lens=15.0)
    render(f'{prefix}_room_corner_NE.png')
    for n in ['Teto', 'Ventilador_Corpo', 'Ventilador_Pas', 'Ventilador_Lampada', 'Ventilador_Cordinha']:
        o = bpy.data.objects.get(n)
        if o:
            o.hide_render = True
    look_at((0.0, 0.0, 8.0), (0.0, 0.0, 0.0), ortho_scale=7.2)
    render(f'{prefix}_room_top_down.png')


render_glb_views(BEFORE_GLB, 'before')
render_glb_views(AFTER_GLB, 'after')
print('BEFORE_AFTER_DONE')
