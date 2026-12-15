"""Numeric clip checks on an EXPORTED (decoded) Roxo.glb — the VQA-A metric set.

Run:
  node tools/blender/roxo-qa/decode-glb.mjs public/assets/bedroom/Characters/Roxo.glb /tmp/Roxo.dec.glb
  blender -b --factory-startup --python tools/blender/roxo-qa/clip_metrics.py -- /tmp/Roxo.dec.glb out.json [Clip,Clip]

Per clip, sampled every frame at 24 fps on the shipped scale (z up, faces -Y):
  floor_cm      lowest skinned vertex (penetration if < -1 cm)
  slide_cm      worst horizontal drift of a planted ankle (Foot head z <= 0.135 m)
                over a contiguous planted run (VQA-A definition; limit 3 cm)
  pop_deg       worst per-frame world-rotation change of any body bone (fingers
                and end bones excluded; limit 25 deg/frame) + count of events
  head_mm       deepest hand/forearm sample point inside the head's skin box
  seat          first/last frame hip-joint height, knee spread, ankle spread
  idle_cm       max joint distance between the clip's first/last frame and Idle f0
"""
import bpy
import sys
import json
import math
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
GLB, OUT = argv[0], argv[1]
ONLY = set(argv[2].split(',')) if len(argv) > 2 and argv[2] else None

CLIPS = [
    'Seated_Disgust', 'Stand_Up_From_Floor', 'Sit_Down_To_Floor', 'Stand_Disgust_Leave',
    'Seated_Wave', 'Seated_CrossArms', 'Seated_Pain_Head', 'Seated_Point', 'Seated_Dizzy',
    'Seated_CheckPhone', 'GetUp_From_Back', 'GetUp_From_Front', 'Seated_Laugh',
    'Seated_Shrug', 'Seated_LookAway', 'Seated_LeanBack', 'Seated_Idle_Shift',
    'Stand_Dizzy', 'Stand_StepBack', 'Idle',
]
POP_LIMIT = 25.0
PLANT_Z = 0.135
SKIP = ('Thumb', 'Middle', 'Index', 'Pinky', 'Head_end', 'Face', 'Eye', 'Jaw', 'Brow', 'Lid')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24
bpy.ops.import_scene.gltf(filepath=GLB)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH' and o.find_armature() == rig)

# Head skin box in Head-bone space (dominant-weight vertices, rest pose).
if rig.animation_data:
    rig.animation_data.action = None
for pb in rig.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()
gnames = [g.name for g in mesh.vertex_groups]
head_pts = []
for v in mesh.data.vertices:
    if v.groups:
        g = max(v.groups, key=lambda x: x.weight)
        if gnames[g.group] == 'Head':
            head_pts.append(mesh.matrix_world @ v.co)
head_inv = (rig.matrix_world @ rig.data.bones['Head'].matrix_local).inverted()
loc = np.array([tuple(head_inv @ p) for p in head_pts])
# Shrink the box 15 % toward its centre: the afro's outer shell is hair, a
# hand resting on the hair surface is contact, not intrusion.
c, half = (loc.min(0) + loc.max(0)) / 2, (loc.max(0) - loc.min(0)) / 2 * 0.85
HEAD_MIN, HEAD_MAX = c - half, c + half

BODY = [pb.name for pb in rig.pose.bones if not any(s in pb.name for s in SKIP)]
LIMB_PTS = []
for s in ('L', 'R'):
    lo = rig.data.bones['LowerArm.' + s].length
    LIMB_PTS += [('LowerArm.' + s, (0, lo * t, 0)) for t in (0.5, 1.0)]
    LIMB_PTS += [('Wrist.' + s, p) for p in ((0, 0.04, 0), (0, 0.08, 0), (0, 0.12, 0), (0.045, 0.08, 0), (-0.045, 0.08, 0))]


def sample(action):
    rig.animation_data_create()
    rig.animation_data.action = action
    try:
        rig.animation_data.action_slot = action.slots[0]
    except Exception:
        pass
    f0, f1 = int(round(action.frame_range[0])), int(round(action.frame_range[1]))
    frames = []
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        mobj = mesh.evaluated_get(dg)
        n = len(mobj.data.vertices)
        arr = np.empty(n * 3, dtype=np.float32)
        mobj.data.vertices.foreach_get('co', arr)
        arr = arr.reshape(n, 3) @ np.array(mobj.matrix_world)[:3, :3].T + np.array(mobj.matrix_world)[:3, 3]
        W = {pb.name: rig.matrix_world @ pb.matrix for pb in rig.pose.bones}
        hinv = W['Head'].inverted()
        depth = 0.0
        for bone, p in LIMB_PTS:
            l = np.array(hinv @ (W[bone] @ Vector(p)))
            if np.all(l >= HEAD_MIN) and np.all(l <= HEAD_MAX):
                depth = max(depth, float(min((l - HEAD_MIN).min(), (HEAD_MAX - l).min())))
        frames.append({'f': f, 'low': float(arr[:, 2].min()),
                       'pos': {b: tuple(W[b].translation) for b in W},
                       'rot': {b: W[b].to_quaternion() for b in BODY},
                       'head_mm': depth * 1000})
    return frames


