"""Hand-author Roxo's park-date animation clips (T15).

Reproducible from assets/source/characters/roxo.blend. tools/build-new-characters.py
renames the Portuguese bones to Quaternius names and inserts a weightless Torso
bone, then calls `author_all(rig)` here; the actions are exported as GLB clips
by that same pipeline and finished by tools/normalize-characters.mjs.

World frame of the source rig: up = +Z, forward = -Y, left = +X, right = -X.

Seated clips sit cross-legged on the floor (matching src/date/seat-ik.js
floorSeat): the root is lowered ~0.45 m so the hips rest at ~0.41 m, knees are
splayed out to the sides and the feet tuck forward. The ActionController masks
the upper-body clips to Abdomen+ so the legs stay owned by the seat IK at
runtime; the two full-body seated clips (Dizzy, LeanBack) keep the same
cross-legged leg pose so nothing fights the IK.
"""
import bpy
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from roxo_common import (  # noqa: E402
    Vector, Quaternion, q, compose, reset_pose, find_rig, find_mesh,
    orient_bone_to, joint_world, ik_arm, ik_leg, make_action, linearize,
    keyframe_all, set_bone_world_rot, aim_hand,
    FORWARD, BACK, UP, DOWN, LEFT, RIGHT,
)

# ------------------------------------------------------------------ rename

# Same mapping as tools/build-new-characters.py (it owns the pipeline rename;
# this copy lets this module run standalone for rendering/verification).
NAME_MAP = {
    'root': 'Root', 'hips': 'Hips', 'spine': 'Abdomen', 'chest': 'Chest',
    'neck': 'Neck', 'head': 'Head',
    'shoulder.L': 'Shoulder.L', 'shoulder.R': 'Shoulder.R',
    'upper_arm.L': 'UpperArm.L', 'upper_arm.R': 'UpperArm.R',
    'forearm.L': 'LowerArm.L', 'forearm.R': 'LowerArm.R',
    'hand.L': 'Wrist.L', 'hand.R': 'Wrist.R',
    'thumb.L': 'Thumb1.L', 'thumb.R': 'Thumb1.R',
    'thigh.L': 'UpperLeg.L', 'thigh.R': 'UpperLeg.R',
    'shin.L': 'LowerLeg.L', 'shin.R': 'LowerLeg.R',
    'foot.L': 'Foot.L', 'foot.R': 'Foot.R',
    'toe.L': 'Toe.L', 'toe.R': 'Toe.R',
}


def rename_rig(rig, mesh):
    if 'UpperArm.L' in rig.data.bones:
        return  # already renamed
    for old, new in NAME_MAP.items():
        if old in rig.data.bones:
            rig.data.bones[old].name = new
    for group in list(mesh.vertex_groups):
        if group.name in NAME_MAP:
            group.name = NAME_MAP[group.name]
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones = rig.data.edit_bones
    if 'Torso' not in bones:
        abdomen, chest = bones['Abdomen'], bones['Chest']
        torso = bones.new('Torso')
        torso.head = abdomen.tail.copy()
        torso.tail = (abdomen.tail + chest.tail) * .5
        torso.roll = abdomen.roll
        torso.parent = abdomen
        torso.use_connect = True
        chest.parent = torso
        chest.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')


# ----------------------------------------------------------- base poses

SEAT_DROP = 0.45          # how far the root lowers to sit (world metres)
SEAT_ANKLE_Z = 0.12       # seated ankle height (feet rest on the floor)
STAND_ANKLE_Z = 0.116     # standing ankle height (rest pose)


def pose_standing(rig):
    """Standing neutral: root at origin, legs straight, arms hanging."""
    reset_pose(rig)
    rig.pose.bones['Root'].location = (0, 0, 0)
    bpy.context.view_layer.update()
    for side, sx in (('L', 1), ('R', -1)):
        ik_arm(rig, side, Vector((0.24 * sx, -0.02, 0.55)), Vector((0.35 * sx, 0.35, 0.6)))
        bpy.context.view_layer.update()
        orient_bone_to(rig, 'Wrist.' + side, Vector((0.12 * sx, -0.15, -0.8)))


def pose_seated(rig):
    """Cross-legged floor sit: root lowered, knees out, feet tucked forward,
    arms resting on the knees."""
    reset_pose(rig)
    rig.pose.bones['Root'].location = (0, 0, -SEAT_DROP)
    # Slight relaxed torso (set before IK so shoulders/hips are final).
    rig.pose.bones['Hips'].rotation_quaternion = q((1, 0, 0), 0.03)
    rig.pose.bones['Abdomen'].rotation_quaternion = q((1, 0, 0), -0.05)
    rig.pose.bones['Torso'].rotation_quaternion = q((1, 0, 0), -0.05)
    rig.pose.bones['Chest'].rotation_quaternion = q((1, 0, 0), -0.04)
    rig.pose.bones['Neck'].rotation_quaternion = q((1, 0, 0), 0.07)
    rig.pose.bones['Head'].rotation_quaternion = q((1, 0, 0), 0.02)
    bpy.context.view_layer.update()
    ik_leg(rig, 'L', Vector((0.14, -0.48, SEAT_ANKLE_Z)), Vector((0.6, -0.3, 0.40)))
    ik_leg(rig, 'R', Vector((-0.14, -0.48, SEAT_ANKLE_Z)), Vector((-0.6, -0.3, 0.40)))
    bpy.context.view_layer.update()
    for side in ('L', 'R'):
        orient_bone_to(rig, 'Foot.' + side, Vector((0.0, -0.99, -0.02)))
        bpy.context.view_layer.update()
        orient_bone_to(rig, 'Toe.' + side, Vector((0.0, -1.0, 0.0)))
        bpy.context.view_layer.update()
    knee_l = joint_world(rig, 'LowerLeg.L')[0]
    knee_r = joint_world(rig, 'LowerLeg.R')[0]
    ik_arm(rig, 'L', knee_l + Vector((0.0, 0.0, 0.03)), Vector((0.35, 0.15, 0.30)))
    ik_arm(rig, 'R', knee_r + Vector((0.0, 0.0, 0.03)), Vector((-0.35, 0.15, 0.30)))
    bpy.context.view_layer.update()
    orient_bone_to(rig, 'Wrist.L', Vector((0.0, -0.6, -0.55)))
    orient_bone_to(rig, 'Wrist.R', Vector((0.0, -0.6, -0.55)))


# ----------------------------------------------------------- pose authoring

