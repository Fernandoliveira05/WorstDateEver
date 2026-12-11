"""Render contact sheets for Roxo's clips.

For each clip: 6 evenly spaced frames from a side view and 3 frames from a
three-quarter view, 512 px per frame, composited into
docs/evidence/roxo-actions/<Clip_Id>.png.

Usage:
  blender -b assets/source/characters/roxo.blend \
      --python tools/blender/render_roxo_clips.py -- [ClipA ClipB ...]
"""
import bpy
import os
import sys
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import roxo_clips  # noqa: E402
import roxo_common as rcc  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(ROOT, 'docs', 'evidence', 'roxo-actions')
TMP_DIR = '/tmp/roxo-render'

SIDE_FRAMES = 6
QUARTER_FRAMES = 3
FRAME_PX = 512

# One-arm gestures made with the right hand are shot from the right side;
# from the default left side the arm is hidden behind the body and the afro.
RIGHT_SIDE_CLIPS = {'Seated_Wave'}

# Clips that travel along the floor are framed over all rendered frames.
WHOLE_PATH_CLIPS = {'GetUp_From_Back', 'GetUp_From_Front'}

STANDING_CLIPS = {
    'Stand_Up_From_Floor', 'Sit_Down_To_Floor', 'GetUp_From_Back',
    'GetUp_From_Front', 'Stand_Dizzy', 'Stand_StepBack', 'Stand_Disgust_Leave',
}


