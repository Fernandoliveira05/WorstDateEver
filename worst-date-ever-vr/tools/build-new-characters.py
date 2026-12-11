"""
Adapt the teammate-authored Blender characters (cowgirl/roxo/topete) to the
game's Quaternius-style character pipeline.

Usage (per source file):
  blender -b assets/source/characters/cowgirl.blend \
          --python tools/build-new-characters.py -- cowgirl

What it does:
  * removes the authoring camera/light/checker floor
  * renames Rig<N> -> CharacterArmature and the Portuguese bone names to the
    Quaternius names, keeping vertex groups in sync
  * inserts a weightless Torso bone between Abdomen and Chest so the shared
    npc-animation code (which prefers Abdomen/Torso/Chest) deforms normally
  * renames the walk action to Walk and authors a relaxed 3 s Idle loop
    (arms lowered from the T-pose, breathing, head motion, weight shift)
  * authors Idle_Neutral with the same content
  * exports a GLB (Y-up, skins + all actions, no lights/cameras) to
    public/assets/bedroom/Characters/<Name>.glb
  * verifies the exported GLB by parsing its JSON chunk

Then run `node tools/normalize-characters.mjs <Name>`: it scales the export to
real-world size from the Neck joint, removes the Walk root motion (the actor is
moved by the navigation), maps the venue rig's Sit/Talk/Wave/Eat/Drink/React
onto this rig, adds the hand/head end bones and grounds the standing clips
(tools/character-spec.json).
"""

import bpy
import json
import math
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTPUT_DIR = os.path.join(ROOT, 'public', 'assets', 'bedroom', 'Characters')

NAME_MAP = {
    'root': 'Root',
    'hips': 'Hips',
    'spine': 'Abdomen',
    'chest': 'Chest',
    'neck': 'Neck',
    'head': 'Head',
    'shoulder.L': 'Shoulder.L',
    'shoulder.R': 'Shoulder.R',
    'upper_arm.L': 'UpperArm.L',
    'upper_arm.R': 'UpperArm.R',
    'forearm.L': 'LowerArm.L',
    'forearm.R': 'LowerArm.R',
    'hand.L': 'Wrist.L',
    'hand.R': 'Wrist.R',
    'thumb.L': 'Thumb1.L',
    'thumb.R': 'Thumb1.R',
    'thigh.L': 'UpperLeg.L',
    'thigh.R': 'UpperLeg.R',
    'shin.L': 'LowerLeg.L',
    'shin.R': 'LowerLeg.R',
    'foot.L': 'Foot.L',
    'foot.R': 'Foot.R',
    'toe.L': 'Toe.L',
    'toe.R': 'Toe.R',
}

OUTPUT_NAMES = {'cowgirl': 'Cowgirl', 'roxo': 'Roxo', 'topete': 'Topete'}


def log(*args):
    print('[build-new-characters]', *args)


def find_rig_and_mesh():
    rig = next((obj for obj in bpy.data.objects if obj.type == 'ARMATURE'), None)
    if rig is None:
        raise SystemExit('no armature found')
    mesh = None
    for obj in bpy.data.objects:
        if obj.type != 'MESH':
            continue
        if obj.parent == rig or any(mod.type == 'ARMATURE' and mod.object == rig for mod in obj.modifiers):
            if obj.parent != rig:
                obj.parent = rig
            for mod in obj.modifiers:
                if mod.type == 'ARMATURE':
                    mod.object = rig
            mesh = obj
            break
    if mesh is None:
        raise SystemExit('no skinned mesh found')
    return rig, mesh


def strip_scene(rig, mesh):
    for obj in list(bpy.data.objects):
        if obj not in (rig, mesh):
            log('removing', obj.name, obj.type)
            bpy.data.objects.remove(obj, do_unlink=True)


