"""Shared helpers for hand-authoring Roxo's park-date animation clips.

The source rig (assets/source/characters/roxo.blend) is a standard Blender Z-up
rig: up = +Z, forward = -Y (the character faces -Y), left = +X, right = -X.
Bones use the Quaternius/Mixamo-ish layout with Y-along-bone local axes.

This module is loaded by `--python` scripts, so it uses plain `bpy` and no
relative imports. It never saves the source .blend.
"""
import bpy
from mathutils import Vector, Matrix, Quaternion


# ---------------------------------------------------------------- lookup

def find_rig():
    return next(o for o in bpy.data.objects if o.type == 'ARMATURE')


def find_mesh(rig):
    for obj in bpy.data.objects:
        if obj.type != 'MESH':
            continue
        if obj.parent == rig or any(m.type == 'ARMATURE' and m.object == rig for m in obj.modifiers):
            return obj
    raise SystemExit('no skinned mesh found')


def reset_pose(rig):
    """Identity pose on every bone, matching build-new-characters.reset_pose."""
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)


# ---------------------------------------------------------------- world math

def bone_world_matrix(rig, name):
    bpy.context.view_layer.update()
    return rig.matrix_world @ rig.pose.bones[name].matrix


def joint_world(rig, name):
    """World position of a bone's head (and tail) — returns (head, tail)."""
    m = bone_world_matrix(rig, name)
    length = rig.pose.bones[name].bone.length
    return m @ Vector((0, 0, 0)), m @ Vector((0, length, 0))


def bone_world_dir(rig, name):
    """World-space unit vector along a bone (local +Y, head -> tail)."""
    head, tail = joint_world(rig, name)
    return (tail - head).normalized()


def bone_world_rot(rig, name):
    """World-space 3x3 orientation (columns = world images of local X,Y,Z)."""
    return bone_world_matrix(rig, name).to_3x3()


def orient_bone_to(rig, name, target_world, roll_world=None):
    """Aim a bone's local +Y (head->tail) at `target_world` (a world direction).

    Implemented by directly assigning `pose_bone.matrix` so Blender solves the
    local rotation for us (avoids manual rest/parent inversions). The bone's
    world origin is kept fixed; only its orientation changes.
    """
    pb = rig.pose.bones[name]
    bpy.context.view_layer.update()
    arm = rig.matrix_world
    cur_world = arm @ pb.matrix
    cur_y = (cur_world.to_3x3() @ Vector((0, 1, 0))).normalized()
    target_y = Vector(target_world).normalized()
    q_world = cur_y.rotation_difference(target_y)

    if roll_world is not None:
        aligned = q_world.to_matrix() @ cur_world.to_3x3()
        cur_x = aligned @ Vector((1, 0, 0))
        plane = lambda v: (v - v.project(target_y))
        a, b = plane(cur_x), plane(Vector(roll_world))
        if a.length_squared > 1e-6 and b.length_squared > 1e-6:
            # Signed angle a -> b about target_y (Vector.angle_signed is 2D-only).
            angle = a.angle(b)
            if a.cross(b).dot(target_y) < 0:
                angle = -angle
            q_world = Quaternion(target_y, angle) @ q_world

    new_world = Matrix.Translation(cur_world.to_translation()) @ \
        (q_world.to_matrix() @ cur_world.to_3x3()).to_4x4()
    pb.matrix = arm.inverted() @ new_world
    return pb.rotation_quaternion.copy()


def aim_bone_dir(rig, name, world_dir):
    return orient_bone_to(rig, name, Vector(world_dir))


def aim_bone_at(rig, name, world_point):
    """Aim a bone's +Y at a world point (e.g. hand toward the phone)."""
    origin = joint_world(rig, name)[0]
    return orient_bone_to(rig, name, Vector(world_point) - origin)


def set_pose(rig, pose):
    """Apply a pose dict {bone_name: ('rot', quat) | ('loc', vec) | ('aim', vec)}
    or plain quaternions."""
    for name, spec in pose.items():
        pb = rig.pose.bones[name]
        if isinstance(spec, tuple):
            kind, val = spec
            if kind == 'loc':
                pb.location = val
            elif kind == 'aim':
                orient_bone_to(rig, name, val)
            elif kind == 'rot':
                pb.rotation_quaternion = val
        else:
            pb.rotation_quaternion = spec


# ---------------------------------------------------------------- quaternion kit

def q(axis, angle):
    return Quaternion(axis, angle)


def compose(*quats):
    out = Quaternion((1, 0, 0, 0))
    for item in quats:
        out = out @ item
    return out


# Common world axes (source rig): up +Z, forward -Y, left +X, right -X.
UP = Vector((0, 0, 1))
DOWN = Vector((0, 0, -1))
FORWARD = Vector((0, -1, 0))
BACK = Vector((0, 1, 0))
LEFT = Vector((1, 0, 0))
RIGHT = Vector((-1, 0, 0))


# ---------------------------------------------------------------- keyframes

def keyframe_all(rig, frame, channels=None):
    """Keyframe every pose bone's rotation_quaternion and location at `frame`."""
    for pb in rig.pose.bones:
        pb.keyframe_insert(data_path='rotation_quaternion', frame=frame, group=pb.name)
        if channels is None or pb.name in channels:
            pb.keyframe_insert(data_path='location', frame=frame, group=pb.name)


def make_action(rig, name, fps=24):
    """Create (or reuse) an action bound to the armature, like author_idle."""
    scene = bpy.context.scene
    scene.render.fps = fps
    action = bpy.data.actions.get(name) or bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = action
    try:
        rig.animation_data.action_slot = action.slots[0]
    except (AttributeError, IndexError):
        pass
    return action


