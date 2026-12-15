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
from mathutils import Matrix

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

# The park seat (src/date/venue.js picnic floorSeat, src/date/seat-ik.js):
# cushion top 0.16 m, hip joints at cushionTop + 0.075 = 0.235 m on the shipped
# scale (x0.8128 from this source rig) -> 0.29 m here. The ankles sit 0.51 m
# (shipped) in front of the hips, 0.055 m in toward the centre line, knees
# bent out to the sides with a slight lift -- exactly the pose the runtime IK
# builds, so a clip that starts or ends seated blends into it without a pop.
SHIPPED_SCALE = 0.8128
SEAT_HIP_Z = 0.29
SEAT_DROP = 0.86 - SEAT_HIP_Z          # root drop to sit (0.57)
LEGACY_SEAT_DROP = 0.45                # the seated clips' arm targets were authored at this drop
ARM_SHIFT = Vector((0.0, 0.0, LEGACY_SEAT_DROP - SEAT_DROP))  # keeps those targets body-relative
SEAT_ANKLE_Z = 0.12                    # seated ankle height (feet rest on the floor)
STAND_ANKLE_Z = 0.116                  # standing ankle height (rest pose)
SEAT_FOOT_X = 0.14 - 0.055 / SHIPPED_SCALE
SEAT_FOOT_Y = -0.51 / SHIPPED_SCALE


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
    """Cross-legged floor sit matching the runtime seat IK (SEAT_KEY): hips on
    the cushion, shins forward and in, knees out, hands resting on the knees."""
    pose_standing(rig)
    body_pose(rig, SEAT_KEY)


# ----------------------------------------------------------- pose authoring

_SEATED_TARGETS = False  # author_clip sets it: seated ik_arm targets get ARM_SHIFT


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
                target = Vector(spec[1]) + (ARM_SHIFT if _SEATED_TARGETS else Vector())
                ik_arm(rig, key[-1], target, spec[2])
            elif kind == 'ik_leg':
                ik_leg(rig, key[-1], spec[1], spec[2])
            elif kind == 'hand':
                aim_hand(rig, key[-1], spec[1], spec[2])
            elif kind == 'hand_blend':  # slerp from the wrist's riding rotation
                bpy.context.view_layer.update()
                start = (rig.matrix_world @ rig.pose.bones['Wrist.' + key[-1]].matrix).to_quaternion()
                blend_hand(rig, key[-1], start, spec[1], spec[2], spec[3])
            elif kind == 'fn':  # free-form solver step, run in dict order
                bpy.context.view_layer.update()
                spec[1](rig)
        else:
            orient_bone_to(rig, key, spec)
        bpy.context.view_layer.update()


def author_clip(rig, name, base, keyframes):
    """keyframes: list of (frame, override_dict). base: 'seated' | 'standing'."""
    global _SEATED_TARGETS
    action = make_action(rig, name, fps=24)
    for frame, overrides in keyframes:
        if base == 'seated':
            pose_seated(rig)
        else:
            pose_standing(rig)
        _SEATED_TARGETS = base == 'seated'
        try:
            apply_overrides(rig, overrides)
        finally:
            _SEATED_TARGETS = False
        if base == 'seated' and 'Hips' in overrides:
            # A pelvis sway must not swing the crossed legs through the floor:
            # keep the feet where the seat put them.
            bpy.context.view_layer.update()
            solve_legs(rig, SEAT_KEY)
        bpy.context.view_layer.update()
        keyframe_all(rig, frame)
    linearize(action)
    scene = bpy.context.scene
    scene.frame_start = keyframes[0][0]
    scene.frame_end = keyframes[-1][0]
    return action


def rest_to_pose(rig, bone):
    """World transform taking a point of the rest (standing, T-pose) body
    rigidly along with `bone`: posed_world @ rest_world^-1. Lets a hand target
    be written once on the rest mesh (e.g. in front of the nose) and follow the
    head or chest wherever the clip has turned it."""
    bpy.context.view_layer.update()
    posed = rig.matrix_world @ rig.pose.bones[bone].matrix
    rest = rig.matrix_world @ rig.pose.bones[bone].bone.matrix_local
    return posed @ rest.inverted()


def blend_hand(rig, side, start_rot, direction, back, w):
    """Aim Wrist.<side> (aim_hand) and blend its WORLD rotation from
    `start_rot` (a world quaternion) by w with a slerp, so the hand turns the
    short way instead of flipping when the aim vectors cross over."""
    aim_hand(rig, side, direction, back)
    bpy.context.view_layer.update()
    pb = rig.pose.bones['Wrist.' + side]
    arm = rig.matrix_world
    cur = arm @ pb.matrix
    rot = start_rot.slerp(cur.to_quaternion(), min(1.0, max(0.0, w)))
    pb.matrix = arm.inverted() @ (Matrix.Translation(cur.translation) @ rot.to_matrix().to_4x4())
    bpy.context.view_layer.update()