def qang(a, b):
    return math.degrees(2 * math.acos(min(1.0, abs(a.dot(b)))))


def slide(frames, side):
    worst, run = 0.0, []
    for fr in frames + [None]:
        p = fr['pos']['Foot.' + side] if fr else None
        if p and p[2] <= PLANT_Z:
            run.append(p)
            continue
        if len(run) >= 2:
            worst = max(worst, max(math.hypot(q[0] - run[0][0], q[1] - run[0][1]) for q in run))
        run = []
    return worst


def seat(fr):
    p = fr['pos']
    hip = (p['UpperLeg.L'][2] + p['UpperLeg.R'][2]) / 2
    return {'hip_z': round(hip, 3),
            'knee_dx': round(p['LowerLeg.L'][0] - p['LowerLeg.R'][0], 3),
            'knee_z': round((p['LowerLeg.L'][2] + p['LowerLeg.R'][2]) / 2, 3),
            'ankle_dx': round(p['Foot.L'][0] - p['Foot.R'][0], 3),
            'ankle_y': round((p['Foot.L'][1] + p['Foot.R'][1]) / 2, 3),
            'wrist_z': [round(p['Wrist.L'][2], 3), round(p['Wrist.R'][2], 3)],
            'head': [round(v, 3) for v in p['Head']]}


def joint_gap(a, b):
    return max(math.dist(a['pos'][k], b['pos'][k]) for k in BODY)


out = {'glb': GLB, 'clips': {}}
idle0 = None
for name in ['Idle'] + [c for c in CLIPS if c != 'Idle']:
    if ONLY and name not in ONLY and name != 'Idle':
        continue
    act = bpy.data.actions.get(name)
    if act is None:
        print('MISSING', name)
        continue
    fr = sample(act)
    if name == 'Idle':
        idle0 = fr[0]
    pops = []
    for i in range(1, len(fr)):
        for b in BODY:
            d = qang(fr[i - 1]['rot'][b], fr[i]['rot'][b])
            pops.append((d, b, fr[i]['f']))
    worst = max(pops) if pops else (0, None, None)
    events = sorted({(f, b) for d, b, f in pops if d > POP_LIMIT})
    low = min(fr, key=lambda x: x['low'])
    hm = max(fr, key=lambda x: x['head_mm'])
    out['clips'][name] = {
        'frames': len(fr), 'seconds': round((len(fr) - 1) / 24, 3),
        'floor_cm': round(low['low'] * 100, 2), 'floor_frame': low['f'],
        'slide_cm': {s: round(slide(fr, s) * 100, 1) for s in ('L', 'R')},
        'pop_deg': round(worst[0], 1), 'pop_bone': worst[1], 'pop_frame': worst[2],
        'pop_events': len(events), 'pop_frames': sorted({f for f, b in events}),
        'pop_top': [(round(d, 1), b, f) for d, b, f in sorted(pops, reverse=True)[:8]],
        'head_mm': round(hm['head_mm'], 1), 'head_frames': sum(1 for x in fr if x['head_mm'] > 0),
        'first': seat(fr[0]), 'last': seat(fr[-1]),
        'idle_first_cm': round(joint_gap(fr[0], idle0) * 100, 1),
        'idle_last_cm': round(joint_gap(fr[-1], idle0) * 100, 1),
        'wrist_z_range': [round(min(x['pos']['Wrist.R'][2] for x in fr), 3), round(max(x['pos']['Wrist.R'][2] for x in fr), 3),
                          round(min(x['pos']['Wrist.L'][2] for x in fr), 3), round(max(x['pos']['Wrist.L'][2] for x in fr), 3)],
    }
    m = out['clips'][name]
    print('%-20s f%-3d floor %6.2fcm  slide L%5.1f R%5.1f  pop %5.1f (%s f%s, %d ev)  head %5.1fmm  idle %4.1f/%4.1f' % (
        name, m['frames'], m['floor_cm'], m['slide_cm']['L'], m['slide_cm']['R'], m['pop_deg'], m['pop_bone'],
        m['pop_frame'], m['pop_events'], m['head_mm'], m['idle_first_cm'], m['idle_last_cm']), flush=True)

with open(OUT, 'w') as fh:
    json.dump(out, fh, indent=1)