def apply_overrides(rig, overrides):
    for key, spec in overrides.items():
        if key == 'Root':
            rig.pose.bones['Root'].location = spec
            continue
        if isinstance(spec, tuple):
            kind = spec[0]
            if kind == 'aim':
                orient_bone_to(rig, key, spec[1])
            elif kind == 'rot':
                rig.pose.bones[key].rotation_quaternion = spec[1]
            elif kind == 'loc':
                rig.pose.bones[key].location = spec[1]
            elif kind == 'ik_arm':
                ik_arm(rig, key[-1], spec[1], spec[2])
            elif kind == 'ik_leg':
                ik_leg(rig, key[-1], spec[1], spec[2])
            elif kind == 'hand':
                aim_hand(rig, key[-1], spec[1], spec[2])
        else:
            orient_bone_to(rig, key, spec)


def author_clip(rig, name, base, keyframes):
    """keyframes: list of (frame, override_dict). base: 'seated' | 'standing'."""
    action = make_action(rig, name, fps=24)
    for frame, overrides in keyframes:
        if base == 'seated':
            pose_seated(rig)
        else:
            pose_standing(rig)
        apply_overrides(rig, overrides)
        bpy.context.view_layer.update()
        keyframe_all(rig, frame)
    linearize(action)
    scene = bpy.context.scene
    scene.frame_start = keyframes[0][0]
    scene.frame_end = keyframes[-1][0]
    return action


# ------------------------------------------------- key-pose interpolation

def _hermite(keys, frame, field):
    """Interpolate one numeric field (float or tuple) across timed keys with a
    time-aware Catmull-Rom (cubic Hermite) curve; zero tangent at both ends so
    the clip eases out of its first and into its last pose."""
    times = [k[0] for k in keys]
    vals = [k[1][field] for k in keys]
    scalar = not isinstance(vals[0], (tuple, list, Vector))
    vals = [Vector((v,)) if scalar else Vector(v) for v in vals]
    if frame <= times[0]:
        out = vals[0]
    elif frame >= times[-1]:
        out = vals[-1]
    else:
        i = max(j for j in range(len(times) - 1) if times[j] <= frame)
        t0, t1 = times[i], times[i + 1]
        span = t1 - t0
        u = (frame - t0) / span

        def tangent(j):
            if j == 0 or j == len(times) - 1:
                return vals[j] * 0.0
            return (vals[j + 1] - vals[j - 1]) / (times[j + 1] - times[j - 1]) * span

        m0, m1 = tangent(i), tangent(i + 1)
        h00 = 2 * u ** 3 - 3 * u ** 2 + 1
        h10 = u ** 3 - 2 * u ** 2 + u
        h01 = -2 * u ** 3 + 3 * u ** 2
        h11 = u ** 3 - u ** 2
        out = vals[i] * h00 + m0 * h10 + vals[i + 1] * h01 + m1 * h11
    return out[0] if scalar else out


SPINE_BONES = ('Abdomen', 'Torso', 'Chest', 'Neck', 'Head')


def body_frame(up, front):
    """World rotation taking the rest pelvis (spine +Z, chest facing -Y) to
    a pelvis whose spine points along `up` with the chest facing `front`."""
    from mathutils import Matrix
    up = Vector(up).normalized()
    front = Vector(front)
    front = (front - front.project(up)).normalized()
    left = up.cross(front)
    return Matrix((left, -front, up)).transposed().to_quaternion()


def body_pose(rig, p):
    """Apply one interpolated full-body pose (standing base already applied).

    p['hips'] world hip-joint position; p['up']/p['front'] the pelvis spine
    direction and chest facing (rest: up +Z, front -Y; lying on the back with
    the head toward +Y is up +Y, front +Z); p[<spine bone>] (flex, twist, side)
    local rotations; feet/knee poles and hands/elbow poles in world space.
    """
    root = rig.pose.bones['Root']
    rest_hips = (rig.matrix_world @ rig.pose.bones['Hips'].bone.matrix_local).to_translation()
    root.location = Vector(p['hips']) - rest_hips
    bpy.context.view_layer.update()
    set_bone_world_rot(rig, 'Hips', body_frame(p['up'], p['front']))
    for bone in SPINE_BONES:
        flex, twist, side = p.get(bone, (0.0, 0.0, 0.0))
        rig.pose.bones[bone].rotation_quaternion = compose(
            q((1, 0, 0), flex), q((0, 1, 0), twist), q((0, 0, 1), side))
    bpy.context.view_layer.update()
    for s in ('L', 'R'):
        ik_leg(rig, s, Vector(p['foot' + s]), Vector(p['knee' + s]))
        bpy.context.view_layer.update()
        orient_bone_to(rig, 'Foot.' + s, Vector(p['footdir' + s]))
        bpy.context.view_layer.update()
        orient_bone_to(rig, 'Toe.' + s, Vector(p['toedir' + s]))
        bpy.context.view_layer.update()
    for s in ('L', 'R'):
        ik_arm(rig, s, Vector(p['hand' + s]), Vector(p['elbow' + s]))
        bpy.context.view_layer.update()
        aim_hand(rig, s, Vector(p['handdir' + s]), Vector(p['handback' + s]))
        bpy.context.view_layer.update()


def author_keyed(rig, name, keys, step=2):
    """Full-body clip from timed key poses: every `step` frames the keys are
    interpolated (_hermite) and solved (body_pose), then keyframed. The last
    key is the plain standing pose so the clip hands over exactly to it."""
    action = make_action(rig, name, fps=24)
    fields = list(keys[0][1].keys())
    first, last = keys[0][0], keys[-1][0]
    frames = list(range(first, last, step)) + [last]
    for frame in frames:
        pose_standing(rig)
        if frame < last:
            body_pose(rig, {f: _hermite(keys, frame, f) for f in fields})
        bpy.context.view_layer.update()
        keyframe_all(rig, frame)
    linearize(action)
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = first, last
    return action


# ------------------------------------------------------------------ clips

def _cycle(rig, name, frames, fn):
    """Author a loop: `fn(phase)` returns override dict for phase in [0,1)."""
    kf = []
    step = 4
    f = 1
    for f in range(1, frames + 1, step):
        kf.append((f, fn((f - 1) / frames)))
    # Duplicate the first frame at the end so the loop is seamless.
    kf.append((frames + 1, fn(0.0)))
    return author_clip(rig, name, 'seated', kf)


# ------------------------------------------------------ get-up key poses

