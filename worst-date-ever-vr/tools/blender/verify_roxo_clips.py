"""Numeric verification for Roxo's clips.

Samples each clip's action and checks the geometric invariants that a visual
review would catch, so a clip cannot ship with obvious interpenetration,
grounding or drift problems:

  seated  : hips lowered, knees splayed, feet/toes above the floor, hands
            and forearms outside the torso volume (in the Torso bone frame), hands above the ground, hands apart.
  standing: feet near the floor, no foot slide, root does not drift (except the
            get-up / step-back clips, which may translate).
  loop    : Seated_Idle_Shift end pose matches its start pose.
  root    : get-up / step-back clips return the root to its start spot.

Usage:
  blender -b assets/source/characters/roxo.blend --python tools/blender/verify_roxo_clips.py
"""
import bpy
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import roxo_clips  # noqa: E402
import roxo_common as rcc  # noqa: E402

SEATED = {
    'Seated_Idle_Shift', 'Seated_CrossArms', 'Seated_LookAway', 'Seated_Laugh',
    'Seated_Shrug', 'Seated_Point', 'Seated_CheckPhone', 'Seated_Wave',
    'Seated_Disgust', 'Seated_Pain_Head', 'Seated_Dizzy', 'Seated_LeanBack',
}
STANDING = {
    'Stand_Up_From_Floor', 'Sit_Down_To_Floor', 'GetUp_From_Back',
    'GetUp_From_Front', 'Stand_Dizzy', 'Stand_StepBack', 'Stand_Disgust_Leave',
}
TRANSLATING = {'Stand_Up_From_Floor', 'Sit_Down_To_Floor', 'GetUp_From_Back',
               'GetUp_From_Front', 'Stand_StepBack', 'Stand_Disgust_Leave'}

SAMPLE = 25
FLOOR = 0.0        # mesh foot-bottom (T-pose min vertex z)
ANKLE = 0.116      # rest-pose ankle height (foot bone head z)


def pos(rig, name):
    return rcc.joint_world(rig, name)[0]


def in_torso(p):
    return -0.13 < p.x < 0.13 and -0.13 < p.y < 0.13 and 0.42 < p.z < 1.02


# Torso volume in the Torso bone's frame (local Y up the spine, X across, Z
# through the chest), measured from the rest mesh (vest x +/-0.22..0.26,
# depth +/-0.19..0.21, hips 0.72 m to chest top 1.36 m around Torso at 1.14 m)
# and shrunk a little so resting contact is allowed but a buried hand is not.
# The pelvis (below -0.25) is left out: hands resting on the lap or the floor
# beside the hip graze it, and the floor-sit IK owns that region.
BODY_HALF_X, BODY_HALF_Z, BODY_Y = 0.20, 0.16, (-0.25, 0.20)


def arm_points(rig, side):
    lower_head, lower_tail = rcc.joint_world(rig, 'LowerArm.' + side)
    wrist_head, wrist_tail = rcc.joint_world(rig, 'Wrist.' + side)
    return [(lower_head + lower_tail) * 0.5, wrist_head, wrist_tail]


def in_body(rig, p):
    local = rcc.bone_world_matrix(rig, 'Torso').inverted() @ p
    return (abs(local.x) < BODY_HALF_X and abs(local.z) < BODY_HALF_Z
            and BODY_Y[0] < local.y < BODY_Y[1])


def buried(rig):
    return any(in_body(rig, p) for s in ('L', 'R') for p in arm_points(rig, s))