def action_fcurves(action):
    """Blender 4.4+/5.x slotted actions: fcurves of every channelbag."""
    for layer in action.layers:
        for strip in layer.strips:
            for slot in action.slots:
                try:
                    bag = strip.channelbag(slot)
                except Exception:
                    bag = None
                if bag:
                    yield from bag.fcurves


def linearize(action):
    for fcurve in action_fcurves(action):
        for key in fcurve.keyframe_points:
            key.interpolation = 'LINEAR'


# ---------------------------------------------------------------- leg IK

def ik_leg(rig, side, foot_world, pole_world):
    """Two-bone IK for one leg (side 'L' or 'R'). Places `foot_world` (ankle
    position) using the knee-pole `pole_world` to choose the bend direction.
    Mirrors src/date/seat-ik.js kneePoint."""
    thigh = 'UpperLeg.' + side
    shin = 'LowerLeg.' + side
    hip = joint_world(rig, thigh)[0]
    upper = rig.pose.bones[thigh].bone.length
    lower = rig.pose.bones[shin].bone.length
    line = Vector(foot_world) - hip
    d = max(abs(upper - lower) + 0.002, min(upper + lower - 0.002, line.length))
    line.normalize()
    pole = (Vector(pole_world) - Vector(pole_world).project(line))
    if pole.length < 1e-6:
        pole = Vector(FORWARD)
    pole.normalize()
    along = (upper * upper - lower * lower + d * d) / (2 * d)
    bend = max(0.0, upper * upper - along * along) ** 0.5
    knee = hip + line * along + pole * bend
    orient_bone_to(rig, thigh, knee - hip)
    bpy.context.view_layer.update()
    knee_now = joint_world(rig, shin)[0]
    orient_bone_to(rig, shin, Vector(foot_world) - knee_now)
    return knee


def ik_arm(rig, side, hand_world, elbow_pole_world):
    """Two-bone IK for one arm (side 'L' or 'R'). Places the wrist at
    `hand_world`; the elbow bends toward `elbow_pole_world`."""
    upper = 'UpperArm.' + side
    lower = 'LowerArm.' + side
    shoulder = joint_world(rig, upper)[0]
    upper_len = rig.pose.bones[upper].bone.length
    lower_len = rig.pose.bones[lower].bone.length
    line = Vector(hand_world) - shoulder
    d = max(abs(upper_len - lower_len) + 0.002, min(upper_len + lower_len - 0.002, line.length))
    line.normalize()
    pole = Vector(elbow_pole_world) - Vector(elbow_pole_world).project(line)
    if pole.length < 1e-6:
        pole = Vector(BACK)
    pole.normalize()
    along = (upper_len * upper_len - lower_len * lower_len + d * d) / (2 * d)
    bend = max(0.0, upper_len * upper_len - along * along) ** 0.5
    elbow = shoulder + line * along + pole * bend
    orient_bone_to(rig, upper, elbow - shoulder)
    # Bend the forearm from straight (rest: colinear with the upper arm), so
    # the minimal rotation is always about the elbow hinge. Aiming it from
    # whatever bend it inherited flips its roll when the elbow folds past
    # ~150 deg (QA: Seated_Wave / Stand_Disgust_Leave forearm pops).
    rig.pose.bones[lower].rotation_quaternion = (1, 0, 0, 0)
    bpy.context.view_layer.update()
    elbow_now = joint_world(rig, lower)[0]
    orient_bone_to(rig, lower, Vector(hand_world) - elbow_now)
    return elbow


# ---------------------------------------------------------------- numeric probe

PROBE_BONES = [
    'Head', 'Neck', 'Chest', 'Torso', 'Abdomen', 'Hips',
    'Shoulder.L', 'UpperArm.L', 'LowerArm.L', 'Wrist.L',
    'Shoulder.R', 'UpperArm.R', 'LowerArm.R', 'Wrist.R',
    'UpperLeg.L', 'LowerLeg.L', 'Foot.L', 'Toe.L',
    'UpperLeg.R', 'LowerLeg.R', 'Foot.R', 'Toe.R',
]


def dump_pose(rig, label=''):
    """Print a compact table of world joint positions (head of each bone)."""
    bpy.context.view_layer.update()
    print('--- pose %s ---' % label)
    for name in PROBE_BONES:
        if name not in rig.pose.bones:
            continue
        head, tail = joint_world(rig, name)
        print('  %-12s (%7.3f,%7.3f,%7.3f)' % (name, head.x, head.y, head.z))


if __name__ == '__main__':
    rig = find_rig()
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    reset_pose(rig)
    dump_pose(rig, 'rest')


# ---------------------------------------------------------------- body placement

def set_bone_world_rot(rig, name, world_quat):
    """Give a bone the world orientation `world_quat @ rest_world`, keeping its
    head where it is. Used to lay the pelvis on the ground or roll it."""
    pb = rig.pose.bones[name]
    bpy.context.view_layer.update()
    arm = rig.matrix_world
    cur_world = arm @ pb.matrix
    rest = (arm @ pb.bone.matrix_local).to_3x3()
    new_world = Matrix.Translation(cur_world.to_translation()) @ \
        (Quaternion(world_quat).to_matrix() @ rest).to_4x4()
    pb.matrix = arm.inverted() @ new_world


def aim_hand(rig, side, direction, back_world):
    """Point Wrist.<side> along `direction` with the back of the hand toward
    `back_world` (the palm faces the opposite way). Wrist local Z is the
    back-of-hand normal on this rig, so local X = Y x Z."""
    direction = Vector(direction).normalized()
    roll = direction.cross(Vector(back_world))
    return orient_bone_to(rig, 'Wrist.' + side, direction, roll_world=roll)