def rename_rig(rig, mesh):
    rig.name = 'CharacterArmature'
    rig.data.name = 'CharacterArmature'
    log('mesh', mesh.name, 'rig', rig.name)

    # Object mode rename first so the armature/vgroup widgets stay valid.
    for old, new in NAME_MAP.items():
        if old in rig.data.bones:
            rig.data.bones[old].name = new

    # Renaming a bone normally renames its vertex group, but be explicit.
    for group in list(mesh.vertex_groups):
        if group.name in NAME_MAP:
            group.name = NAME_MAP[group.name]

    # Insert Torso between Abdomen (old spine) and Chest. It carries no
    # weights; it only exists so the shared lean/dance code can distribute
    # torso rotation the way it does on the Quaternius rigs.
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones = rig.data.edit_bones
    abdomen, chest = bones['Abdomen'], bones['Chest']
    if 'Torso' not in bones:
        torso = bones.new('Torso')
        torso.head = abdomen.tail.copy()
        torso.tail = (abdomen.tail + chest.tail) * .5
        torso.roll = abdomen.roll
        torso.parent = abdomen
        torso.use_connect = True
        chest.parent = torso
        chest.use_connect = False
        log('inserted Torso between', abdomen.name, 'and', chest.name)
    bpy.ops.object.mode_set(mode='OBJECT')
    log('bones:', ', '.join(b.name for b in rig.data.bones))


def action_fcurves(action):
    """Blender 4.4+/5.x slotted actions: yield the fcurves of every channelbag."""
    for layer in action.layers:
        for strip in layer.strips:
            for slot in action.slots:
                try:
                    bag = strip.channelbag(slot)
                except Exception:
                    bag = None
                if bag:
                    yield from bag.fcurves


def rewrite_walk_action(rig):
    actions = list(bpy.data.actions)
    if not actions:
        raise SystemExit('source file has no walk action')
    walk = actions[0]
    old_name = walk.name
    walk.name = 'Walk'
    for fcurve in action_fcurves(walk):
        path = fcurve.data_path
        for old, new in NAME_MAP.items():
            path = path.replace('pose.bones["%s"]' % old, 'pose.bones["%s"]' % new)
        if path != fcurve.data_path:
            fcurve.data_path = path
    walk.use_fake_user = True
    # Force the action slot to point at our (renamed) armature object.
    rig.animation_data_create()
    if rig.animation_data.action != walk:
        rig.animation_data.action = walk
    try:
        for slot in walk.slots:
            slot.target_id_type = 'OBJECT'
    except (AttributeError, TypeError):
        pass
    log('walk action', old_name, '->', walk.name, 'frames', tuple(walk.frame_range))


def reset_pose(rig):
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)