def smooth(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def ramp(f, a, b):
    """0 before frame a, eased to 1 at frame b."""
    return smooth((f - a) / float(b - a))


# ------------------------------------------------- key-pose interpolation

def _hermite(keys, frame, field):
    """Interpolate one numeric field (float or tuple) across timed keys with a
    time-aware Catmull-Rom (cubic Hermite) curve; zero tangent at both ends so
    the clip eases out of its first and into its last pose."""
    times = [k[0] for k in keys]
    vals = [k[1][field] for k in keys]
    scalar = not isinstance(vals[0], (tuple, list, Vector))
    vals = [Vector((v, 0.0)) if scalar else Vector(v) for v in vals]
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


def solve_legs(rig, p):
    for s in ('L', 'R'):
        ik_leg(rig, s, Vector(p['foot' + s]), Vector(p['knee' + s]))
        bpy.context.view_layer.update()
        orient_bone_to(rig, 'Foot.' + s, Vector(p['footdir' + s]))
        bpy.context.view_layer.update()
        orient_bone_to(rig, 'Toe.' + s, Vector(p['toedir' + s]))
        bpy.context.view_layer.update()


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
    solve_legs(rig, p)
    for s in ('L', 'R'):
        hand = Vector(p['hand' + s])
        on_knee = float(p.get('kneehand' + s, 0.0))
        if on_knee > 0.0:
            # Palm on top of the (current) knee: the wrist sits just behind
            # and above the knee joint so the hand covers the kneecap.
            knee = joint_world(rig, 'LowerLeg.' + s)[0]
            hand = hand.lerp(knee + Vector((0.0, 0.05, 0.085)), min(1.0, on_knee))
        ik_arm(rig, s, hand, Vector(p['elbow' + s]))
        bpy.context.view_layer.update()
        if 'handquat' + s in p:  # slerped key orientations (author_keyed)
            pb = rig.pose.bones['Wrist.' + s]
            cur = rig.matrix_world @ pb.matrix
            pb.matrix = rig.matrix_world.inverted() @ (
                Matrix.Translation(cur.translation) @ p['handquat' + s].to_matrix().to_4x4())
        else:
            aim_hand(rig, s, Vector(p['handdir' + s]), Vector(p['handback' + s]))
        bpy.context.view_layer.update()
    if p.get('post'):
        p['post'](rig, p)
        bpy.context.view_layer.update()


FOOT_FIELDS = ('footL', 'footR')
PLANT_FIELDS = ('footL', 'footR', 'footdirL', 'footdirR', 'toedirL', 'toedirR')


def _planted(keys, frame, field, lift=0.0):
    """Key-to-key ease (zero velocity at every key, no overshoot): a value
    that repeats on consecutive keys is held exactly -- a planted foot or
    hand does not drift. A foot that changes position between keys is lifted
    on an arc (`lift`, scaled by the step length) so it steps, not slides."""
    times = [k[0] for k in keys]
    if not isinstance(keys[0][1][field], (tuple, list, Vector)):  # scalar weight
        vals = [float(k[1][field]) for k in keys]
        if frame <= times[0]:
            return vals[0]
        if frame >= times[-1]:
            return vals[-1]
        i = max(j for j in range(len(times) - 1) if times[j] <= frame)
        u = (frame - times[i]) / float(times[i + 1] - times[i])
        return vals[i] + (vals[i + 1] - vals[i]) * smooth(u)
    vals = [Vector(k[1][field]) for k in keys]
    if frame <= times[0]:
        return vals[0]
    if frame >= times[-1]:
        return vals[-1]
    i = max(j for j in range(len(times) - 1) if times[j] <= frame)
    u = (frame - times[i]) / float(times[i + 1] - times[i])
    out = vals[i].lerp(vals[i + 1], smooth(u))
    if lift:
        travel = (vals[i + 1].xy - vals[i].xy).length
        if travel > 0.02:
            out.z += min(lift, 0.45 * travel) * math.sin(math.pi * u)
    return out


def hand_frame(direction, back):
    """World rotation of a wrist bone pointing along `direction` with the back
    of the hand toward `back` (the frame aim_hand builds: Y = direction,
    Z = back made perpendicular, X = Y x Z)."""
    y = Vector(direction).normalized()
    z = Vector(back) - Vector(back).project(y)
    z = z.normalized() if z.length > 1e-6 else Vector((0.0, 0.0, 1.0))
    x = y.cross(z)
    return Matrix((x, y, z)).transposed().to_quaternion()


def _hand_slerp(keys, frame, side):
    """Hand orientation between keys: slerp (shortest arc, eased) of the key
    frames' hand_frame -- interpolating the aim vectors themselves flips the
    hand when they swing past each other (VQA-A wrist pops up to 90 deg)."""
    times = [k[0] for k in keys]
    quats = [hand_frame(k[1]['handdir' + side], k[1]['handback' + side]) for k in keys]
    if frame <= times[0]:
        return quats[0]
    if frame >= times[-1]:
        return quats[-1]
    i = max(j for j in range(len(times) - 1) if times[j] <= frame)
    a, b = quats[i], quats[i + 1]
    if a.dot(b) < 0:
        b = -b
    return a.slerp(b, smooth((frame - times[i]) / float(times[i + 1] - times[i])))


def _arc(keys, frame, field, lift):
    times = [k[0] for k in keys]
    if frame <= times[0] or frame >= times[-1]:
        return 0.0
    i = max(j for j in range(len(times) - 1) if times[j] <= frame)
    a, b = Vector(keys[i][1][field]), Vector(keys[i + 1][1][field])
    travel = (b.xy - a.xy).length
    u = (frame - times[i]) / float(times[i + 1] - times[i])
    return min(lift, 0.45 * travel) * math.sin(math.pi * u) if travel > 0.02 else 0.0


def author_keyed(rig, name, keys, step=2, planted=(), lift=0.0, end_standing=True):
    """Full-body clip from timed key poses: every `step` frames the keys are
    interpolated and solved (body_pose), then keyframed. Fields in `planted`
    use _planted (held exactly between equal keys; feet in FOOT_FIELDS step
    with `lift`), every other field the time-aware Catmull-Rom (_hermite).
    With end_standing the last frame is the plain standing pose so the clip
    hands over exactly to it."""
    action = make_action(rig, name, fps=24)
    fields = [f for f in keys[0][1].keys() if f != 'post']
    first, last = keys[0][0], keys[-1][0]
    frames = list(range(first, last, step)) + [last]
    for frame in frames:
        pose_standing(rig)
        if frame < last or not end_standing:
            pose = {f: (_planted(keys, frame, f, lift if f in FOOT_FIELDS else 0.0) if f in planted
                        else _hermite(keys, frame, f)) for f in fields}
            if lift:  # feet on the smooth path still step: arc each moving segment
                for f in FOOT_FIELDS:
                    if f not in planted:
                        pose[f] = pose[f] + Vector((0.0, 0.0, _arc(keys, frame, f, lift)))
            pose['post'] = keys[0][1].get('post')
            for side in ('L', 'R'):
                pose['handquat' + side] = _hand_slerp(keys, frame, side)
            body_pose(rig, pose)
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
    'kneehandL': 0.0, 'kneehandR': 0.0,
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
        # Left hand plants on the floor in front and pushes the body up
        # onto the knee (QA: the back get-up had no push-off).
        handL=(0.10, 0.22, 0.085), elbowL=(1.0, 0.3, 0.4),
        handdirL=(-0.2, -1.0, -0.05), handbackL=(0.0, 0.0, 1.0),
        handR=(-0.30, 0.55, 0.20),
        footL=(0.15, 0.06, 0.12))
    return [(1, lying), (11, curl), (19, propped), (28, swing), (34, kneel), (43, rise),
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
        handL=(0.36, -0.68, 0.07), handR=(-0.36, -0.68, 0.07),
        elbowL=(1.0, 0.0, 0.3), elbowR=(-1.0, 0.0, 0.3),
        # Palms down, fingers ahead: the same hand frame as the push-up key,
        # so the wrists no longer roll 180 deg in 6 frames (VQA-A 90 deg/f).
        handdirL=(0.1, -1.0, 0.0), handdirR=(-0.1, -1.0, 0.0),
        handbackL=(0.0, 0.0, 1.0), handbackR=(0.0, 0.0, 1.0))
    hands = _key(
        hips=(0.0, -0.80, 0.24), up=(0.0, -0.97, 0.22), front=(0.0, 0.0, -1.0),
        Neck=(-0.30, 0.0, 0.0), Head=(-0.15, 0.0, 0.0),
        footL=(0.16, 0.06, 0.12), footR=(-0.16, 0.06, 0.12),
        kneeL=(0.1, 0.0, -1.0), kneeR=(-0.1, 0.0, -1.0),
        footdirL=(0.0, 0.95, -0.3), footdirR=(0.0, 0.95, -0.3),
        toedirL=(0.0, 1.0, -0.1), toedirR=(0.0, 1.0, -0.1),
        handL=(0.32, -1.02, 0.07), handR=(-0.32, -1.02, 0.07),
        elbowL=(1.0, 0.3, 1.0), elbowR=(-1.0, 0.3, 1.0),
        handdirL=(0.1, -1.0, 0.0), handdirR=(-0.1, -1.0, 0.0),
        handbackL=(0.0, 0.0, 1.0), handbackR=(0.0, 0.0, 1.0))
    fours = _key(
        hips=(0.0, -0.40, 0.50), up=(0.0, -0.95, 0.30), front=(0.0, -0.3, -0.95),
        Abdomen=(-0.05, 0.0, 0.0), Neck=(-0.30, 0.0, 0.0), Head=(-0.20, 0.0, 0.0),
        footL=(0.15, -0.06, 0.12), footR=(-0.15, -0.06, 0.12),
        kneeL=(0.0, -1.0, -0.2), kneeR=(0.0, -1.0, -0.2),
        footdirL=(0.0, 1.0, -0.1), footdirR=(0.0, 1.0, -0.1),
        toedirL=(0.0, 0.6, -0.8), toedirR=(0.0, 0.6, -0.8),  # toes start to curl under
        handL=(0.32, -1.02, 0.07), handR=(-0.32, -1.02, 0.07),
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
        handL=(0.26, -0.55, 0.07), handR=(-0.26, -0.55, 0.07),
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
    # The toes turn under (flat -> tucked, ~135 deg) over 8 frames, not 6.
    return [(1, prone), (12, hands), (18, draw), (23, fours), (31, tuck), (38, squat),
            (45, knees), (51, settle), (58, dict(STAND_KEY))]


# ------------------------------------------------ seated key pose

# The runtime seat (see SEAT_HIP_Z): hips on the cushion, shins reaching
# forward and in so the feet nearly meet, knees dropped out to the sides,
# each foot rolled onto its outer edge. Hands rest on the knees at the
# position the seated gesture clips were authored from (ARM_SHIFT).
SEAT_KEY = {
    'hips': (0.0, 0.0, SEAT_HIP_Z), 'up': (0.0, 0.03, 1.0), 'front': (0.0, -1.0, 0.03),
    'Abdomen': (-0.05, 0.0, 0.0), 'Torso': (-0.05, 0.0, 0.0), 'Chest': (-0.04, 0.0, 0.0),
    'Neck': (0.07, 0.0, 0.0), 'Head': (0.02, 0.0, 0.0),
    'footL': (SEAT_FOOT_X, SEAT_FOOT_Y, SEAT_ANKLE_Z), 'footR': (-SEAT_FOOT_X, SEAT_FOOT_Y, SEAT_ANKLE_Z),
    'kneeL': (1.0, 0.0, 0.12), 'kneeR': (-1.0, 0.0, 0.12),
    'footdirL': (-0.35, -0.80, -0.48), 'footdirR': (0.35, -0.80, -0.48),
    'toedirL': (-0.35, -0.94, 0.0), 'toedirR': (0.35, -0.94, 0.0),
    'handL': (0.326, -0.331, 0.42 + ARM_SHIFT.z), 'handR': (-0.326, -0.331, 0.42 + ARM_SHIFT.z),
    'elbowL': (0.35, 0.15, 0.30), 'elbowR': (-0.35, 0.15, 0.30),
    'handdirL': (0.0, -0.6, -0.55), 'handdirR': (0.0, -0.6, -0.55),
    'handbackL': (0.5, -0.3, 0.8), 'handbackR': (-0.5, -0.3, 0.8),
    'kneehandL': 0.0, 'kneehandR': 0.0,
}


def _seat(**changes):
    key = dict(SEAT_KEY)
    key.update(changes)
    return key


FLAT = dict(footdir=(0.0, -0.88, -0.474), toedir=(0.0, -1.0, 0.0))


def stand_up_keys():
    """Cross-legged on the cushion -> standing at the origin (2.3 s).

    References (REFERENCES.md, "Floor to stand"): the right foot uncrosses
    and plants flat beside the cushion, then the left; the chest pitches
    forward over the feet while the right hand plants on the floor beside the
    right foot and pushes; the hips lift and travel forward over the planted
    feet into a crouch with both hands on the knees; the legs straighten;
    two small steps back bring the feet under the hips at the Idle stance.
    Feet never slide: every foot move is a lifted step (_planted)."""
    plant_l, plant_r = (0.17, -0.30, 0.12), (-0.16, -0.27, 0.12)
    floor_r = (-0.40, -0.16, 0.085)
    a = _seat()
    b = _seat(footR=plant_r, kneeR=(-0.35, -0.6, 0.75), footdirR=FLAT['footdir'], toedirR=FLAT['toedir'],
              up=(0.0, -0.12, 1.0), front=(0.0, -1.0, -0.12),
              Abdomen=(0.10, 0.0, 0.0), Torso=(0.08, 0.0, 0.0), Chest=(0.04, 0.0, 0.0), Neck=(0.0, 0.0, 0.0),
              Head=(0.10, 0.0, 0.0), kneehandL=1.0)
    c = dict(b)
    c.update(footL=plant_l, kneeL=(0.45, -0.6, 0.7), footdirL=FLAT['footdir'], toedirL=FLAT['toedir'],
             up=(-0.30, -0.45, 0.85), front=(-0.1, -0.85, -0.45),
             Abdomen=(0.22, 0.0, 0.0), Torso=(0.18, 0.0, 0.0), Chest=(0.10, 0.0, 0.0), Neck=(-0.05, 0.0, 0.0),
             Head=(0.0, 0.0, 0.0),
             handR=floor_r, elbowR=(-1.0, 0.4, 0.2), handdirR=(-0.25, -1.0, -0.05), handbackR=(0.0, 0.0, 1.0),
             kneehandL=1.0, elbowL=(1.0, 0.3, 0.0), handdirL=(0.0, -0.7, -0.7), handbackL=(0.2, -0.5, 0.85))
    d = dict(c)
    d.update(hips=(-0.04, -0.10, 0.40), up=(-0.25, -0.60, 0.76), front=(-0.05, -0.76, -0.60),
             Abdomen=(0.18, 0.0, 0.0), Torso=(0.14, 0.0, 0.0), Chest=(0.06, 0.0, 0.0), Neck=(-0.15, 0.0, 0.0))
    e = dict(d)
    e.update(hips=(0.0, -0.22, 0.56), up=(0.0, -0.62, 0.78), front=(0.0, -0.78, -0.62),
             Abdomen=(0.14, 0.0, 0.0), Torso=(0.10, 0.0, 0.0), Chest=(0.05, 0.0, 0.0), Neck=(-0.20, 0.0, 0.0),
             kneeL=(0.25, -1.0, 0.3), kneeR=(-0.25, -1.0, 0.3),
             kneehandR=1.0, elbowR=(-1.0, 0.3, 0.0), handdirR=(0.0, -0.7, -0.7), handbackR=(-0.2, -0.5, 0.85))
    f = dict(e)
    f.update(hips=(0.0, -0.25, 0.72), up=(0.0, -0.40, 0.92), front=(0.0, -0.92, -0.40),
             Abdomen=(0.10, 0.0, 0.0), Torso=(0.08, 0.0, 0.0), Chest=(0.04, 0.0, 0.0), Neck=(-0.10, 0.0, 0.0),
             kneeL=(0.1, -1.0, 0.0), kneeR=(-0.1, -1.0, 0.0))
    g = _key(hips=(0.0, -0.25, 0.855), up=(0.0, -0.06, 1.0), front=(0.0, -1.0, -0.06),
             footL=plant_l, footR=plant_r,
             handL=(0.24, -0.27, 0.55), handR=(-0.24, -0.27, 0.55))
    h = _key(hips=(0.0, -0.13, 0.855), footL=plant_l, footR=(-0.15, 0.0, 0.12),
             handL=(0.24, -0.15, 0.55), handR=(-0.24, -0.15, 0.55))
    return [(1, a), (9, b), (18, c), (25, d), (32, e), (39, f), (46, g), (52, h), (58, dict(STAND_KEY))]


def sit_down_keys():
    """The stand-up played backwards: two steps forward off the spot, hands
    to the knees, crouch with the right hand reaching to the floor, lower onto
    the cushion, then the feet slide out and cross (2.3 s). Ends exactly on
    SEAT_KEY so the runtime seat IK takes over without a pop."""
    keys = stand_up_keys()
    last = keys[-1][0]
    return [(last + 1 - frame, key) for frame, key in reversed(keys)]


def turn_front(deg):
    """Facing after turning `deg` degrees to the character's right (-X)."""
    a = math.radians(deg)
    return (-math.sin(a), -math.cos(a), 0.0)


def turn_point(deg, x, y, z):
    """A rest-stance point (x, y, z) rotated with the body by `deg`."""
    a = math.radians(deg)
    c, s_ = math.cos(a), math.sin(a)
    return (x * c + y * s_, -x * s_ + y * c, z)


# ------------------------------------------------- Seated_Disgust solver

# Rest-mesh targets (standing T-pose, source metres). The face's front is
# at y = -0.23; the painted mouth sits at z ~1.52 and the nose above it.
NOSE_WRIST = Vector((-0.10, -0.33, 1.47))   # right wrist below-right of the mouth
NOSE_DIR = Vector((0.55, -0.10, 0.83))      # fingers up and across the nose
NOSE_BACK = Vector((0.0, -1.0, 0.15))       # back of the hand out, palm on the face
PUSH_WRIST = Vector((0.02, -0.52, 1.24))    # left hand out in front of the chest, toward the source
PUSH_DIR = Vector((0.05, -0.15, 1.0))       # fingers up
PUSH_BACK = Vector((0.0, 1.0, 0.15))        # palm toward the player


def disgust_amounts(f):
    """Envelopes for frame f (1..48)."""
    recoil = ramp(f, 1, 7) + 0.12 * math.sin(math.pi * min(1.0, max(0.0, (f - 5) / 10.0)))
    cover = ramp(f, 2, 15)
    lift = ramp(f, 4, 12)            # the left hand comes up a beat later
    fan = ramp(f, 12, 16) * (1.0 - ramp(f, 33, 38))
    fan_wag = math.sin((f - 12) / 21.0 * 2.5 * 2 * math.pi) * fan
    return recoil, cover, lift, fan, fan_wag


def disgust_frame(f):
    recoil, cover, lift, fan, wag = disgust_amounts(f)
    breathe = 0.015 * math.sin(f / 48.0 * 2 * math.pi)

    def solve(rig):
        # Shoulders hunch up toward the ears.
        chest = rest_to_pose(rig, 'Chest').to_3x3()
        for side, sx in (('L', 1.0), ('R', -1.0)):
            orient_bone_to(rig, 'Shoulder.' + side, chest @ Vector((sx, 0.05, 0.40 * recoil)))
            bpy.context.view_layer.update()
        # Right hand over nose and mouth, riding with the turned head.
        head = rest_to_pose(rig, 'Head')
        seat = rig.matrix_world @ rig.pose.bones['Wrist.R'].matrix
        wrist = seat.translation.lerp(head @ NOSE_WRIST, cover)
        ik_arm(rig, 'R', wrist, Vector((-0.35, 0.15, 0.30)).normalized().lerp(
            Vector((-0.8, 0.2, -1.0)).normalized(), cover))
        bpy.context.view_layer.update()
        blend_hand(rig, 'R', seat.to_quaternion(), head.to_3x3() @ NOSE_DIR, head.to_3x3() @ NOSE_BACK, cover)
        # Left hand: up and out toward the smell, fanning it off, then a
        # palm-out push toward the source (front, not off to the side).
        chest_m = rest_to_pose(rig, 'Chest')
        seat_l = rig.matrix_world @ rig.pose.bones['Wrist.L'].matrix
        target = chest_m @ (PUSH_WRIST + Vector((0.10 * wag, 0.0, 0.03 * abs(wag))))
        ik_arm(rig, 'L', seat_l.translation.lerp(target, lift), Vector((0.35, 0.15, 0.30)).normalized().lerp(
            Vector((1.0, 0.1, -0.9)).normalized(), lift))
        bpy.context.view_layer.update()
        fan_dir = (PUSH_DIR + Vector((0.55 * wag, 0.0, 0.0))).normalized()
        blend_hand(rig, 'L', seat_l.to_quaternion(), chest_m.to_3x3() @ fan_dir,
                   chest_m.to_3x3() @ PUSH_BACK, lift)

    # Spine: lean back and twist away to his left, chest side-bent away.
    return {
        'Abdomen': ('rot', compose(q((1, 0, 0), -0.05 - 0.16 * recoil), q((0, 1, 0), 0.10 * recoil))),
        'Torso': ('rot', compose(q((1, 0, 0), -0.05 - 0.14 * recoil + breathe), q((0, 1, 0), 0.10 * recoil))),
        'Chest': ('rot', compose(q((1, 0, 0), -0.04 - 0.12 * recoil), q((0, 1, 0), 0.10 * recoil),
                                 q((0, 0, 1), 0.06 * recoil))),
        'Neck': ('rot', compose(q((1, 0, 0), 0.07 - 0.12 * recoil), q((0, 1, 0), 0.22 * recoil))),
        'Head': ('rot', compose(q((1, 0, 0), 0.02 + 0.06 * recoil), q((0, 1, 0), 0.30 * recoil),
                                q((0, 0, 1), 0.10 * recoil))),
        'FN': ('fn', solve),
    }


# --------------------------------------------- Stand_Disgust_Leave keys

def _stance(deg, side, dy=0.0):
    sx = 0.15 if side == 'L' else -0.15
    return {'foot' + side: turn_point(deg, sx, dy, 0.12),
            'footdir' + side: turn_point(deg, 0.0, -0.88, -0.474),
            'toedir' + side: turn_point(deg, 0.0, -1.0, 0.0),
            'knee' + side: turn_point(deg, 0.0, -1.0, 0.0)}


def _hang(deg, swing_l=0.0, swing_r=0.0, fwd=0.0):
    """Arms hanging at the sides of a body turned `deg`, swung fore/aft."""
    out = {}
    for side, sx, sw in (('L', 1.0, swing_l), ('R', -1.0, swing_r)):
        out['hand' + side] = turn_point(deg, 0.24 * sx, -0.02 + fwd - 0.16 * sw, 0.55 + 0.04 * abs(sw))
        out['elbow' + side] = turn_point(deg, 0.35 * sx, 0.35, -0.3)  # never 'up': no elbow flip
        out['handdir' + side] = turn_point(deg, 0.146 * sx, -0.182 - 0.4 * sw, -0.972)
        out['handback' + side] = turn_point(deg, 0.989 * sx, 0.042, 0.14)
    return out


def _cover_nose(rig, p):
    """Right hand to nose and mouth (Seated_Disgust targets), riding the head."""
    w = p.get('coverR', 0.0)
    if w <= 0.001:
        return
    head = rest_to_pose(rig, 'Head')
    start = rig.matrix_world @ rig.pose.bones['Wrist.R'].matrix
    pole = Vector(p['elbowR']).normalized().lerp(Vector((-1.0, 0.2, -0.4)).normalized(), w)
    # Arc out in front of the body on the way up/down: the straight line
    # from the hip to the face grazes the shoulder and flips the elbow.
    rot = head.to_3x3()
    arc = (rot @ Vector((0.0, -0.24, 0.0)) + rot @ Vector((-0.10, 0.0, 0.0))) * math.sin(math.pi * w)
    ik_arm(rig, 'R', start.translation.lerp(head @ NOSE_WRIST, w) + arc, pole)
    bpy.context.view_layer.update()
    blend_hand(rig, 'R', start.to_quaternion(), head.to_3x3() @ NOSE_DIR, head.to_3x3() @ NOSE_BACK, w)


def leave_keys():
    """Standing disgust and exit (1.5 s): recoil with the right hand to the
    nose, then a three-step turn to his right (~120 deg; right foot steps
    back-around, left crosses over, right opens) while the left hand gives a
    backhanded brush-off toward the player; ends mid-weight-shift with the
    left foot forward and the arms swinging, ready for Walk. References:
    REFERENCES.md "Turning away / brush-off"."""
    base = _key(coverR=0.0, post=_cover_nose, elbowR=(-0.6, 0.4, -0.3), elbowL=(0.6, 0.4, -0.3))
    k0 = dict(base)
    k1 = dict(base)
    k1.update(hips=(0.0, 0.05, 0.85), up=(0.0, 0.18, 1.0), front=(0.0, -1.0, 0.18),
              Chest=(-0.10, 0.0, 0.0), Neck=(-0.06, -0.15, 0.0), Head=(-0.08, -0.25, -0.06), coverR=1.0,
              handL=(0.30, -0.32, 1.05), elbowL=(0.3, 0.6, -0.5), elbowR=(-0.6, 0.4, -0.3), handdirL=(0.3, -0.5, 0.8), handbackL=(0.0, -1.0, 0.2))
    k2 = dict(k1)
    k2.update(_stance(55, 'R', 0.06))
    k2.update(hips=turn_point(35, 0.0, 0.04, 0.85), up=(0.0, 0.10, 1.0), front=turn_front(35),
              Chest=(-0.06, -0.10, 0.0), Neck=(-0.04, -0.15, 0.0), Head=(-0.06, -0.20, 0.0),
              handL=turn_point(35, 0.36, -0.24, 1.22), elbowL=turn_point(35, 0.3, 0.6, -0.5),
              handdirL=turn_point(35, 0.2, 0.2, 1.0), handbackL=turn_point(35, 0.2, -1.0, 0.0))
    k3 = dict(k2)
    k3.update(_stance(90, 'L', -0.02))
    k3.update(hips=turn_point(75, 0.0, 0.0, 0.84), up=(0.0, 0.0, 1.0), front=turn_front(75),
              Chest=(0.0, 0.08, 0.0), Neck=(0.0, 0.10, 0.0), Head=(0.0, 0.12, 0.0), coverR=0.45,
              handL=turn_point(75, 0.52, -0.12, 1.10), elbowL=turn_point(75, 0.3, 0.6, -0.5),
              handdirL=turn_point(75, 0.5, 0.75, 0.3), handbackL=turn_point(75, 0.0, -0.3, 1.0))
    k4 = dict(k3)
    k4.update(_stance(122, 'R', 0.04))
    k4.update(_hang(105, swing_l=-0.3, swing_r=0.2))
    k4.update(hips=turn_point(105, 0.0, -0.02, 0.85), front=turn_front(105), coverR=0.0,
              Chest=(0.02, 0.0, 0.0), Neck=(0.0, 0.04, 0.0), Head=(0.02, 0.04, 0.0))
    k5 = dict(k4)
    k5.update(_stance(120, 'L', -0.14))
    k5.update(_hang(120, swing_l=-0.5, swing_r=0.5))
    k5.update(hips=turn_point(120, 0.0, -0.06, 0.845), up=turn_point(120, 0.0, -0.06, 1.0), front=turn_front(120),
              Chest=(0.03, 0.0, 0.0), Neck=(0.0, 0.0, 0.0), Head=(0.0, 0.0, 0.0))
    k6 = dict(k5)
    k6.update(_hang(120, swing_l=-0.35, swing_r=0.35))
    k6.update(hips=turn_point(120, 0.0, -0.08, 0.85))
    return [(1, k0), (12, k1), (19, k2), (26, k3), (33, k4), (39, k5), (44, k6)]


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
            out['HAND_' + side] = ('hand_blend', b['dir'], b['back'], e)
        return out
    kf = []
    for f in range(1, 49):  # QA: wrists popped 26-42 deg/f -- 16-frame fold, 15-frame unfold
        if f <= 17:
            s = (f - 1) / 16
        elif f <= 33:
            s = 1.0
        else:
            s = max(0.0, 1.0 - (f - 33) / 15)
        kf.append((f, cross(s)))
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

    # 6. Seated_Point — 1.5 s one-shot: the right arm extends to point at
    # the blanket, holds, and returns to the knee (QA: it ended still out,
    # 36 deg from its first frame, so the controller had to blend it away).
    POINT_REST = Vector((-0.326, -0.331, 0.42))
    POINT_AT = Vector((-0.42, -0.42, 0.62))

    def point(f):
        amount = ramp(f, 1, 11) * (1.0 - ramp(f, 26, 36))
        pole = Vector((-0.35, 0.15, 0.30)).normalized().lerp(Vector((-0.30, 0.10, 0.75)).normalized(), amount)
        return {
            'IK_ARM_R': ('ik_arm', POINT_REST.lerp(POINT_AT, amount), pole),
            'HAND_R': ('hand_blend', Vector((-0.45, -0.75, -0.45)), Vector((-0.2, 0.3, 1.0)), amount),
            'Chest': ('rot', compose(q((1, 0, 0), -0.04), q((0, 1, 0), -0.05 * amount))),
            'Head': ('rot', compose(q((1, 0, 0), 0.02 + 0.10 * amount), q((0, 1, 0), -0.08 * amount))),
        }
    author_clip(rig, 'Seated_Point', 'seated', [(f, point(f)) for f in range(1, 37)])

    # 7. Seated_CheckPhone — 3 s one-shot: the right hand holds a phone low
    # in the lap, screen up toward the face, the left hand cups it; elbows
    # stay down by the waist (QA: they rode at shoulder height and with no
    # prop it read as hugging the knees). Head bows to the screen, the thumb
    # hand rocks a little as it scrolls. The phone itself is a runtime prop:
    # attach it to Wrist.R (see REFERENCES.md "Phone prop attach").
    def phone(f):
        hold = ramp(f, 1, 13) * (1.0 - ramp(f, 58, 72))
        scroll = 0.05 * math.sin((f - 1) / 72.0 * 2 * math.pi * 4) * hold
        rest_l, rest_r = Vector((0.326, -0.331, 0.42)), Vector((-0.326, -0.331, 0.42))
        lap_r, lap_l = Vector((-0.07, -0.33, 0.53 + scroll * 0.3)), Vector((0.09, -0.31, 0.50))
        return {
            'Head': ('rot', q((1, 0, 0), 0.02 + 0.38 * hold)),
            'Neck': ('rot', q((1, 0, 0), 0.07 + 0.16 * hold)),
            'Chest': ('rot', q((1, 0, 0), -0.04 + 0.08 * hold)),
            'IK_ARM_R': ('ik_arm', rest_r.lerp(lap_r, hold),
                         Vector((-0.35, 0.15, 0.30)).normalized().lerp(Vector((-0.5, 0.4, -0.8)).normalized(), hold)),
            'IK_ARM_L': ('ik_arm', rest_l.lerp(lap_l, hold),
                         Vector((0.35, 0.15, 0.30)).normalized().lerp(Vector((0.5, 0.4, -0.8)).normalized(), hold)),
            # Fingers forward and in, palm up toward the face (screen side).
            'HAND_R': ('hand_blend', Vector((0.45, -0.85, 0.25 + scroll)), Vector((0.1, 0.35, -1.0)), hold),
            'HAND_L': ('hand_blend', Vector((-0.55, -0.80, 0.15)), Vector((-0.1, 0.3, -1.0)), hold),
        }
    author_clip(rig, 'Seated_CheckPhone', 'seated', [(f, phone(f)) for f in range(1, 73)])

    # 8. Seated_Wave — 1.5 s one-shot: the right hand comes up beside the
    # head (out past the afro, wrist about ear height), elbow bent out and
    # down, palm to the player, and the forearm swings side to side about the
    # elbow with a relaxed, lagging wrist. Starts and ends on the knee.
    WAVE_KNEE = Vector((-0.326, -0.331, 0.45))
    WAVE_UP = Vector((-0.58, -0.10, 1.08))

    def wave(f):
        # QA (VQA-A): the raise and drop popped 39-64 deg/frame -- now a
        # 12-frame eased raise, a 11-frame drop and a slerped wrist turn.
        if f <= 13:
            up = (f - 1) / 12
        elif f <= 23:
            up = 1.0
        else:
            up = max(0.0, 1.0 - (f - 23) / 13)
        e = smooth(up)
        out = {'Head': ('rot', q((0, 0, 1), 0.06 * e)),
               'Chest': ('rot', q((0, 1, 0), 0.04 * e))}
        if e <= 0.0:
            return out
        # Two side-to-side swings while the hand is up (frames ~10-28).
        ph = min(1.0, max(0.0, (f - 11) / 14))
        wag = math.sin(ph * 2 * math.pi * 2) * e
        lag = math.sin(ph * 2 * math.pi * 2 - 0.9) * e
        # The hand turns upright early and rises close to the body, so the
        # way up never passes through a forward reach.
        lead = e  # even rise and drop: the hand never outruns the elbow
        # The hand swings up out to the side (arc away from the shoulder):
        # passing close to the shoulder folded the elbow shut and flicked
        # the forearm 40-70 deg/frame.
        hand = WAVE_KNEE.lerp(WAVE_UP, e) + Vector((-0.26, 0.0, 0.0)) * math.sin(math.pi * e)
        hand.z = WAVE_KNEE.z + (WAVE_UP.z - WAVE_KNEE.z) * lead  # the hand climbs first
        hand += Vector((0.075 * wag, 0.0, -0.02 * abs(wag)))
        pole = Vector((-0.35, 0.15, 0.30)).normalized().lerp(Vector((-1.0, 0.15, -0.55)).normalized(), lead)
        out['IK_ARM_R'] = ('ik_arm', hand, pole)
        out['HAND_R'] = ('hand_blend', Vector((0.32 * lag, 0.0, 1.0)), Vector((0.0, 1.0, 0.0)), lead)
        return out
    kf = [(f, wave(f)) for f in range(1, 37)]
    author_clip(rig, 'Seated_Wave', 'seated', kf)

    # 9. Seated_Disgust — 2 s one-shot, the dog-poop climax (QA section 2/3:
    # only the head moved). References (REFERENCES.md "Disgust"): the body
    # recoils back and away, the head turns aside and tips back, the shoulders
    # hunch up, one hand covers the nose and mouth while the other fans the
    # smell off and ends palm-out pushing it away. Hold-able: the last 6
    # frames are the settled pose.
    author_clip(rig, 'Seated_Disgust', 'seated', [(f, disgust_frame(f)) for f in range(1, 49)])

    # 10. Seated_Pain_Head — 1.5 s one-shot: the hands start on the knees and
    # come up to press the sides of the face at the temples while the head
    # bows (QA: they were already buried 19-24 cm inside the head at f0).
    # Targets ride the head (rest_to_pose) and sit on the face's front
    # corners, outside the afro volume.
    def pain(f):
        lift = ramp(f, 1, 15)
        bow = ramp(f, 4, 16) - 0.35 * ramp(f, 28, 36)

        def solve(rig):
            head = rest_to_pose(rig, 'Head')
            for side, sx in (('L', 1.0), ('R', -1.0)):
                start = rig.matrix_world @ rig.pose.bones['Wrist.' + side].matrix
                temple = head @ Vector((0.40 * sx, -0.20, 1.74))  # on the sides of the head, at temple height
                # rise in front of the body, not up through the chest
                # (no 'jazz hands': the path stays in front of the chest and the
                # elbows stay low until the hands are at the face)
                arc = Vector((-0.06 * sx, -0.18, 0.0)) * math.sin(math.pi * lift)
                pole = Vector((0.35 * sx, 0.15, 0.30)).normalized().lerp(Vector((0.6 * sx, 0.1, -0.8)).normalized(), lift)
                ik_arm(rig, side, start.translation.lerp(temple, lift) + arc, pole)
                bpy.context.view_layer.update()
                blend_hand(rig, side, start.to_quaternion(), head.to_3x3() @ Vector((-0.15 * sx, -0.25, 1.0)),
                           head.to_3x3() @ Vector((1.0 * sx, -0.2, 0.0)), lift)  # palm on the head
        return {
            'Head': ('rot', q((1, 0, 0), 0.02 + 0.16 * bow)),
            'Neck': ('rot', q((1, 0, 0), 0.07 + 0.08 * bow)),
            'Chest': ('rot', q((1, 0, 0), -0.04 + 0.06 * bow)),
            'FN': ('fn', solve),
        }
    author_clip(rig, 'Seated_Pain_Head', 'seated', [(f, pain(f)) for f in range(1, 37)])

    # 11. Seated_Dizzy — 3 s one-shot (full body): the upper body circles
    # (equal fore-aft and side-to-side sway, QA had 50 vs 7.5 deg), the head
    # lolls on top, the right hand comes up to the forehead and the left hand
    # drops to the cushion beside the hip to steady him. Starts and ends on
    # the seated pose.
    def dizzy(f):
        a = (f - 1) / 72.0 * 2 * math.pi * 1.5
        env = ramp(f, 1, 12) * (1.0 - ramp(f, 60, 72))
        fx, sz = math.sin(a) * env, math.cos(a) * env
        hand = ramp(f, 4, 16) * (1.0 - ramp(f, 56, 70))

        def solve(rig):
            head = rest_to_pose(rig, 'Head')
            start = rig.matrix_world @ rig.pose.bones['Wrist.R'].matrix
            brow = head @ Vector((-0.12, -0.34, 1.66))
            pole = Vector((-0.35, 0.15, 0.30)).normalized().lerp(Vector((-1.0, 0.2, -0.3)).normalized(), hand)
            ik_arm(rig, 'R', start.translation.lerp(brow, hand) + Vector((-0.05, -0.12, 0.0)) * math.sin(math.pi * hand), pole)
            bpy.context.view_layer.update()
            blend_hand(rig, 'R', start.to_quaternion(), head.to_3x3() @ Vector((0.9, -0.1, 0.35)),
                       head.to_3x3() @ Vector((0.0, -1.0, 0.2)), hand)
            start_l = rig.matrix_world @ rig.pose.bones['Wrist.L'].matrix
            prop = Vector((0.30, -0.02, 0.26))  # palm on the cushion edge (cushion top 0.20)
            ik_arm(rig, 'L', start_l.translation.lerp(prop, hand), Vector((0.35, 0.3, 0.2)))
            bpy.context.view_layer.update()
            blend_hand(rig, 'L', start_l.to_quaternion(), Vector((0.2, -1.0, -0.15)), Vector((0.0, 0.0, 1.0)), hand)
        return {
            'Hips': ('rot', compose(q((1, 0, 0), 0.03 * fx), q((0, 0, 1), 0.03 * sz))),
            'Abdomen': ('rot', compose(q((1, 0, 0), -0.05 + 0.05 * fx), q((0, 0, 1), 0.05 * sz))),
            'Chest': ('rot', compose(q((1, 0, 0), -0.04 + 0.06 * fx), q((0, 0, 1), 0.06 * sz))),
            'Neck': ('rot', compose(q((1, 0, 0), 0.07 + 0.08 * fx), q((0, 0, 1), 0.08 * sz))),
            'Head': ('rot', compose(q((1, 0, 0), 0.02 + 0.10 * fx), q((0, 0, 1), 0.10 * sz),
                                    q((0, 1, 0), 0.08 * math.sin(a * 2) * env))),
            'FN': ('fn', solve),
        }
    author_clip(rig, 'Seated_Dizzy', 'seated', [(f, dizzy(f)) for f in range(1, 73)])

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
    # 13/14. Stand_Up_From_Floor / Sit_Down_To_Floor — 2.3 s each, between
    # the runtime's cross-legged cushion seat (SEAT_KEY) and the Idle stance
    # (QA VISUAL-QA.md section 2: the old pair floated straight up/down from a
    # legs-forward pose with the feet skating 39 cm).
    author_keyed(rig, 'Stand_Up_From_Floor', stand_up_keys(), step=1, planted=PLANT_FIELDS + (
        'handR', 'handL'), lift=0.07)
    author_keyed(rig, 'Sit_Down_To_Floor', sit_down_keys(), step=1, planted=PLANT_FIELDS + (
        'handR', 'handL'), lift=0.07, end_standing=False)

    # 15/16. GetUp_From_Back / GetUp_From_Front — 2.42 s, ragdoll floor pose ->
    # standing at the origin, facing -Y. Authored as timed key poses
    # (author_keyed) so the body follows a floor-to-stand path instead of
    # pivoting stiff about the feet (D10): weight moves onto a hand, a knee or
    # the feet at every stage and the hips come over the feet before the
    # legs straighten. References: animationreference.org get-up tags, 3dposer
    # "getting up" (REFERENCES.md).
    # Every frame is solved; feet and hands use _planted, so a planted foot or
    # palm holds still and a foot that moves steps on an arc (QA: the back
    # get-up's feet dragged 25-48 cm, its wrists popped up to 80 deg/frame).
    author_keyed(rig, 'GetUp_From_Back', getup_from_back_keys(), step=1,
                 planted=('handL', 'handR'), lift=0.06)
    author_keyed(rig, 'GetUp_From_Front', getup_from_front_keys(), step=1,
                 planted=FOOT_FIELDS + ('handL', 'handR'), lift=0.05)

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

    # 19. Stand_Disgust_Leave — 1.5 s (QA section 2: it skated 120 deg in place
    # and froze 24 frames back-turned). Real steps, a brush-off, walk-ready end.
    author_keyed(rig, 'Stand_Disgust_Leave', leave_keys(), step=1, planted=PLANT_FIELDS + ('coverR',), lift=0.08,
                 end_standing=False)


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
