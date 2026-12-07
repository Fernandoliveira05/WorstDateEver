"""Render a dating-app portrait (460x492) of a source character.

blender --factory-startup -b assets/source/characters/paty-suavizada.blend \
  --python tools/asset-swap/render_portrait.py -- public/assets/bedroom/Characters/Bia-Portrait.png 0.741,0.549,0.612

Frames head and torso from the front on a flat card colour, Eevee with the
file's own colour management, like the existing *-Portrait.png cards.
"""
import math
import sys

import bpy
from mathutils import Vector

out, colour = sys.argv[sys.argv.index('--') + 1:][:2]
colour = [float(c) for c in colour.split(',')]
# Some teammate .blend files are saved with a movie output format (FFMPEG);
# Blender 5.x then restricts the image-format enum and refuses to switch back
# to PNG. Render into a fresh scene with the default still-image settings.
src_scene = bpy.context.scene
scene = bpy.data.scenes.new('PortraitScene')
bpy.context.window.scene = scene
for obj in list(src_scene.objects):
    scene.collection.objects.link(obj)
for obj in list(scene.objects):
    if obj.type == 'MESH' and max(obj.dimensions) >= 20:
        obj.hide_render = True
parts = [obj for obj in scene.objects if obj.type in {'MESH', 'CURVE'} and not obj.hide_render and obj.visible_get()]
points = [obj.matrix_world @ Vector(corner) for obj in parts for corner in obj.bound_box]
low = Vector([min(p[i] for p in points) for i in range(3)])
high = Vector([max(p[i] for p in points) for i in range(3)])
height = high.z - low.z
focus = Vector(((low.x + high.x) / 2, (low.y + high.y) / 2, low.z + height * .74))
camera = bpy.data.objects.new('PortraitCam', bpy.data.cameras.new('PortraitCam'))
scene.collection.objects.link(camera)
camera.data.lens = 70
distance = height * 1.55
camera.location = focus + Vector((0, -distance, height * .04))
camera.rotation_euler = (math.radians(90 - 1.5), 0, 0)
scene.camera = camera
key = bpy.data.objects.new('Key', bpy.data.lights.new('Key', 'AREA'))
key.data.energy = 70 * (height / 1.7) ** 2
key.data.size = height
key.location = focus + Vector((-height * .8, -height * 1.2, height * .6))
key.rotation_euler = (math.radians(60), 0, math.radians(-35))
scene.collection.objects.link(key)
world = scene.world or bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
background = next(node for node in world.node_tree.nodes if node.type == 'BACKGROUND')
background.inputs['Color'].default_value = (*colour, 1)
background.inputs["Strength"].default_value = .5
scene.render.film_transparent = True  # the card colour is composited below
scene.render.resolution_x, scene.render.resolution_y = 460, 492
scene.render.resolution_percentage = 100
scene.render.engine = 'BLENDER_EEVEE'
scene.view_settings.view_transform = 'Standard'
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
# Flatten onto the card colour, given in display (sRGB) values.
import numpy as np
image = bpy.data.images.load(out)
pixels = np.array(image.pixels[:], dtype=np.float32).reshape(-1, 4)
card = np.array(colour, dtype=np.float32)
pixels[:, :3] = pixels[:, :3] * pixels[:, 3:4] + card * (1 - pixels[:, 3:4])
pixels[:, 3] = 1
image.pixels = pixels.ravel()
image.filepath_raw = out
image.file_format = 'PNG'
image.save()