def author_idle(rig, name):
    """A 3 s, 24 fps loop. Arms leave the T-pose and hang by the sides."""
    scene = bpy.context.scene
    fps = 24
    scene.render.fps = fps
    start, end = 1, 73  # 72 frames = 3 s, frame 73 duplicates frame 1
    reset_pose(rig)

    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = action
    # A fresh action gets its slot on first assignment in 4.4+.
    try:
        rig.animation_data.action_slot = action.slots[0]
    except (AttributeError, IndexError):
        pass

    # Local bone axes (measured on the source rigs):
    #   upper arm local X = forward/back world axis -> negative lowers the arm
    #   forearm local Z = sideways axis -> negative bends the elbow forward
    #   hips local X = world X, local Y = world +Z, local Z = world -Y (forward)
    def q(axis, angle):
        from mathutils import Quaternion
        return Quaternion(axis, angle)

    def compose(*quats):
        out = q((1, 0, 0), 0)
        for item in quats:
            out = out @ item
        return out

    channels = {
        'Shoulder.L': 'rotation_quaternion', 'Shoulder.R': 'rotation_quaternion',
        'UpperArm.L': 'rotation_quaternion', 'UpperArm.R': 'rotation_quaternion',
        'LowerArm.L': 'rotation_quaternion', 'LowerArm.R': 'rotation_quaternion',
        'Wrist.L': 'rotation_quaternion', 'Wrist.R': 'rotation_quaternion',
        'Hips': 'rotation_quaternion', 'Abdomen': 'rotation_quaternion',
        'Torso': 'rotation_quaternion', 'Chest': 'rotation_quaternion',
        'Neck': 'rotation_quaternion', 'Head': 'rotation_quaternion',
        'UpperLeg.L': 'rotation_quaternion', 'UpperLeg.R': 'rotation_quaternion',
    }

    arms = {}
    for f in range(start, end + 1, 3):
        phase = (f - start) / (end - start) * math.tau
        sway = math.sin(phase)
        breath = math.sin(phase * 2)
        for side, sign in (('L', 1), ('R', -1)):
            arms[side] = {
                'Shoulder': compose(q((1, 0, 0), -.045 + .012 * sway)),
                'UpperArm': compose(q((1, 0, 0), -1.48 + .028 * sway),
                                    q((0, 1, 0), sign * .035)),
                'LowerArm': compose(q((0, 0, 1), -.20 + .035 * breath),
                                    q((1, 0, 0), -.03 * sway)),
                'Wrist': compose(q((0, 0, 1), -.035 + .015 * breath)),
            }

        rotations = {
            'Hips': compose(q((0, 0, 1), .020 * sway), q((1, 0, 0), .010 * breath)),
            'Abdomen': compose(q((1, 0, 0), -.008 * breath), q((0, 1, 0), .012 * sway)),
            'Torso': compose(q((1, 0, 0), .010 * breath), q((0, 1, 0), -.008 * sway)),
            'Chest': compose(q((1, 0, 0), .018 * breath), q((0, 1, 0), -.010 * sway)),
            'Neck': compose(q((1, 0, 0), -.010 * breath), q((0, 1, 0), .012 * sway)),
            'Head': compose(q((0, 1, 0), .055 * sway), q((0, 0, 1), .022 * math.sin(phase + 1.1)),
                            q((1, 0, 0), .018 * math.sin(phase * 2 + .6))),
            'UpperLeg.L': compose(q((1, 0, 0), .012 * sway)),
            'UpperLeg.R': compose(q((1, 0, 0), -.012 * sway)),
        }
        for side in ('L', 'R'):
            for bone, rotation in arms[side].items():
                rotations[bone + '.' + side] = rotation

        for bone, rotation in rotations.items():
            pb = rig.pose.bones[bone]
            pb.rotation_quaternion = rotation
        hips = rig.pose.bones['Hips']
        hips.location = (.006 * sway, .004 * breath, 0)

        for bone, data_path in channels.items():
            rig.pose.bones[bone].keyframe_insert(data_path=data_path, frame=f, group=bone)
        hips.keyframe_insert(data_path='location', frame=f, group='Hips')

    for fcurve in action_fcurves(action):
        for key in fcurve.keyframe_points:
            key.interpolation = 'LINEAR'

    scene.frame_start, scene.frame_end = start, end
    log('authored', action.name, 'frames', (start, end), 'fcurves', sum(1 for _ in action_fcurves(action)))
    return action


def subdivide_for_closeup(mesh, level=1):
    """Catmull-Clark the faceted sculpt into a close-up-quality date (< 30k tris).

    Subdivision interpolates the armature weights, UVs and vertex colours, so
    the shared rig, the Walk/Idle clips and the material-named face regions
    (createModelledFaceRig reads `*_escuro` / `*_boca` / `*_lingua` materials)
    all keep working after the edit. The modifier is applied so the exported
    GLB carries the rounded geometry, and the normals are smoothed.
    """
    mesh.modifiers.new('CloseupSubdiv', 'SUBSURF')
    subdiv = mesh.modifiers['CloseupSubdiv']
    subdiv.levels = level
    subdiv.render_levels = level
    subdiv.subdivision_type = 'CATMULL_CLARK'
    # Subsurf must sit above the armature (subdivide the base, then deform).
    # `modifiers.new` appends at the bottom, so move it to index 0 first.
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.modifier_move_to_index(modifier='CloseupSubdiv', index=0)
    log('modifier stack:', [(m.name, m.type) for m in mesh.modifiers])
    bpy.ops.object.modifier_apply(modifier='CloseupSubdiv')
    for polygon in mesh.data.polygons:
        polygon.use_smooth = True
    log('subdivided', mesh.name, '->', len(mesh.data.polygons), 'faces')