STAND_KEY = {
    'hips': (0.0, 0.0, 0.86), 'up': (0.0, 0.0, 1.0), 'front': (0.0, -1.0, 0.0),
    'Abdomen': (0.0, 0.0, 0.0), 'Torso': (0.0, 0.0, 0.0), 'Chest': (0.0, 0.0, 0.0),
    'Neck': (0.0, 0.0, 0.0), 'Head': (0.0, 0.0, 0.0),
    'footL': (0.15, 0.0, 0.12), 'footR': (-0.15, 0.0, 0.12),
    'kneeL': (0.0, -1.0, 0.0), 'kneeR': (0.0, -1.0, 0.0),
    'footdirL': (0.0, -0.88, -0.474), 'footdirR': (0.0, -0.88, -0.474),
    'toedirL': (0.0, -1.0, 0.0), 'toedirR': (0.0, -1.0, 0.0),
    # pose_standing's hanging arms (targets past reach -> straight arms)
    'handL': (0.24, -0.02, 0.55), 'handR': (-0.24, -0.02, 0.55),
    'elbowL': (0.35, 0.35, 0.6), 'elbowR': (-0.35, 0.35, 0.6),
    'handdirL': (0.146, -0.182, -0.972), 'handdirR': (-0.146, -0.182, -0.972),
    'handbackL': (0.989, 0.042, 0.14), 'handbackR': (-0.989, 0.042, 0.14),
}


def _key(**changes):
    key = dict(STAND_KEY)
    key.update(changes)
    return key


def getup_from_back_keys():
    """On the back (head toward +Y, as the ragdoll lands after a fall
    backward) -> curl and roll onto the right hip -> prop on the right hand
    with the left hand pushing across -> swing onto the right knee into a
    half-kneel facing -Y, hands on the front knee -> hips over the feet ->
    stand."""
    lying = _key(
        hips=(0.0, 0.80, 0.21), up=(0.0, 1.0, 0.02), front=(0.0, 0.0, 1.0),
        Neck=(0.30, 0.0, 0.0), Head=(0.30, 0.0, 0.0),
        footL=(0.17, 0.06, 0.12), footR=(-0.17, 0.06, 0.12),
        kneeL=(0.2, 0.0, 1.0), kneeR=(-0.2, 0.0, 1.0),
        footdirL=(0.1, -0.6, 0.8), footdirR=(-0.1, -0.6, 0.8),
        toedirL=(0.0, -0.35, 0.94), toedirR=(0.0, -0.35, 0.94),
        handL=(0.34, 0.64, 0.06), handR=(-0.34, 0.64, 0.06),
        elbowL=(1.0, 0.0, 0.3), elbowR=(-1.0, 0.0, 0.3),
        handdirL=(0.05, -1.0, 0.0), handdirR=(-0.05, -1.0, 0.0),
        handbackL=(0.0, 0.0, 1.0), handbackR=(0.0, 0.0, 1.0))
    curl = _key(
        hips=(-0.03, 0.74, 0.24), up=(0.0, 0.95, 0.30), front=(-0.35, -0.25, 0.9),
        Abdomen=(0.15, -0.08, 0.0), Torso=(0.10, -0.05, 0.0), Chest=(0.05, 0.0, 0.0),
        Neck=(0.45, 0.0, 0.0), Head=(0.20, -0.10, 0.0),
        footL=(0.12, 0.36, 0.12), footR=(-0.20, 0.32, 0.13),
        kneeL=(0.3, -0.2, 1.0), kneeR=(-1.0, -0.3, 0.6),
        footdirL=(0.0, -0.9, -0.45), footdirR=(-0.3, -0.9, -0.2),
        toedirL=(0.0, -1.0, 0.0), toedirR=(-0.3, -1.0, 0.0),
        handL=(-0.05, 0.55, 0.40), handR=(-0.42, 0.86, 0.07),
        elbowL=(1.0, 0.0, 0.5), elbowR=(-1.0, 0.3, 0.3),
        handdirL=(-1.0, -0.2, -0.3), handdirR=(-0.3, 0.6, 0.0),
        handbackL=(0.0, 0.0, 1.0), handbackR=(0.0, 0.0, 1.0))
    propped = _key(
        hips=(-0.06, 0.62, 0.26), up=(-0.40, 0.45, 0.80), front=(-0.55, -0.6, 0.5),
        Abdomen=(0.15, -0.10, 0.0), Torso=(0.10, -0.08, 0.0), Chest=(0.05, -0.05, 0.0),
        Neck=(0.20, 0.0, 0.0), Head=(0.10, 0.10, 0.0),
        footL=(0.18, 0.25, 0.12), footR=(0.02, 0.58, 0.14),
        kneeL=(0.3, -0.5, 1.0), kneeR=(-1.0, -0.5, 0.25),
        footdirL=(0.0, -0.9, -0.45), footdirR=(-0.3, -0.9, 0.05),
        toedirL=(0.0, -1.0, 0.0), toedirR=(-0.3, -1.0, 0.1),
        handL=(-0.22, 0.40, 0.06), handR=(-0.42, 0.86, 0.07),
        elbowL=(0.6, -0.3, 0.8), elbowR=(-1.0, 0.3, 0.3),
        handdirL=(-0.6, -0.8, 0.0), handdirR=(-0.3, 0.6, 0.0),
        handbackL=(0.0, 0.0, 1.0), handbackR=(0.0, 0.0, 1.0))
    kneel = _key(
        hips=(-0.05, 0.38, 0.52), up=(0.0, -0.25, 1.0), front=(0.0, -1.0, -0.2),
        Abdomen=(0.10, 0.0, 0.0), Torso=(0.06, 0.0, 0.0), Chest=(0.04, 0.0, 0.0),
        Neck=(0.05, 0.0, 0.0), Head=(0.05, 0.0, 0.0),
        footL=(0.15, 0.0, 0.12), footR=(-0.15, 0.74, 0.18),
        kneeL=(0.1, -1.0, 0.2), kneeR=(0.0, -1.0, 0.0),
        footdirL=(0.0, -0.88, -0.474), footdirR=(0.0, -0.55, -0.83),
        toedirL=(0.0, -1.0, 0.0), toedirR=(0.0, -1.0, 0.0),
        handL=(0.18, -0.04, 0.55), handR=(0.06, -0.07, 0.56),
        elbowL=(0.8, 0.3, 0.2), elbowR=(-0.8, 0.3, 0.2),
        handdirL=(0.0, -0.8, -0.6), handdirR=(0.3, -0.8, -0.5),
        handbackL=(0.0, -0.4, 0.9), handbackR=(0.0, -0.4, 0.9))
    rise = _key(
        hips=(-0.02, 0.12, 0.70), up=(0.0, -0.40, 0.92), front=(0.0, -1.0, -0.4),
        Abdomen=(0.08, 0.0, 0.0), Torso=(0.05, 0.0, 0.0), Chest=(0.03, 0.0, 0.0),
        footL=(0.15, 0.0, 0.12), footR=(-0.15, 0.26, 0.20),
        kneeL=(0.1, -1.0, 0.1), kneeR=(0.0, -1.0, -0.1),
        footdirR=(0.0, -0.55, -0.83),
        handL=(0.18, -0.20, 0.52), handR=(-0.17, -0.20, 0.52),
        elbowL=(0.8, 0.3, 0.2), elbowR=(-0.8, 0.3, 0.2),
        handdirL=(0.0, -0.6, -0.8), handdirR=(0.0, -0.6, -0.8),
        handbackL=(0.0, -0.6, 0.8), handbackR=(0.0, -0.6, 0.8))
    settle = _key(
        hips=(0.0, 0.02, 0.84), up=(0.0, -0.10, 1.0), front=(0.0, -1.0, -0.1),
        handL=(0.26, -0.06, 0.60), handR=(-0.26, -0.06, 0.60))
    # The right knee swings under the hips, clear of the ground.
    swing = _key(**{k: v for k, v in kneel.items() if k in STAND_KEY})
    swing.update(
        hips=(-0.06, 0.50, 0.42), up=(-0.20, 0.10, 1.0), front=(-0.3, -1.0, 0.0),
        footR=(-0.10, 0.70, 0.22), kneeR=(-0.6, -1.0, 0.3),
        footdirR=(0.2, -0.3, -0.93), toedirR=(0.3, -1.0, 0.0),
        handL=(0.02, 0.12, 0.30), handR=(-0.30, 0.55, 0.20),
        footL=(0.15, 0.06, 0.12))
    return [(1, lying), (11, curl), (21, propped), (27, swing), (33, kneel), (43, rise),
            (51, settle), (58, dict(STAND_KEY))]