def mesh_bounds(mesh):
    """World bbox of the deformed mesh at the current frame."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    obj = mesh.evaluated_get(depsgraph)
    mn = Vector((1e9,) * 3)
    mx = Vector((-1e9,) * 3)
    for v in obj.data.vertices:
        w = mesh.matrix_world @ v.co
        mn.x = min(mn.x, w.x)
        mn.y = min(mn.y, w.y)
        mn.z = min(mn.z, w.z)
        mx.x = max(mx.x, w.x)
        mx.y = max(mx.y, w.y)
        mx.z = max(mx.z, w.z)
    return (mn + mx) / 2, (mx - mn)


def aim_camera(cam, target, direction, ortho_scale):
    cam.location = target + direction
    d = (target - cam.location).normalized()
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    cam.data.ortho_scale = ortho_scale


def build_render_scene(rig, mesh, ground_z):
    for o in list(bpy.data.objects):
        if o.type in ('MESH', 'ARMATURE') and o not in (rig, mesh):
            bpy.data.objects.remove(o, do_unlink=True)

    scene = bpy.data.scenes.new('RenderScene')
    bpy.context.window.scene = scene
    for o in (rig, mesh):
        if o.name not in [c.name for c in scene.collection.objects]:
            scene.collection.objects.link(o)

    # Ground reference plane.
    gm = bpy.data.meshes.new('GroundRef')
    gm.from_pydata([(-4, -4, 0), (4, -4, 0), (4, 4, 0), (-4, 4, 0)], [], [(0, 1, 2, 3)])
    ground = bpy.data.objects.new('GroundRef', gm)
    ground.location = (0, 0, ground_z)
    mat = bpy.data.materials.new('GroundMat')
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.20, 0.24, 0.24, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.9
    ground.data.materials.append(mat)
    scene.collection.objects.link(ground)

    cam_data = bpy.data.cameras.new('Cam')
    cam = bpy.data.objects.new('Cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.type = 'ORTHO'

    sun = bpy.data.lights.new('Sun', type='SUN')
    sun.energy = 2.8
    sun_obj = bpy.data.objects.new('Sun', sun)
    scene.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (1.15, 0.35, 0.6)

    fill = bpy.data.lights.new('Fill', type='SUN')
    fill.energy = 0.9
    fill_obj = bpy.data.objects.new('Fill', fill)
    scene.collection.objects.link(fill_obj)
    fill_obj.rotation_euler = (-0.7, -0.6, 0.2)

    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = FRAME_PX
    scene.render.resolution_y = FRAME_PX
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = 'PNG'
    scene.world = bpy.data.worlds.new('World')
    scene.world.color = (0.55, 0.58, 0.60)
    return scene, cam


def render_clip(rig, mesh, scene, cam, name, action):
    os.makedirs(TMP_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)

    rig.animation_data.action = action
    # Framing: use the clip's base pose at its first frame.
    scene.frame_set(int(action.frame_range[0]))
    if name in STANDING_CLIPS:
        roxo_clips.pose_standing(rig)
    else:
        roxo_clips.pose_seated(rig)
    bpy.context.view_layer.update()
    center, size = mesh_bounds(mesh)
    if name in WHOLE_PATH_CLIPS:
        # Frame the whole floor-to-stand path, not just the standing pose.
        lo, hi = center - size / 2, center + size / 2
        a, b = int(action.frame_range[0]), int(action.frame_range[1])
        for i in range(SIDE_FRAMES):
            scene.frame_set(a + round((b - a) * i / (SIDE_FRAMES - 1)))
            bpy.context.view_layer.update()
            c, sz = mesh_bounds(mesh)
            lo = Vector(map(min, lo, c - sz / 2))
            hi = Vector(map(max, hi, c + sz / 2))
        center, size = (lo + hi) / 2, hi - lo

    ortho = max(size.x, size.y, size.z) * 1.4
    eye = Vector((center.x, center.y, center.z + size.z * 0.12))
    side_x = -1.0 if name in RIGHT_SIDE_CLIPS else 1.0
    side_dir = Vector((side_x, 0.02, 0.0)).normalized() * (ortho * 3.0)
    quarter_dir = Vector((0.72, -0.68, 0.30)).normalized() * (ortho * 3.0)

    start, end = int(action.frame_range[0]), int(action.frame_range[1])
    total = max(1, end - start)
    side_frames = [start + round(total * i / (SIDE_FRAMES - 1)) for i in range(SIDE_FRAMES)]
    quarter_frames = [start + round(total * i / (QUARTER_FRAMES - 1)) for i in range(QUARTER_FRAMES)]

    filenames = []
    for view, cam_dir, frames in (('side', side_dir, side_frames), ('quarter', quarter_dir, quarter_frames)):
        for idx, f in enumerate(frames):
            scene.frame_set(f)
            bpy.context.view_layer.update()
            aim_camera(cam, eye, cam_dir, ortho)
            path = os.path.join(TMP_DIR, '%s_%s_%d.png' % (name, view, idx))
            scene.render.filepath = path
            bpy.ops.render.render(write_still=True)
            filenames.append(path)
    return filenames


def composite(name, filenames):
    from PIL import Image
    side = [Image.open(f) for f in filenames[:SIDE_FRAMES]]
    quarter = [Image.open(f) for f in filenames[SIDE_FRAMES:SIDE_FRAMES + QUARTER_FRAMES]]
    w = FRAME_PX
    top = Image.new('RGB', (w * SIDE_FRAMES, w))
    for i, im in enumerate(side):
        top.paste(im, (i * w, 0))
    bottom = Image.new('RGB', (w * SIDE_FRAMES, w))
    for i, im in enumerate(quarter):
        bottom.paste(im, (i * w, 0))
    sheet = Image.new('RGB', (w * SIDE_FRAMES, w * 2))
    sheet.paste(top, (0, 0))
    sheet.paste(bottom, (0, w))
    out = os.path.join(OUT_DIR, name + '.png')
    sheet.save(out)
    return out


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    rig = rcc.find_rig()
    mesh = rcc.find_mesh(rig)
    roxo_clips.rename_rig(rig, mesh)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    roxo_clips.author_all(rig)

    # Ground level = standing rest pose's lowest vertex.
    roxo_clips.pose_standing(rig)
    bpy.context.view_layer.update()
    _, _ = mesh_bounds(mesh)
    rig2 = rcc.find_rig()
    reset_backup = None
    bpy.ops.object.mode_set(mode='OBJECT')

    # Compute standing lowest vertex.
    depsgraph = bpy.context.evaluated_depsgraph_get()
    obj = mesh.evaluated_get(depsgraph)
    ground_z = min((mesh.matrix_world @ v.co).z for v in obj.data.vertices)

    scene, cam = build_render_scene(rig, mesh, ground_z)

    actions = [a for a in bpy.data.actions if a.name != 'Andar1']
    if argv:
        actions = [a for a in actions if a.name in argv]
    for action in sorted(actions, key=lambda a: a.name):
        name = action.name
        filenames = render_clip(rig, mesh, scene, cam, name, action)
        out = composite(name, filenames)
        print('WROTE', out)


if __name__ == '__main__':
    main()