def export_glb(rig, mesh, output):
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 25
    bpy.context.scene.frame_set(1)
    bpy.ops.export_scene.gltf(
        filepath=output,
        export_format='GLB',
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
        export_skins=True,
        export_animations=True,
        export_animation_mode='ACTIONS',
        export_anim_single_armature=True,
        export_merge_animation='ACTION',
        export_nla_strips=False,
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_anim_slide_to_zero=True,
        export_materials='EXPORT',
        export_morph=False,
    )
    log('exported', output, os.path.getsize(output), 'bytes')


def verify_glb(path):
    with open(path, 'rb') as handle:
        data = handle.read()
    magic, version, length = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67, 'not a GLB'
    chunk_len, chunk_type = struct.unpack_from('<II', data, 12)
    doc = json.loads(data[20:20 + chunk_len].decode('utf-8'))
    joints = [doc['nodes'][i].get('name') for i in doc['skins'][0]['joints']]
    animations = [anim.get('name') for anim in doc.get('animations', [])]
    meshes = [mesh.get('name') for mesh in doc.get('meshes', [])]
    log('VERIFY joints:', ', '.join(joints))
    log('VERIFY animations:', animations)
    log('VERIFY meshes:', meshes)
    required = {'Root', 'Hips', 'Abdomen', 'Torso', 'Chest', 'Neck', 'Head',
                'Shoulder.L', 'UpperArm.L', 'LowerArm.L', 'Wrist.L', 'Thumb1.L',
                'Shoulder.R', 'UpperArm.R', 'LowerArm.R', 'Wrist.R', 'Thumb1.R',
                'UpperLeg.L', 'LowerLeg.L', 'Foot.L', 'Toe.L',
                'UpperLeg.R', 'LowerLeg.R', 'Foot.R', 'Toe.R'}
    missing = required - set(joints)
    assert not missing, 'missing joints: %s' % sorted(missing)
    lowered = {name.split('|')[-1] for name in animations}
    assert {'Walk', 'Idle', 'Idle_Neutral'} <= lowered, 'missing clips: %s' % animations
    assert len(meshes) == 1, 'expected one character mesh, got %s' % meshes
    return doc


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    key = argv[0] if argv else os.path.splitext(os.path.basename(bpy.data.filepath))[0]
    key = key.lower()
    if key not in OUTPUT_NAMES:
        raise SystemExit('usage: ... -- [cowgirl|roxo|topete], got %r' % key)
    output = os.path.join(OUTPUT_DIR, OUTPUT_NAMES[key] + '.glb')
    os.makedirs(OUTPUT_DIR, exist_ok=True)

    rig, mesh = find_rig_and_mesh()
    mesh.name = OUTPUT_NAMES[key]
    mesh.data.name = OUTPUT_NAMES[key]
    strip_scene(rig, mesh)
    rename_rig(rig, mesh)
    rewrite_walk_action(rig)
    author_idle(rig, 'Idle')
    author_idle(rig, 'Idle_Neutral')
    # Hand-authored park-date clips (T15), reproducible from this source file.
    sys.path.insert(0, os.path.join(ROOT, 'tools', 'blender'))
    import roxo_clips
    roxo_clips.author_all(rig)
    # Leave the armature on Walk so a re-export/frame preview is predictable.
    rig.animation_data.action = bpy.data.actions['Walk']
    subdivide_for_closeup(mesh)
    export_glb(rig, mesh, output)
    verify_glb(output)


main()