def getup_from_front_keys():
    """Face down (head toward -Y, as the ragdoll lands after a fall forward)
    -> hands under the chest -> push up to all fours, knees under the hips ->
    tuck the toes and rock the hips back over the feet, hands walking in ->
    hands on the knees -> stand."""
    prone = _key(
        hips=(0.0, -0.80, 0.24), up=(0.0, -1.0, 0.02), front=(0.0, 0.0, -1.0),
        Neck=(-0.25, 0.0, 0.0), Head=(-0.20, 0.0, 0.0),
        footL=(0.16, 0.06, 0.12), footR=(-0.16, 0.06, 0.12),
        kneeL=(0.1, 0.0, -1.0), kneeR=(-0.1, 0.0, -1.0),
        footdirL=(0.0, 0.95, -0.3), footdirR=(0.0, 0.95, -0.3),
        toedirL=(0.0, 1.0, -0.1), toedirR=(0.0, 1.0, -0.1),
        handL=(0.36, -0.68, 0.05), handR=(-0.36, -0.68, 0.05),
        elbowL=(1.0, 0.0, 0.3), elbowR=(-1.0, 0.0, 0.3),
        handdirL=(0.05, 1.0, 0.0), handdirR=(-0.05, 1.0, 0.0),
        handbackL=(0.0, 0.0, -1.0), handbackR=(0.0, 0.0, -1.0))
    hands = _key(
        hips=(0.0, -0.80, 0.24), up=(0.0, -0.97, 0.22), front=(0.0, 0.0, -1.0),
        Neck=(-0.30, 0.0, 0.0), Head=(-0.15, 0.0, 0.0),
        footL=(0.16, 0.06, 0.12), footR=(-0.16, 0.06, 0.12),
        kneeL=(0.1, 0.0, -1.0), kneeR=(-0.1, 0.0, -1.0),
        footdirL=(0.0, 0.95, -0.3), footdirR=(0.0, 0.95, -0.3),
        toedirL=(0.0, 1.0, -0.1), toedirR=(0.0, 1.0, -0.1),
        handL=(0.32, -1.02, 0.04), handR=(-0.32, -1.02, 0.04),
        elbowL=(1.0, 0.3, 1.0), elbowR=(-1.0, 0.3, 1.0),
        handdirL=(0.1, -1.0, 0.0), handdirR=(-0.1, -1.0, 0.0),
        handbackL=(0.0, 0.0, 1.0), handbackR=(0.0, 0.0, 1.0))
    fours = _key(
        hips=(0.0, -0.40, 0.50), up=(0.0, -0.95, 0.30), front=(0.0, -0.3, -0.95),
        Abdomen=(-0.05, 0.0, 0.0), Neck=(-0.30, 0.0, 0.0), Head=(-0.20, 0.0, 0.0),
        footL=(0.15, -0.06, 0.12), footR=(-0.15, -0.06, 0.12),
        kneeL=(0.0, -1.0, -0.2), kneeR=(0.0, -1.0, -0.2),
        footdirL=(0.0, 1.0, -0.1), footdirR=(0.0, 1.0, -0.1),
        toedirL=(0.0, 1.0, 0.0), toedirR=(0.0, 1.0, 0.0),
        handL=(0.32, -1.02, 0.04), handR=(-0.32, -1.02, 0.04),
        elbowL=(1.0, 0.3, 0.3), elbowR=(-1.0, 0.3, 0.3),
        handdirL=(0.1, -1.0, 0.0), handdirR=(-0.1, -1.0, 0.0),
        handbackL=(0.0, 0.0, 1.0), handbackR=(0.0, 0.0, 1.0))
    tuck = _key(
        hips=(0.0, -0.20, 0.42), up=(0.0, -0.85, 0.50), front=(0.0, -0.5, -0.85),
        Abdomen=(0.05, 0.0, 0.0), Neck=(-0.25, 0.0, 0.0), Head=(-0.10, 0.0, 0.0),
        footL=(0.15, 0.0, 0.21), footR=(-0.15, 0.0, 0.21),
        kneeL=(0.0, -1.0, -0.3), kneeR=(0.0, -1.0, -0.3),
        footdirL=(0.0, 0.2, -0.98), footdirR=(0.0, 0.2, -0.98),
        toedirL=(0.0, -0.7, -0.7), toedirR=(0.0, -0.7, -0.7),
        handL=(0.30, -0.80, 0.12), handR=(-0.30, -0.80, 0.12),
        elbowL=(1.0, 0.3, 0.3), elbowR=(-1.0, 0.3, 0.3),
        handdirL=(0.1, -1.0, -0.2), handdirR=(-0.1, -1.0, -0.2),
        handbackL=(0.0, 0.0, 1.0), handbackR=(0.0, 0.0, 1.0))
    squat = _key(
        hips=(0.0, 0.04, 0.38), up=(0.0, -0.75, 0.66), front=(0.0, -0.66, -0.75),
        Abdomen=(0.10, 0.0, 0.0), Torso=(0.05, 0.0, 0.0), Neck=(-0.25, 0.0, 0.0), Head=(-0.10, 0.0, 0.0),
        footL=(0.16, -0.02, 0.165), footR=(-0.16, -0.02, 0.165),
        kneeL=(0.25, -1.0, 0.3), kneeR=(-0.25, -1.0, 0.3),
        footdirL=(0.0, -0.75, -0.66), footdirR=(0.0, -0.75, -0.66),
        toedirL=(0.0, -1.0, 0.0), toedirR=(0.0, -1.0, 0.0),
        handL=(0.26, -0.55, 0.04), handR=(-0.26, -0.55, 0.04),
        elbowL=(1.0, 0.3, 0.3), elbowR=(-1.0, 0.3, 0.3),
        handdirL=(0.1, -1.0, 0.0), handdirR=(-0.1, -1.0, 0.0),
        handbackL=(0.0, 0.0, 1.0), handbackR=(0.0, 0.0, 1.0))
    knees = _key(
        hips=(0.0, 0.06, 0.66), up=(0.0, -0.50, 0.87), front=(0.0, -0.87, -0.5),
        Abdomen=(0.06, 0.0, 0.0), Neck=(-0.10, 0.0, 0.0),
        footL=(0.15, 0.0, 0.12), footR=(-0.15, 0.0, 0.12),
        kneeL=(0.15, -1.0, 0.0), kneeR=(-0.15, -1.0, 0.0),
        handL=(0.18, -0.22, 0.50), handR=(-0.18, -0.22, 0.50),
        elbowL=(0.8, 0.3, 0.2), elbowR=(-0.8, 0.3, 0.2),
        handdirL=(0.0, -0.7, -0.7), handdirR=(0.0, -0.7, -0.7),
        handbackL=(0.0, -0.5, 0.85), handbackR=(0.0, -0.5, 0.85))
    settle = _key(
        hips=(0.0, 0.02, 0.84), up=(0.0, -0.12, 1.0), front=(0.0, -1.0, -0.12),
        handL=(0.26, -0.06, 0.60), handR=(-0.26, -0.06, 0.60))
    # Knees slide in under the hips; the pelvis lifts first so they stay
    # on (not in) the ground.
    draw = dict(fours)
    draw.update(hips=(0.0, -0.60, 0.44), up=(0.0, -0.96, 0.25), front=(0.0, -0.25, -0.96),
                footL=(0.15, 0.0, 0.12), footR=(-0.15, 0.0, 0.12),
                footdirL=(0.0, 1.0, -0.2), footdirR=(0.0, 1.0, -0.2))
    return [(1, prone), (12, hands), (18, draw), (24, fours), (30, tuck), (36, squat),
            (44, knees), (51, settle), (58, dict(STAND_KEY))]


