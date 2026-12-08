"""Render an exported character GLB in each of its clips (skinning check).

blender --factory-startup -b --python tools/asset-swap/render_character_poses.py -- \
  public/assets/bedroom/Characters/Bia.glb /tmp/bia-poses.png

One row: rest pose plus a mid-clip frame of every action, front and side
(Workbench, vertex colours), tiled into a single PNG.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

model, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=model)
scene = bpy.context.scene
rig = next(obj for obj in scene.objects if obj.type == 'ARMATURE')
meshes = [obj for obj in scene.objects if obj.type == 'MESH']
actions = sorted(bpy.data.actions, key=lambda action: action.name)
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.color_type = 'VERTEX'
scene.display.shading.light = 'STUDIO'
scene.render.resolution_x, scene.render.resolution_y = 260, 380
scene.render.film_transparent = False
camera = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.type = 'ORTHO'

def bounds():
    depsgraph = bpy.context.evaluated_depsgraph_get()
    points = []
    for obj in meshes:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        points += [obj.matrix_world @ v.co for v in mesh.vertices]
        evaluated.to_mesh_clear()
    low = Vector([min(p[i] for p in points) for i in range(3)])
    high = Vector([max(p[i] for p in points) for i in range(3)])
    return low, high

frames = []
tmp = Path(bpy.app.tempdir)
for index, action in enumerate([None] + actions):
    rig.animation_data_create()
    rig.animation_data.action = action
    if action:
        start, end = action.frame_range
        scene.frame_set(int(start + (end - start) * .5))
    else:
        for bone in rig.pose.bones:
            bone.matrix_basis.identity()
        scene.frame_set(0)
    low, high = bounds()
    centre = (low + high) / 2
    size = max(high - low) * 1.08
    camera.data.ortho_scale = size
    for view, angle in enumerate((0, math.pi / 2)):
        camera.location = centre + Vector((math.sin(angle) * 6, -math.cos(angle) * 6, 0))
        camera.rotation_euler = (math.pi / 2, 0, angle)
        path = tmp / f'pose-{index}-{view}.png'
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        frames.append((action.name if action else 'rest', view, path))

columns = len(frames)
sheet = bpy.data.images.new('sheet', 260 * columns, 380 + 0)
import numpy as np
canvas = np.zeros((380, 260 * columns, 4), dtype=np.float32)
for column, (_, _, path) in enumerate(frames):
    image = bpy.data.images.load(str(path))
    pixels = np.array(image.pixels[:], dtype=np.float32).reshape(380, 260, 4)
    canvas[:, column * 260:(column + 1) * 260] = pixels
sheet.pixels = canvas.ravel()
sheet.filepath_raw = out
sheet.file_format = 'PNG'
sheet.save()
print('POSES', [name for name, view, _ in frames if view == 0], '->', out)