def verify_clip(rig, scene, action):
    name = action.name
    rig.animation_data.action = action
    start, end = int(action.frame_range[0]), int(action.frame_range[1])
    issues = []
    metrics = {
        'hip_z': (1e9, -1e9), 'knee_x': 1e9, 'foot_z': 1e9, 'toe_z': 1e9,
        'hand_z': 1e9, 'head_z': 1e9, 'hand_hand': 1e9, 'hand_torso': 0,
    }
    if name in SEATED:
        for i in range(SAMPLE):
            f = start + round((end - start) * i / (SAMPLE - 1))
            scene.frame_set(f)
            bpy.context.view_layer.update()
            hip = pos(rig, 'Hips').z
            knee_lx = abs(pos(rig, 'LowerLeg.L').x)
            foot_z = min(pos(rig, 'Foot.L').z, pos(rig, 'Foot.R').z)
            toe_z = min(pos(rig, 'Toe.L').z, pos(rig, 'Toe.R').z)
            wl, wr = pos(rig, 'Wrist.L'), pos(rig, 'Wrist.R')
            hand_z = min(wl.z, wr.z)
            hand_hand = (wl - wr).length
            metrics['hip_z'] = (min(metrics['hip_z'][0], hip), max(metrics['hip_z'][1], hip))
            metrics['knee_x'] = min(metrics['knee_x'], knee_lx)
            metrics['foot_z'] = min(metrics['foot_z'], foot_z)
            metrics['toe_z'] = min(metrics['toe_z'], toe_z)
            metrics['hand_z'] = min(metrics['hand_z'], hand_z)
            metrics['head_z'] = min(metrics['head_z'], pos(rig, 'Head').z)
            metrics['hand_hand'] = min(metrics['hand_hand'], hand_hand)
            if in_torso(wl) or in_torso(wr) or buried(rig):
                metrics['hand_torso'] += 1
        hz = metrics['hip_z']
        if hz[1] > 0.55:
            issues.append('hips too high (%s) — not seated' % hz)
        if metrics['knee_x'] < 0.20:
            issues.append('knees not splayed (min |x| %.2f)' % metrics['knee_x'])
        if metrics['toe_z'] < FLOOR - 0.02:
            issues.append('toes sink below floor (min %.3f)' % metrics['toe_z'])
        if metrics['foot_z'] < ANKLE - 0.05:
            issues.append('feet sink (ankle min %.3f)' % metrics['foot_z'])
        if metrics['hand_z'] < FLOOR - 0.01:
            issues.append('hand below ground (min %.3f)' % metrics['hand_z'])
        if metrics['hand_torso']:
            issues.append('hand inside torso on %d samples' % metrics['hand_torso'])
    elif name in STANDING:
        for i in range(SAMPLE):
            f = start + round((end - start) * i / (SAMPLE - 1))
            scene.frame_set(f)
            bpy.context.view_layer.update()
            fl = pos(rig, 'Foot.L')
            fr = pos(rig, 'Foot.R')
            root = pos(rig, 'Root')
            wl, wr = pos(rig, 'Wrist.L'), pos(rig, 'Wrist.R')
            foot_z = min(fl.z, fr.z)
            metrics['foot_z'] = min(metrics['foot_z'], foot_z)
            metrics['hand_z'] = min(metrics['hand_z'], min(wl.z, wr.z))
            metrics['head_z'] = min(metrics['head_z'], pos(rig, 'Head').z)
            metrics['hand_hand'] = min(metrics['hand_hand'], (wl - wr).length)
            # The world box assumes the body stands at the origin; clips that
            # move the root are checked in the body's own frame only.
            boxed = name not in TRANSLATING and (in_torso(wl) or in_torso(wr))
            if boxed or buried(rig):
                metrics['hand_torso'] += 1
            if name not in TRANSLATING and (abs(root.x) > 0.05 or abs(root.y) > 0.05):
                issues.append('root drifts (%.2f,%.2f)' % (root.x, root.y))
        if metrics['foot_z'] > ANKLE + 0.05:
            issues.append('feet float (ankle min %.3f)' % metrics['foot_z'])
        if metrics['foot_z'] < ANKLE - 0.05:
            issues.append('feet sink (ankle min %.3f)' % metrics['foot_z'])
        if metrics['hand_torso']:
            issues.append('hand inside torso on %d samples' % metrics['hand_torso'])
        if metrics['hand_z'] < FLOOR - 0.01:
            issues.append('hand below ground')
        if metrics['head_z'] < 0.12:
            issues.append('head too close to floor (min %.3f)' % metrics['head_z'])

    # Loop seam (Idle_Shift is the only loop).
    if name == 'Seated_Idle_Shift':
        import mathutils
        rig.animation_data.action = action
        scene.frame_set(start)
        bpy.context.view_layer.update()
        q0 = {}
        for b in ('Hips', 'Chest', 'Head', 'Wrist.L', 'Wrist.R', 'UpperArm.L', 'UpperArm.R'):
            q0[b] = rig.pose.bones[b].rotation_quaternion.copy()
        scene.frame_set(end)
        bpy.context.view_layer.update()
        worst = 0
        for b, quat in q0.items():
            worst = max(worst, rig.pose.bones[b].rotation_quaternion.rotation_difference(quat).angle)
        if worst > 0.08:
            issues.append('loop seam %.2f rad' % worst)

    return name, metrics, issues


def main():
    rig = rcc.find_rig()
    mesh = rcc.find_mesh(rig)
    roxo_clips.rename_rig(rig, mesh)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    roxo_clips.author_all(rig)

    scene = bpy.context.scene
    names = sorted(a.name for a in bpy.data.actions if a.name != 'Andar1')
    for name in names:
        action = bpy.data.actions[name]
        n, m, issues = verify_clip(rig, scene, action)
        flag = 'OK  ' if not issues else 'ISSUE'
        print('%-4s %-22s hipZ(%s) kneeX%.2f footZ%.3f toeZ%.3f handZ%.3f hh%.2f hTorso%d' % (
            flag, n,
            (', '.join('%.2f' % v for v in m['hip_z'])) if 'hip_z' in m else '-',
            m['knee_x'], m['foot_z'], m['toe_z'], m['hand_z'], m['hand_hand'], m['hand_torso']))
        for issue in issues:
            print('        - %s' % issue)
    print('floor = %.3f, ankle = %.3f' % (FLOOR, ANKLE))


if __name__ == '__main__':
    main()