def author_seated(rig):
    # 1. Seated_Idle_Shift — 2 s loop: weight shifts, head and one hand sway.
    def idle_shift(ph):
        sw = math.sin(ph * 2 * math.pi)
        return {
            'Hips': ('rot', q((0, 0, 1), 0.03 * sw)),
            'Chest': ('rot', compose(q((1, 0, 0), 0.02 * sw), q((0, 1, 0), 0.03 * sw))),
            'Neck': ('rot', q((0, 1, 0), 0.04 * sw)),
            'Head': ('rot', compose(q((0, 1, 0), 0.06 * sw), q((0, 0, 1), 0.03 * math.sin(ph * 4 * math.pi)))),
            'Wrist.L': ('rot', q((1, 0, 0), 0.06 * sw)),
            'Wrist.R': ('rot', q((1, 0, 0), -0.06 * sw)),
        }
    _cycle(rig, 'Seated_Idle_Shift', 48, idle_shift)

    # 2. Seated_CrossArms — 2 s one-shot: the forearms fold level across the
    # body in front of the chest (posemaker "arms-crossed": forearms across
    # the body, each hand on the opposite upper arm just above the elbow).
    # The left forearm rides on top and its hand grips the right arm; the
    # right forearm sits under it with the hand tucked against the left arm.
    # Elbows stay below the shoulders and in front of the vest.
    CROSS = {
        'L': dict(hand=Vector((-0.13, -0.34, 0.71)), elbow=Vector((1.0, -0.3, -0.6)),
                  dir=Vector((-1.0, 0.45, -0.10)), back=Vector((-0.2, -0.3, 0.93))),
        'R': dict(hand=Vector((0.10, -0.27, 0.64)), elbow=Vector((-1.0, -0.3, -0.6)),
                  dir=Vector((1.0, 0.70, 0.15)), back=Vector((0.0, 0.3, 1.0))),
    }
    SEAT_ARM = {
        'L': dict(hand=Vector((0.326, -0.331, 0.45)), elbow=Vector((0.35, 0.15, 0.30)),
                  dir=Vector((0.0, -0.6, -0.55)), back=Vector((0.5, -0.3, 0.8))),
        'R': dict(hand=Vector((-0.326, -0.331, 0.45)), elbow=Vector((-0.35, 0.15, 0.30)),
                  dir=Vector((0.0, -0.6, -0.55)), back=Vector((-0.5, -0.3, 0.8))),
    }

    def cross(s):  # s 0..1: knee rest -> folded
        e = s * s * (3 - 2 * s)
        out = {'Chest': ('rot', q((1, 0, 0), -0.04 * e)),
               'Head': ('rot', compose(q((1, 0, 0), -0.03 * e), q((0, 0, 1), 0.05 * e)))}
        if s <= 0.0:
            return out
        for side in ('R', 'L'):  # under arm first, then the top arm
            a, b = SEAT_ARM[side], CROSS[side]
            hand = a['hand'].lerp(b['hand'], e) + Vector((0.0, -0.08, 0.04)) * math.sin(math.pi * e)
            out['IK_ARM_' + side] = ('ik_arm', hand, a['elbow'].lerp(b['elbow'], e))
            out['HAND_' + side] = ('hand', a['dir'].lerp(b['dir'], e), a['back'].lerp(b['back'], e))
        return out
    kf = []
    for f in range(1, 49, 2):
        if f <= 15:
            s = (f - 1) / 14
        elif f <= 37:
            s = 1.0
        else:
            s = max(0.0, 1.0 - (f - 37) / 11)
        kf.append((f, cross(s)))
    kf.append((48, cross(0.0)))
    author_clip(rig, 'Seated_CrossArms', 'seated', kf)

    # 3. Seated_LookAway — 1.5 s one-shot: head turns aside, held.
    def look(amount):
        return {
            'Neck': ('rot', q((0, 1, 0), 0.45 * amount)),
            'Head': ('rot', compose(q((0, 1, 0), 0.5 * amount), q((0, 0, 1), -0.06 * amount))),
            'Chest': ('rot', q((0, 1, 0), 0.08 * amount)),
        }
    kf = [(1, {}), (12, look(1.0)), (30, look(1.0)), (36, look(0.0))]
    author_clip(rig, 'Seated_LookAway', 'seated', kf)

    # 4. Seated_Laugh — 1.5 s one-shot: head back, chest bounce, right hand
    # to the belly and back. The hand starts and ends on the knee so the clip
    # chains from the cross-legged floor pose (contract §8/§10).
    def laugh(ph):  # ph 0..1, a two-beat bounce
        bob = abs(math.sin(ph * math.pi))
        back = math.sin(ph * math.pi)  # head back during the laugh
        hold = math.sin(ph * math.pi)  # hand-to-belly envelope (0 at ends, 1 mid)
        # Right hand: knee (-0.326,-0.331,0.42) -> belly (-0.06,-0.18,0.55).
        hx = -0.326 + (-0.06 - -0.326) * hold
        hy = -0.331 + (-0.18 - -0.331) * hold
        hz = 0.42 + (0.55 - 0.42) * hold
        return {
            'Head': ('rot', compose(q((1, 0, 0), -0.35 * back), q((0, 0, 1), 0.05 * math.sin(ph * 4 * math.pi)))),
            'Neck': ('rot', q((1, 0, 0), -0.12 * back)),
            'Chest': ('rot', q((1, 0, 0), -0.10 * bob)),
            'Abdomen': ('rot', q((1, 0, 0), -0.05 * bob)),
            'IK_ARM_R': ('ik_arm', Vector((hx, hy, hz)), Vector((-0.35, 0.15, 0.30))),
            'Wrist.R': ('rot', q((1, 0, 0), 0.1 * hold)),
        }
    kf = []
    for f in range(1, 37, 3):
        kf.append((f, laugh((f - 1) / 36)))
    kf.append((36, laugh(1.0)))
    author_clip(rig, 'Seated_Laugh', 'seated', kf)

    # 5. Seated_Shrug — 1.5 s one-shot: shoulders up, palms out.
    def shrug(amount):
        return {
            'Shoulder.L': ('rot', q((1, 0, 0), 0.25 * amount)),
            'Shoulder.R': ('rot', q((1, 0, 0), 0.25 * amount)),
            'IK_ARM_L': ('ik_arm', Vector((0.30, -0.30, 0.50)), Vector((0.30, 0.05, 0.55))),
            'IK_ARM_R': ('ik_arm', Vector((-0.30, -0.30, 0.50)), Vector((-0.30, 0.05, 0.55))),
            'Wrist.L': ('rot', q((0, 0, 1), 0.9 * amount)),
            'Wrist.R': ('rot', q((0, 0, 1), -0.9 * amount)),
            'Head': ('rot', q((0, 0, 1), 0.08 * amount)),
        }
    kf = [(1, {}), (12, shrug(1.0)), (28, shrug(1.0)), (36, shrug(0.0))]
    author_clip(rig, 'Seated_Shrug', 'seated', kf)

    # 6. Seated_Point — 1.5 s one-shot: right arm extends to point.
    def point(amount):
        return {
            'IK_ARM_R': ('ik_arm', Vector((-0.42, -0.42, 0.62)), Vector((-0.30, 0.10, 0.75))),
            'Wrist.R': ('rot', q((1, 0, 0), 0.0)),
            'Chest': ('rot', q((0, 1, 0), -0.05 * amount)),
            'Head': ('rot', q((0, 1, 0), -0.08 * amount)),
        }
    kf = [(1, {}), (12, point(1.0)), (30, point(1.0)), (36, point(0.0))]
    author_clip(rig, 'Seated_Point', 'seated', kf)

    # 7. Seated_CheckPhone — 3 s one-shot: both hands hold a phone, head down.
    def phone(ph):  # 0..1
        lift = min(1.0, ph * 4) * (1.0 - max(0.0, (ph - 0.7) * 4))
        return {
            'Head': ('rot', q((1, 0, 0), 0.35 * lift)),
            'Neck': ('rot', q((1, 0, 0), 0.15 * lift)),
            # Hands hold the phone low and slightly apart so the elbows stay
            # down at the sides instead of flaring up to the face.
            'IK_ARM_R': ('ik_arm', Vector((-0.08, -0.24, 0.62)), Vector((-0.28, 0.10, 0.45))),
            'IK_ARM_L': ('ik_arm', Vector((0.08, -0.24, 0.62)), Vector((0.28, 0.10, 0.45))),
        }
    kf = []
    for f in range(1, 73, 3):
        kf.append((f, phone((f - 1) / 72)))
    kf.append((72, phone(1.0)))
    author_clip(rig, 'Seated_CheckPhone', 'seated', kf)

    # 8. Seated_Wave — 1.5 s one-shot: the right hand comes up beside the
    # head (out past the afro, wrist about ear height), elbow bent out and
    # down, palm to the player, and the forearm swings side to side about the
    # elbow with a relaxed, lagging wrist. Starts and ends on the knee.
    WAVE_KNEE = Vector((-0.326, -0.331, 0.45))
    WAVE_UP = Vector((-0.52, -0.10, 1.10))

    def wave(f):
        if f <= 10:
            up = (f - 1) / 9
        elif f <= 27:
            up = 1.0
        else:
            up = max(0.0, 1.0 - (f - 27) / 9)
        e = up * up * (3 - 2 * up)
        out = {'Head': ('rot', q((0, 0, 1), 0.06 * e)),
               'Chest': ('rot', q((0, 1, 0), 0.04 * e))}
        if e <= 0.0:
            return out
        # Two side-to-side swings while the hand is up (frames ~8-30).
        ph = min(1.0, max(0.0, (f - 8) / 22))
        wag = math.sin(ph * 2 * math.pi * 2) * e
        lag = math.sin(ph * 2 * math.pi * 2 - 0.9) * e
        # The hand turns upright early and rises close to the body, so the
        # way up never passes through a forward reach.
        lead = min(1.0, e * 1.8)
        hand = WAVE_KNEE.lerp(WAVE_UP, e) + Vector((0.04, 0.10, 0.06)) * math.sin(math.pi * e)
        hand.z = WAVE_KNEE.z + (WAVE_UP.z - WAVE_KNEE.z) * lead  # the hand climbs first
        hand += Vector((0.075 * wag, 0.0, -0.02 * abs(wag)))
        out['IK_ARM_R'] = ('ik_arm', hand, Vector((-0.35, 0.15, 0.30)).lerp(Vector((-1.0, 0.15, -0.55)), lead))
        hand_dir = Vector((0.0, -0.6, -0.55)).lerp(Vector((0.0, 0.0, 1.0)), lead) + Vector((0.32 * lag, 0.0, 0.0))
        out['HAND_R'] = ('hand', hand_dir, Vector((-0.5, -0.3, 0.8)).lerp(Vector((0.0, 1.0, 0.0)), lead))
        return out
    kf = [(f, wave(f)) for f in range(1, 37, 2)] + [(36, wave(36))]
    author_clip(rig, 'Seated_Wave', 'seated', kf)

    # 9. Seated_Disgust — 2 s one-shot: recoil, hands up, head back.
    def disgust(ph):
        recoil = math.sin(min(1.0, ph * 3) * math.pi)  # in-out
        return {
            'Head': ('rot', compose(q((1, 0, 0), -0.25 * recoil), q((0, 0, 1), -0.1 * recoil))),
            'Neck': ('rot', q((1, 0, 0), -0.10 * recoil)),
            'Chest': ('rot', q((1, 0, 0), -0.14 * recoil)),
            'Abdomen': ('rot', q((1, 0, 0), -0.06 * recoil)),
            'IK_ARM_L': ('ik_arm', Vector((0.26, -0.38, 0.55)), Vector((0.28, 0.0, 0.60))),
            'IK_ARM_R': ('ik_arm', Vector((-0.26, -0.38, 0.55)), Vector((-0.28, 0.0, 0.60))),
            'Wrist.L': ('rot', q((0, 0, 1), 1.0)),
            'Wrist.R': ('rot', q((0, 0, 1), -1.0)),
        }
    kf = []
    for f in range(1, 49, 3):
        kf.append((f, disgust((f - 1) / 48)))
    kf.append((48, disgust(1.0)))
    author_clip(rig, 'Seated_Disgust', 'seated', kf)

    # 10. Seated_Pain_Head — 1.5 s one-shot: hands to the sides of the head, head drops.
    def pain(ph):
        lift = min(1.0, ph * 4) * (1.0 - max(0.0, (ph - 0.7) * 4))
        return {
            'Head': ('rot', q((1, 0, 0), 0.28 * lift)),
            'Neck': ('rot', q((1, 0, 0), 0.16 * lift)),
            'IK_ARM_L': ('ik_arm', Vector((0.14, -0.02, 1.16)), Vector((0.30, 0.03, 1.15))),
            'IK_ARM_R': ('ik_arm', Vector((-0.14, -0.02, 1.16)), Vector((-0.30, 0.03, 1.15))),
        }
    kf = []
    for f in range(1, 37, 3):
        kf.append((f, pain((f - 1) / 36)))
    kf.append((36, pain(1.0)))
    author_clip(rig, 'Seated_Pain_Head', 'seated', kf)

    # 11. Seated_Dizzy — 3 s one-shot (full body): sway in a circle, head rolls.
    def dizzy(ph):
        a = ph * 2 * math.pi
        return {
            'Hips': ('rot', compose(q((1, 0, 0), 0.04 * math.sin(a)), q((0, 1, 0), 0.04 * math.cos(a)))),
            'Abdomen': ('rot', compose(q((1, 0, 0), 0.06 * math.sin(a)), q((0, 1, 0), 0.06 * math.cos(a)))),
            'Chest': ('rot', compose(q((1, 0, 0), 0.08 * math.sin(a)), q((0, 1, 0), 0.08 * math.cos(a)))),
            'Neck': ('rot', compose(q((1, 0, 0), 0.10 * math.sin(a)), q((0, 1, 0), 0.10 * math.cos(a)))),
            'Head': ('rot', compose(q((1, 0, 0), 0.16 * math.sin(a)), q((0, 1, 0), 0.16 * math.cos(a)), q((0, 0, 1), 0.1 * math.sin(a * 2)))),
            'IK_ARM_L': ('ik_arm', Vector((0.18, -0.35, 0.45)), Vector((0.30, 0.1, 0.50))),
            'IK_ARM_R': ('ik_arm', Vector((-0.18, -0.35, 0.45)), Vector((-0.30, 0.1, 0.50))),
        }
    kf = []
    for f in range(1, 73, 3):
        kf.append((f, dizzy((f - 1) / 72)))
    kf.append((72, dizzy(1.0)))
    author_clip(rig, 'Seated_Dizzy', 'seated', kf)

    # 12. Seated_LeanBack — 1.5 s one-shot (full body): lean back, arms out/back
    # for balance (a recoil away, not a reach toward the stimulus).
    def lean(ph):
        back = math.sin(ph * math.pi)  # lean back then return, spanning the clip
        return {
            'Hips': ('rot', q((1, 0, 0), -0.25 * back)),
            'Abdomen': ('rot', q((1, 0, 0), -0.22 * back)),
            'Chest': ('rot', q((1, 0, 0), -0.18 * back)),
            'Neck': ('rot', q((1, 0, 0), -0.12 * back)),
            'Head': ('rot', q((1, 0, 0), -0.06 * back)),
            'IK_ARM_L': ('ik_arm', Vector((0.28, 0.08, 0.48)), Vector((0.34, -0.06, 0.55))),
            'IK_ARM_R': ('ik_arm', Vector((-0.28, 0.08, 0.48)), Vector((-0.34, -0.06, 0.55))),
        }
    kf = []
    for f in range(1, 37, 3):
        kf.append((f, lean((f - 1) / 36)))
    kf.append((36, lean(1.0)))
    author_clip(rig, 'Seated_LeanBack', 'seated', kf)


