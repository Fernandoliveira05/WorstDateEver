import bpy
import math
import os
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MODELS = ['PlayerWoman', 'PlayerMan', 'JacketWoman', 'JacketMan', 'FormalMan', 'FormalWoman']
CHAR_DIR = os.path.join(ROOT, 'public', 'assets', 'bedroom', 'Characters')
OUT_DIR = os.path.join(ROOT, 'assets', 'generated', 'background-npcs')
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.materials,
                       bpy.data.cameras, bpy.data.lights):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)


def look_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def import_model(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    objects = [obj for obj in bpy.context.scene.objects if obj not in before]
    for obj in objects:
        world_matrix = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = world_matrix
    return objects


def bounds(objects):
    points = []
    for obj in objects:
        if obj.type != 'MESH' or not obj.visible_get():
            continue
        points.extend(obj.matrix_world @ Vector(corner) for corner in obj.bound_box)
    if not points:
        return Vector((-0.5, 0, -0.5)), Vector((0.5, 1.8, 0.5))
    lo = Vector((min(p.x for p in points), min(p.y for p in points), min(p.z for p in points)))
    hi = Vector((max(p.x for p in points), max(p.y for p in points), max(p.z for p in points)))
    return lo, hi


def setup_render():
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 512
    scene.render.resolution_y = 700
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.film_transparent = True
    scene.render.image_settings.color_depth = '8'
    scene.world.color = (0.03, 0.02, 0.04)

    camera_data = bpy.data.cameras.new('NPC Preview Camera')
    camera = bpy.data.objects.new('NPC Preview Camera', camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera_data.type = 'ORTHO'

    for name, energy, size, location in [
        ('Key', 850, 4.0, (-3.5, 4.5, 4.5)),
        ('Fill', 500, 3.0, (3.5, 3.0, 3.0)),
        ('Rim', 700, 3.0, (0, 4.0, -4.0)),
    ]:
        data = bpy.data.lights.new(name, type='AREA')
        data.energy = energy
        data.shape = 'DISK'
        data.size = size
        light = bpy.data.objects.new(name, data)
        scene.collection.objects.link(light)
        light.location = location
        look_at(light, (0, 0, 0.9))


def force_visible_materials(objects):
    palette = {
        'head': (0.63, 0.34, 0.22, 1),
        'feet': (0.05, 0.05, 0.06, 1),
        'legs': (0.12, 0.16, 0.24, 1),
        'body': (0.24, 0.30, 0.38, 1),
    }
    for obj in objects:
        if obj.type != 'MESH':
            continue
        key = next((part for part in palette if part in obj.name.lower()), 'body')
        mat = bpy.data.materials.new(obj.name + ' preview material')
        mat.diffuse_color = palette[key]
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        nodes.clear()
        emission = nodes.new('ShaderNodeEmission')
        emission.inputs['Color'].default_value = palette[key]
        emission.inputs['Strength'].default_value = .8
        output = nodes.new('ShaderNodeOutputMaterial')
        links.new(emission.outputs['Emission'], output.inputs['Surface'])
        obj.data.materials.clear()
        obj.data.materials.append(mat)


def render_one(name):
    clear_scene()
    setup_render()
    objects = import_model(os.path.join(CHAR_DIR, name + '.glb'))
    print('OBJECTS', name, [(obj.name, obj.type, obj.hide_render, obj.visible_get()) for obj in objects])
    # Keep the materials embedded in the game's GLB assets.
    lo, hi = bounds(objects)
    print('BOUNDS', name, tuple(lo), tuple(hi))
    center = (lo + hi) / 2
    for obj in objects:
        obj.location.x -= center.x
        obj.location.y -= lo.y
        obj.location.z -= center.z
    lo, hi = bounds(objects)
    height = hi.y - lo.y
    width = max(hi.x - lo.x, hi.z - lo.z)
    camera = bpy.context.scene.camera
    camera.location = (0, -max(width, height) * 3.0, height * 0.52)
    camera.data.ortho_scale = max(height * 1.14, width * 1.45)
    look_at(camera, (0, 0, height * 0.53))
    print('CAMERA', tuple(camera.location), camera.data.ortho_scale)
    bpy.context.scene.render.filepath = os.path.join(OUT_DIR, name + '.png')
    bpy.ops.render.render(write_still=True)


for model in MODELS:
    render_one(model)

