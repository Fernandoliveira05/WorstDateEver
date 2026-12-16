"""Render cutaway evidence of every drawer carcass cavity from the exported
bedroom GLB: (a) hollow cavity revealed by a section cut through the carcass
mid-plane with drawers hidden, (b) intact carcass with drawers pulled open.

Run with:
  blender -b --python tools/bedroom-export/render_cavities.py

Outputs into docs/pietra-bedroom/evidence/assets/cavities/.
"""
import bpy
import math
from pathlib import Path
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
GLB = ROOT / 'assets/source/scenarios/bedroom.glb'
OUT = ROOT / 'docs/pietra-bedroom/evidence/assets/cavities'
OUT.mkdir(parents=True, exist_ok=True)

# name: carcass node, drawer nodes, cut plane x (remove x < cut_x), slide axis/distance
SPECS = [
    dict(name='Criado_Mudo', carcass='Criado_Mudo', drawers=['Criado_Mudo_Gaveta'],
         cut_x=0.30, slide=(0, 1, 0), amount=0.19,
         cam_hollow=((-0.38, -1.15, 0.72), (0.32, -2.20, 0.48), 48),
         cam_open=((0.95, -1.05, 0.92), (0.30, -2.02, 0.50), 42)),
    dict(name='Comoda', carcass='Comoda', drawers=['Comoda_Gaveta_1', 'Comoda_Gaveta_2'],
         cut_x=0.55, slide=(0, -1, 0), amount=0.24,
         cam_hollow=((-0.20, 1.05, 0.82), (0.60, 2.25, 0.42), 45),
         cam_open=((1.42, 0.95, 0.90), (0.55, 2.00, 0.44), 40)),
    dict(name='Escrivaninha', carcass='Escrivaninha', drawers=[
             'Escrivaninha_Gaveta_1', 'Escrivaninha_Gaveta_2', 'Escrivaninha_Gaveta_3'],
         cut_x=-1.51, slide=(0, -1, 0), amount=0.31,
         cam_hollow=((-2.15, 1.10, 0.86), (-1.48, 2.15, 0.38), 46),
         cam_open=((-0.10, 1.05, 0.85), (-1.51, 1.96, 0.38), 42)),
    dict(name='Guarda_Roupa', carcass='Guarda_Roupa', drawers=['Guarda_Roupa_Gaveta'],
         cut_x=-0.85, slide=(0, 1, 0), amount=0.28,
         cam_hollow=((-1.65, -1.00, 0.42), (-0.70, -2.15, 0.09), 48),
         cam_open=((-1.55, -0.45, 0.52), (-0.80, -1.95, 0.10), 34)),
]


def setup_scene(with_floor=True):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(GLB))
    scene = bpy.context.scene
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
    world = bpy.data.worlds.new('StudioWorld')
    world.use_nodes = True
    scene.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.50, 0.52, 0.56, 1.0)
    bg.inputs['Strength'].default_value = 0.8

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

    area('Key', (1.2, 1.6, 2.4), (math.radians(-35), 0, math.radians(145)), 500, 2.2, (1.0, 0.97, 0.92))
    area('Fill', (-2.0, 1.0, 1.6), (math.radians(-55), 0, math.radians(-120)), 220, 2.0, (0.9, 0.95, 1.0))
    area('Rim', (-0.5, -2.2, 2.2), (math.radians(42), 0, math.radians(-10)), 300, 1.8, (1.0, 1.0, 1.0))

    if with_floor:
        bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, -0.002))
        floor = bpy.context.active_object
        floor.name = 'StudioFloor'
        fm = bpy.data.materials.new('StudioFloorMat')
        fm.use_nodes = True
        bs = next(n for n in fm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        bs.inputs['Base Color'].default_value = (0.62, 0.62, 0.64, 1)
        bs.inputs['Roughness'].default_value = 0.75
        floor.data.materials.append(fm)
    cd = bpy.data.cameras.new('CavCam')
    cam = bpy.data.objects.new('CavCam', cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cd.clip_start = 0.02
    cd.clip_end = 100
    return scene, cam


def render_cam(scene, cam, loc, target, lens, path):
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    print('RENDERED', path.name)


def make_cutter(x0, x1, y0, y1, z0, z1):
    me = bpy.data.meshes.new('Cutter')
    verts = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
             (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new('Cutter', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


for sp in SPECS:
    # --- (a) hollow cutaway ---
    scene, cam = setup_scene()
    keep = {sp['carcass']}
    for o in scene.objects:
        if o.type == 'MESH' and o.name not in keep and o.name != 'StudioFloor':
            o.hide_render = True
    import bmesh
    carc = bpy.data.objects[sp['carcass']]
    # section cut with bisect_plane: remove geometry on x < cut_x and cap cut edges
    bm = bmesh.new()
    bm.from_mesh(carc.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    # mesh data is local to the node origin; plane point in local space
    plane_co = carc.matrix_world.inverted() @ Vector((sp['cut_x'], 0.0, 0.0))
    plane_no = (carc.matrix_world.inverted().to_3x3() @ Vector((1.0, 0.0, 0.0))).normalized()
    res = bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6,
                                 plane_co=plane_co, plane_no=plane_no,
                                 clear_inner=True, clear_outer=False)
    cut_edges = [g for g in res['geom_cut'] if isinstance(g, bmesh.types.BMEdge)]
    if cut_edges:
        try:
            bmesh.ops.holes_fill(bm, edges=cut_edges, sides=0)
        except Exception as exc:
            print('holes_fill skipped', exc)
    bm.normal_update()
    bm.to_mesh(carc.data)
    bm.free()
    carc.data.update()
    loc, target, lens = sp['cam_hollow']
    render_cam(scene, cam, loc, target, lens, OUT / f'{sp["name"]}_hollow_cutaway.png')

    # --- (b) intact carcass with drawers pulled open ---
    scene, cam = setup_scene()
    keep = {sp['carcass']} | set(sp['drawers'])
    for o in scene.objects:
        if o.type == 'MESH' and o.name not in keep and o.name != 'StudioFloor':
            o.hide_render = True
    for dn in sp['drawers']:
        d = bpy.data.objects[dn]
        d.location = d.location + Vector(sp['slide']) * sp['amount']
    if sp['name'] == 'Guarda_Roupa':
        # keep the carcass body from blocking the low plinth view: hide the
        # Guarda_Roupa body is not possible (same mesh), so frame the plinth
        pass
    bpy.context.view_layer.update()
    loc, target, lens = sp['cam_open']
    render_cam(scene, cam, loc, target, lens, OUT / f'{sp["name"]}_drawer_open.png')

print('CAVITIES_DONE')