def author_standing(rig):
    # 13. Stand_Up_From_Floor — 1.67 s: cross-legged -> standing (root rises,
    # feet slide from tucked-forward to under the hips).
    def up(ph):
        e = ph
        drop = SEAT_DROP * (1.0 - e)
        foot_y = -0.48 * (1.0 - e)
        foot_z = SEAT_ANKLE_Z + (STAND_ANKLE_Z - SEAT_ANKLE_Z) * e
        pole = Vector((0.55 * (1 - e) + 0.16 * e, -0.30 * (1 - e), 0.40 * (1 - e) + 0.55 * e))
        return {
            'Root': (0, 0, -drop),
            'IK_LEG_L': ('ik_leg', Vector((0.14, foot_y, foot_z)), pole),
            'IK_LEG_R': ('ik_leg', Vector((-0.14, foot_y, foot_z)), Vector((-pole.x, pole.y, pole.z))),
            'Foot.L': Vector((0.0, -0.99, -0.02)),
            'Toe.L': Vector((0.0, -1.0, 0.0)),
            'Foot.R': Vector((0.0, -0.99, -0.02)),
            'Toe.R': Vector((0.0, -1.0, 0.0)),
            'Abdomen': ('rot', q((1, 0, 0), -0.10 * (1.0 - e))),
            'Chest': ('rot', q((1, 0, 0), -0.08 * (1.0 - e))),
            'Neck': ('rot', q((1, 0, 0), 0.08 * (1.0 - e))),
            'Head': ('rot', q((1, 0, 0), 0.05 * (1.0 - e))),
            'IK_ARM_L': ('ik_arm', Vector((0.24, -0.10 * (1 - e), 0.45 + 0.10 * e)), Vector((0.30, 0.20, 0.50))),
            'IK_ARM_R': ('ik_arm', Vector((-0.24, -0.10 * (1 - e), 0.45 + 0.10 * e)), Vector((-0.30, 0.20, 0.50))),
        }
    kf = []
    for f in range(1, 41, 4):
        kf.append((f, up((f - 1) / 40)))
    kf.append((40, up(1.0)))
    author_clip(rig, 'Stand_Up_From_Floor', 'standing', kf)

    # 14. Sit_Down_To_Floor — 1.67 s: standing -> cross-legged (reverse).
    def down(ph):
        e = ph
        drop = SEAT_DROP * e
        foot_y = -0.48 * e
        foot_z = STAND_ANKLE_Z + (SEAT_ANKLE_Z - STAND_ANKLE_Z) * e
        pole = Vector((0.16 + 0.39 * e, -0.30 * e, 0.55 - 0.15 * e))
        return {
            'Root': (0, 0, -drop),
            'IK_LEG_L': ('ik_leg', Vector((0.14, foot_y, foot_z)), pole),
            'IK_LEG_R': ('ik_leg', Vector((-0.14, foot_y, foot_z)), Vector((-pole.x, pole.y, pole.z))),
            'Foot.L': Vector((0.0, -0.99, -0.02)),
            'Toe.L': Vector((0.0, -1.0, 0.0)),
            'Foot.R': Vector((0.0, -0.99, -0.02)),
            'Toe.R': Vector((0.0, -1.0, 0.0)),
            'Abdomen': ('rot', q((1, 0, 0), -0.10 * e)),
            'Chest': ('rot', q((1, 0, 0), -0.08 * e)),
            'Neck': ('rot', q((1, 0, 0), 0.08 * e)),
            'Head': ('rot', q((1, 0, 0), 0.05 * e)),
            'IK_ARM_L': ('ik_arm', Vector((0.24, -0.10 * e, 0.55 - 0.10 * e)), Vector((0.30, 0.20, 0.50))),
            'IK_ARM_R': ('ik_arm', Vector((-0.24, -0.10 * e, 0.55 - 0.10 * e)), Vector((-0.30, 0.20, 0.50))),
        }
    kf = []
    for f in range(1, 41, 4):
        kf.append((f, down((f - 1) / 40)))
    kf.append((40, down(1.0)))
    author_clip(rig, 'Sit_Down_To_Floor', 'standing', kf)

    # 15/16. GetUp_From_Back / GetUp_From_Front — 2.42 s, ragdoll floor pose ->
    # standing at the origin, facing -Y. Authored as timed key poses
    # (author_keyed) so the body follows a floor-to-stand path instead of
    # pivoting stiff about the feet (D10): weight moves onto a hand, a knee or
    # the feet at every stage and the hips come over the feet before the
    # legs straighten. References: animationreference.org get-up tags, 3dposer
    # "getting up" (REFERENCES.md).
    author_keyed(rig, 'GetUp_From_Back', getup_from_back_keys())
    author_keyed(rig, 'GetUp_From_Front', getup_from_front_keys())

    # 17. Stand_Dizzy — 3 s: standing sway, arms out for balance.
    def stand_dizzy(ph):
        a = ph * 2 * math.pi
        return {
            'Hips': ('rot', compose(q((1, 0, 0), 0.04 * math.sin(a)), q((0, 1, 0), 0.03 * math.cos(a)))),
            'Abdomen': ('rot', compose(q((1, 0, 0), 0.05 * math.sin(a)), q((0, 1, 0), 0.05 * math.cos(a)))),
            'Chest': ('rot', compose(q((1, 0, 0), 0.06 * math.sin(a)), q((0, 1, 0), 0.06 * math.cos(a)))),
            'Neck': ('rot', compose(q((1, 0, 0), 0.08 * math.sin(a)), q((0, 1, 0), 0.08 * math.cos(a)))),
            'Head': ('rot', compose(q((1, 0, 0), 0.14 * math.sin(a)), q((0, 1, 0), 0.14 * math.cos(a)), q((0, 0, 1), 0.08 * math.sin(a * 2)))),
            'IK_ARM_L': ('ik_arm', Vector((0.38, -0.15, 0.75)), Vector((0.30, 0.1, 0.85))),
            'IK_ARM_R': ('ik_arm', Vector((-0.38, -0.15, 0.75)), Vector((-0.30, 0.1, 0.85))),
        }
    kf = []
    for f in range(1, 73, 3):
        kf.append((f, stand_dizzy((f - 1) / 72)))
    kf.append((72, stand_dizzy(1.0)))
    author_clip(rig, 'Stand_Dizzy', 'standing', kf)

    # 18. Stand_StepBack — 1.5 s: step back (root shifts backward) and return.
    def stepback(ph):
        shift = math.sin(ph * math.pi)
        return {
            'Root': (0, 0.22 * shift, 0),
            'Hips': ('rot', q((1, 0, 0), -0.06 * shift)),
            'Chest': ('rot', q((1, 0, 0), -0.08 * shift)),
            'Head': ('rot', q((1, 0, 0), -0.04 * shift)),
            'IK_LEG_L': ('ik_leg', Vector((0.14, 0.20 * shift, STAND_ANKLE_Z)), Vector((0.2, 0.1, 0.6))),
            'IK_LEG_R': ('ik_leg', Vector((-0.14, 0.0, STAND_ANKLE_Z)), Vector((-0.2, 0.1, 0.6))),
            'IK_ARM_L': ('ik_arm', Vector((0.28, 0.0, 0.55)), Vector((0.3, 0.2, 0.6))),
            'IK_ARM_R': ('ik_arm', Vector((-0.28, 0.0, 0.55)), Vector((-0.3, 0.2, 0.6))),
        }
    kf = []
    for f in range(1, 37, 3):
        kf.append((f, stepback((f - 1) / 36)))
    kf.append((36, stepback(1.0)))
    author_clip(rig, 'Stand_StepBack', 'standing', kf)

    # 19. Stand_Disgust_Leave — 1.67 s: turn away (whole body pivots ~120 deg).
    def leave(ph):
        turn = min(1.0, ph * 2.5)
        return {
            'Hips': ('rot', q((0, 1, 0), -2.1 * turn)),
            'Neck': ('rot', q((0, 1, 0), -0.15 * turn)),
            'Head': ('rot', q((0, 1, 0), -0.15 * turn)),
        }
    kf = []
    for f in range(1, 41, 4):
        kf.append((f, leave((f - 1) / 40)))
    kf.append((40, leave(1.0)))
    author_clip(rig, 'Stand_Disgust_Leave', 'standing', kf)


def author_all(rig):
    # Pose mode is required for pose_bone.matrix assignment (orient_bone_to).
    if bpy.context.view_layer.objects.active != rig:
        bpy.context.view_layer.objects.active = rig
    if bpy.context.mode != 'POSE':
        bpy.ops.object.mode_set(mode='POSE')
    author_seated(rig)
    author_standing(rig)


if __name__ == '__main__':
    rig = find_rig()
    mesh = find_mesh(rig)
    rename_rig(rig, mesh)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    author_all(rig)
    print('authored clips:', sorted(a.name for a in bpy.data.actions))
