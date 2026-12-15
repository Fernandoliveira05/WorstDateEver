"""Render QA frame tiles for Roxo.glb clips (Blender headless, Workbench).

Adapted from the VQA-A review renderer (docs/park-slice/VISUAL-QA.md section 2)
so before/after strips are shot identically.

Run: blender -b --factory-startup --python tools/blender/roxo-qa/render_tiles.py -- \
       <decoded.glb> <tiles_dir> <framing.json> [Clip,Clip] [--all-frames]
then: python3 tools/blender/roxo-qa/compose_sheets.py <tiles_dir> <framing.json> <out_dir>

Two cameras per clip, both at player eye height z=1.20 m and 1.38 m from the
clip's action bounding-box centre:
  front : (cx, cy - 1.38, 1.20) looking at (cx, cy, cz)
  side  : (cx +/- 1.38, cy, 1.20) looking at (cx, cy, cz)
        (+X = character's left for all clips except Seated_Wave &
         Seated_Point, which raise the RIGHT arm and are shot from -X)
Focal length is auto-fitted per clip so the whole action stays in frame.
Tiles are 320x320 PNG; labels are burned in by compose_strips.py.
"""
import bpy
import sys
import os
import json
import math
import time
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
GLB, TILES, FRAMING = argv[0], argv[1], argv[2]
ONLY = set(argv[3].split(',')) if len(argv) > 3 and argv[3] and not argv[3].startswith('--') else None

CLIPS = [
    'GetUp_From_Back', 'GetUp_From_Front', 'Stand_Up_From_Floor', 'Sit_Down_To_Floor',
    'Seated_Disgust', 'Stand_Disgust_Leave', 'Seated_Dizzy', 'Stand_Dizzy',
    'Seated_Pain_Head', 'Seated_Wave', 'Seated_CrossArms', 'Seated_Laugh',
    'Seated_Point', 'Seated_CheckPhone', 'Stand_StepBack',
    'Seated_Shrug', 'Seated_LookAway', 'Seated_LeanBack', 'Seated_Idle_Shift',
]
ALL_FRAME_CLIPS = set(CLIPS) if '--all-frames' in argv else set()
SIDE_FROM_RIGHT = {'Seated_Wave', 'Seated_Point'}   # right-arm gestures
TRACKING = {'GetUp_From_Back', 'GetUp_From_Front'}  # camera tracks frame bbox centre (stays 1.38 m from him)
TILE = 256
DIST = 1.38
EYE_Z = 1.20


def strip_frames(f0, f1):
    span = f1 - f0
    n = 12
    return sorted(set(f0 + round(span * i / n) for i in range(n + 1)))


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24
bpy.ops.import_scene.gltf(filepath=GLB)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH' and o.find_armature() == rig)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not mesh:
        bpy.data.objects.remove(o, do_unlink=True)

# floor plane at z=0
fm = bpy.data.meshes.new('Floor')
fm.from_pydata([(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], [], [(0, 1, 2, 3)])
floor = bpy.data.objects.new('Floor', fm)
fmat = bpy.data.materials.new('FloorMat')
fmat.diffuse_color = (0.30, 0.35, 0.35, 1.0)
fmat.roughness = 0.9
floor.data.materials.append(fmat)
scene.collection.objects.link(floor)

# The park cushion under every seated frame (top 0.16 m, as in-game), so
# a seated pose reads as sitting on it instead of hovering.
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.25, depth=0.16, location=(0, 0, 0.08))
cushion = bpy.context.active_object
cushion.name = 'Cushion'
cmat = bpy.data.materials.new('CushionMat')
cmat.diffuse_color = (0.55, 0.22, 0.22, 1.0)
cushion.data.materials.append(cmat)
SEATED_SET = {'Stand_Up_From_Floor', 'Sit_Down_To_Floor'}

# camera
cam_data = bpy.data.cameras.new('Cam')
cam = bpy.data.objects.new('Cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.type = 'PERSP'
cam_data.sensor_width = 36.0
cam_data.sensor_fit = 'AUTO'
cam_data.clip_start = 0.05
cam_data.clip_end = 100.0

# subtle origin cross lines? keep simple: a brighter 0.4 m square grid seam not needed.

scene.render.engine = 'BLENDER_WORKBENCH'
sh = scene.display.shading
sh.light = 'STUDIO'
sh.color_type = 'MATERIAL'
sh.show_shadows = True
sh.shadow_intensity = 0.35
sh.show_cavity = True
sh.cavity_type = 'BOTH'
sh.show_object_outline = True
sh.object_outline_color = (0.08, 0.08, 0.08)
scene.display.render_aa = '8'
scene.render.resolution_x = TILE
scene.render.resolution_y = TILE
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.view_settings.view_transform = 'Standard'
if scene.world is None:
    scene.world = bpy.data.worlds.new('World')
scene.world.color = (0.62, 0.65, 0.68)


def mesh_verts_at(f):
    scene.frame_set(f)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    mobj = mesh.evaluated_get(dg)
    nv = len(mobj.data.vertices)
    arr = np.empty(nv * 3, dtype=np.float32)
    mobj.data.vertices.foreach_get('co', arr)
    arr = arr.reshape(nv, 3).astype(np.float64)
    mw = np.array(mobj.matrix_world)
    return arr @ mw[:3, :3].T + mw[:3, 3]


framing = {}
t0 = time.time()
for name in (sorted(ONLY) if ONLY else CLIPS):
    if ONLY and name not in ONLY:
        continue
    act = bpy.data.actions.get(name)
    if act is None:
        print('MISSING', name)
        continue
    cushion.hide_render = not (name.startswith('Seated_') or name in SEATED_SET)
    rig.animation_data_create()
    rig.animation_data.action = act
    try:
        rig.animation_data.action_slot = act.slots[0]
    except Exception:
        pass
    f0, f1 = int(round(act.frame_range[0])), int(round(act.frame_range[1]))
    # union bbox + full vertex cloud across all frames (for tight lens fitting)
    lo = np.array([1e9] * 3); hi = np.array([-1e9] * 3)
    cloud = []
    frame_info = {}
    for f in range(f0, f1 + 1):
        w = mesh_verts_at(f)
        flo = w.min(axis=0); fhi = w.max(axis=0)
        lo = np.minimum(lo, flo); hi = np.maximum(hi, fhi)
        cloud.append(w)
        frame_info[f] = {'cloud': w, 'center': (flo + fhi) / 2.0}
    cloud = np.concatenate(cloud, axis=0)
    tracking = name in TRACKING
    center = (lo + hi) / 2.0
    c = Vector(center.tolist())
    frames_strip = strip_frames(f0, f1)
    frames_render = sorted(set(frames_strip) | (set(range(f0, f1 + 1)) if name in ALL_FRAME_CLIPS else set()))
    outdir = os.path.join(TILES, name)
    os.makedirs(outdir, exist_ok=True)
    framing[name] = {'f0': f0, 'f1': f1, 'strip_frames': frames_strip,
                     'all_frames': name in ALL_FRAME_CLIPS,
                     'bbox_min': [round(float(v), 4) for v in lo], 'bbox_max': [round(float(v), 4) for v in hi],
                     'views': {}}
    for view in ('front', 'side'):
        sx = -1.0 if name in SIDE_FROM_RIGHT else 1.0
        # pass 1: choose one lens for the whole clip
        need = 0.0
        poses = {}
        for f in range(f0, f1 + 1):
            fc = frame_info[f]['center']
            cc = Vector(fc.tolist()) if tracking else c
            pos = Vector((cc.x, cc.y - DIST, EYE_Z)) if view == 'front' else Vector((cc.x + sx * DIST, cc.y, EYE_Z))
            direction = (cc - pos).normalized()
            q = direction.to_track_quat('-Z', 'Y')
            Rinv = np.array(q.to_matrix().inverted())
            pc = (frame_info[f]['cloud'] - np.array(pos)) @ Rinv.T
            d = np.maximum(-pc[:, 2], 0.05)
            need = max(need, float(np.max(np.maximum(np.abs(pc[:, 0]) / d, np.abs(pc[:, 1]) / d))))
            poses[f] = (pos, q)
        lens = 0.92 * 18.0 / max(need, 1e-6)
        lens = max(7.5, min(lens, 55.0))
        cam.data.lens = lens
        fov_deg = 2.0 * math.degrees(math.atan(18.0 / lens))
        fov_h = 2.0 * math.degrees(math.atan(18.0 / lens))
        p0, q0 = poses[frames_render[0]]
        framing[name]['views'][view] = {
            'camera_pos_first': [round(v, 3) for v in p0], 'tracking': tracking,
            'target_center': [round(v, 3) for v in center],
            'lens_mm': round(lens, 2), 'fov_deg': round(fov_deg, 1),
            'side_from': ('right(-X)' if (view == 'side' and name in SIDE_FROM_RIGHT) else ('left(+X)' if view == 'side' else 'front(-Y)')),
        }
        for f in frames_render:
            pos, q = poses[f]
            cam.location = pos
            cam.rotation_euler = q.to_euler()
            scene.frame_set(f)
            bpy.context.view_layer.update()
            scene.render.filepath = os.path.join(outdir, '%s_f%03d.png' % (view, f))
            bpy.ops.render.render(write_still=True)
        print('rendered %s %s: %d frames (lens %.1fmm, fov %.0f deg, tracking=%s)' % (name, view, len(frames_render), lens, fov_deg, tracking), flush=True)
    print('  elapsed %.1fs' % (time.time() - t0), flush=True)

with open(FRAMING, 'w') as fh:
    json.dump(framing, fh, indent=1)
print('DONE', round(time.time() - t0, 1), 's')
