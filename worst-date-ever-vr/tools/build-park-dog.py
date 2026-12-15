"""Export Isadora's Dalmatian as one skinned, vertex-coloured GLB.

blender --factory-startup -b assets/cachorro-parque-npc.blend --python tools/build-park-dog.py
node tools/normalize-characters.mjs dalmatian   # grounds Idle/Walk/Wag (the Walk lifted every paw 4 cm)
node scripts/optimize-assets.mjs venues

Shipped dog: the current .blend rebuilds at 75k triangles (shipped: 21k), so the
Squat clip (poop event, src/date/venue.js) was grafted onto the shipped GLB
instead of replacing it: export to a scratch path, then
  node tools/graft-glb-clip.mjs public/assets/park/dalmatian.glb <scratch>.glb Squat public/assets/park/dalmatian.glb
  node scripts/optimize-assets.mjs ensure public/assets/park/dalmatian.glb
"""

import math
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector

OUTPUT = Path(__file__).resolve().parent.parent / 'public/assets/park/dalmatian.glb'
RIG = bpy.data.objects['Dalmata_Rig']
BODY = bpy.data.objects['Dalmata_Corpo']
WHITE = (.9301, .7913, .6445, 1)
SPOT = (.0437, .0252, .0222, 1)


def base_color(material):
    return next(node for node in material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED').inputs['Base Color']


def paint(obj, palette):
    mesh = obj.data
    colors = [tuple(base_color(material).default_value) for material in mesh.materials]
    spots = mesh.attributes.get('pinta')
    attribute = mesh.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
    for face in mesh.polygons:
        for index in face.loop_indices:
            if spots is None:
                tint = colors[face.material_index]
            else:
                value = spots.data[mesh.loops[index].vertex_index].value
                # Same mask as Isa's material: Map Range .97-1.03 feeds the
                # mix factor, and the high side is the white coat.
                blend = 1 - min(1, max(0, (value - .97) / .06))
                tint = tuple(light + (dark - light) * blend for light, dark in zip(WHITE, SPOT))
            attribute.data[index].color = tint
    mesh.color_attributes.active_color = attribute
    mesh.color_attributes.render_color_index = list(mesh.color_attributes).index(attribute)
    mesh.materials.clear()
    mesh.materials.append(palette)
    for face in mesh.polygons:
        face.material_index = 0


def join_skin():
    RIG.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    palette = bpy.data.materials.new('DalmatianPalette')
    palette.use_nodes = True
    base_color(palette).default_value = (1, 1, 1, 1)
    paint(BODY, palette)
    bpy.ops.object.select_all(action='DESELECT')
    BODY.select_set(True)
    bpy.context.view_layer.objects.active = BODY
    # Lossless asset policy (docs/perf-lossless-2026-12-07.md): no decimation,
    # no texture downscaling. Geometry ships exactly as authored.

    # Rigid facial accessories and collar join the skinned mesh with unit
    # weights on their authored bone. Use the rest transform before reparenting.
    depsgraph = bpy.context.evaluated_depsgraph_get()
    parts = []
    for source in bpy.data.collections['Dalmata'].objects:
        if source.parent_type != 'BONE' or source.type != 'MESH':
            continue
        # One subdivision is enough for details only a few centimetres wide.
        for modifier in source.modifiers:
            if modifier.type == 'SUBSURF':
                modifier.levels = min(1, modifier.levels)
        bpy.context.view_layer.update()
        mesh = bpy.data.meshes.new_from_object(source.evaluated_get(depsgraph))
        mesh.transform(BODY.matrix_world.inverted() @ source.matrix_world)
        part = bpy.data.objects.new('Skin_' + source.name, mesh)
        parts.append((part, source.parent_bone))
    for part, bone in parts:
        bpy.context.collection.objects.link(part)
        part.matrix_world = BODY.matrix_world
        part.vertex_groups.new(name=bone).add(list(range(len(part.data.vertices))), 1, 'REPLACE')
        paint(part, palette)
        part.select_set(True)
    bpy.ops.object.join()
    RIG.data.pose_position = 'POSE'


def turn(bone, axis, angle):
    """Pose `bone` about a world-ish axis in its own rotation mode.

    Isa's Idle (Feliz_Parado) and Walk are keyed in Euler. Switching the bones
    to quaternion mode made the exporter drop those Euler keys, so the dog's
    idle shipped as a frozen pose. Returns the data path to key.
    """
    local_axis = bone.bone.matrix_local.to_quaternion().inverted() @ Vector(axis)
    rotation = Quaternion(local_axis, angle)
    if bone.rotation_mode == 'QUATERNION':
        bone.rotation_quaternion = rotation
        return 'rotation_quaternion'
    if bone.rotation_mode == 'AXIS_ANGLE':
        bone.rotation_mode = 'QUATERNION'
        bone.rotation_quaternion = rotation
        return 'rotation_quaternion'
    bone.rotation_euler = rotation.to_euler(bone.rotation_mode)
    return 'rotation_euler'


def author(name, frames):
    animation = RIG.animation_data
    action = bpy.data.actions.new(name)
    animation.action = action
    action.use_fake_user = True
    for frame, sit, wag in frames:
        # Swivel the haunches down and fold the rear legs. Counter-rotate
        # the chest to keep the shoulders upright above planted front paws.
        root = RIG.pose.bones['root']
        root.location = root.bone.matrix_local.to_quaternion().inverted() @ Vector((0, 0, -.185 * sit))
        root.keyframe_insert(data_path='location', frame=frame)
        rotations = {'quadril': -.95 * sit, 'peito': .95 * sit,
                     'coxa.BL': -.23 * sit, 'coxa.BR': -.23 * sit,
                     'canela.BL': 1.81 * sit, 'canela.BR': 1.81 * sit,
                     'pata.BL': -.63 * sit, 'pata.BR': -.63 * sit}
        for bone, angle in rotations.items():
            pose = RIG.pose.bones[bone]
            pose.keyframe_insert(data_path=turn(pose, (1, 0, 0), angle), frame=frame)
        for bone, angle in [('rabo.1', wag), ('rabo.2', wag * .52), ('cabeca', wag * .12)]:
            pose = RIG.pose.bones[bone]
            pose.keyframe_insert(data_path=turn(pose, (0, 0, 1), angle), frame=frame)


def key_rotation(pose, frame):
    path = 'rotation_quaternion' if pose.rotation_mode == 'QUATERNION' else 'rotation_euler'
    pose.keyframe_insert(data_path=path, frame=frame)


def aim(pose, target):
    """Point `pose`'s +Y (head -> tail) at world point `target`, keeping its
    head in place (sets pose.matrix; Euler bones keep their Euler mode)."""
    bpy.context.view_layer.update()
    current = RIG.matrix_world @ pose.matrix
    head = current.translation
    along = (current.to_3x3() @ Vector((0, 1, 0))).normalized()
    swing = along.rotation_difference((Vector(target) - head).normalized())
    world = Matrix.Translation(head) @ (swing.to_matrix() @ current.to_3x3()).to_4x4()
    pose.matrix = RIG.matrix_world.inverted() @ world
    bpy.context.view_layer.update()


def two_bone(upper, lower, foot, pole):
    """Place the end of `lower` at world point `foot`, bending toward `pole`."""
    bpy.context.view_layer.update()
    a, b = RIG.pose.bones[upper], RIG.pose.bones[lower]
    hip = (RIG.matrix_world @ a.matrix).translation
    l1, l2 = a.bone.length, b.bone.length
    line = Vector(foot) - hip
    d = max(abs(l1 - l2) + 1e-3, min(l1 + l2 - 1e-3, line.length))
    line.normalize()
    bend = Vector(pole) - Vector(pole).project(line)
    bend.normalize()
    along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    knee = hip + line * along + bend * max(0.0, l1 * l1 - along * along) ** .5
    aim(a, knee)
    aim(b, foot)


def author_squat():
    """Squat (defecation posture), a 32-frame loop held while the poop drops.

    Reference (REFERENCES.md, "Dog squat"): rear end lowered and tucked, back
    rounded up into a hump, tail lifted clear of the rump, hind feet stepped
    forward under the belly with the stifles bent, front legs straight and
    planted, head level. The loop only adds a straining tremble in the
    haunches and a small tail flick, so it can be held indefinitely; the
    runtime crossfades into it (park-scene.js setClip, 0.22 s)."""
    animation = RIG.animation_data
    action = bpy.data.actions.new('Squat')
    animation.action = action
    action.use_fake_user = True
    names = ['root', 'quadril', 'peito', 'pescoco', 'cabeca', 'rabo.1', 'rabo.2'] + [
        part + side for side in ('.FL', '.FR', '.BL', '.BR') for part in ('coxa', 'canela', 'pata')]
    for frame in range(1, 34, 2):
        phase = (frame - 1) * math.tau / 32
        strain = .012 * math.sin(phase * 2)
        for name in names:
            pose = RIG.pose.bones[name]
            pose.location = (0, 0, 0)
            if pose.rotation_mode == 'QUATERNION':
                pose.rotation_quaternion = (1, 0, 0, 0)
            else:
                pose.rotation_euler = (0, 0, 0)
        root = RIG.pose.bones['root']
        root.location = root.bone.matrix_local.to_quaternion().inverted() @ Vector((0, .02, -.11 + strain))
        # Rear tips down about the hips' far end; the front half tips back
        # the other way, leaving the back humped over the middle.
        for bone, angle in (('quadril', -.42), ('peito', .62), ('pescoco', -.12), ('cabeca', -.08)):
            turn(RIG.pose.bones[bone], (1, 0, 0), angle)
        bpy.context.view_layer.update()
        # Tail up and curled over: point it up-and-back, the tip forward.
        rabo = RIG.pose.bones['rabo.1']
        base = (RIG.matrix_world @ rabo.matrix).translation
        flick = .03 * math.sin(phase)
        aim(rabo, base + Vector((flick, .05, .16)))
        tip = (RIG.matrix_world @ rabo.matrix @ Vector((0, rabo.bone.length, 0)))
        aim(RIG.pose.bones['rabo.2'], tip + Vector((flick * 2, -.04, .15)))
        # Front legs straight down onto their rest paws.
        for side, x in (('FL', .11), ('FR', -.11)):
            two_bone('coxa.' + side, 'canela.' + side, (x, -.20, .06), (0, 1, 0))
            aim(RIG.pose.bones['pata.' + side], (x, -.30, .03))
        # Hind feet forward under the belly, stifles forward, hocks low.
        for side, x in (('BL', .13), ('BR', -.13)):
            two_bone('coxa.' + side, 'canela.' + side, (x, .17, .06), (0, -1, .2))
            aim(RIG.pose.bones['pata.' + side], (x, .07, .03))
        for name in names:
            pose = RIG.pose.bones[name]
            key_rotation(pose, frame)
        root.keyframe_insert(data_path='location', frame=frame)


def main():
    join_skin()
    idle = bpy.data.actions['Feliz_Parado']
    idle.name = 'Idle'
    bpy.data.actions['Andar'].name = 'Walk'
    # Joint limits are editor aids. The authored crouch intentionally folds
    # farther than the standing/walk constraints allow.
    for bone in RIG.pose.bones:
        for constraint in list(bone.constraints):
            bone.constraints.remove(constraint)
    author('Sit', [(f, 1, .25 * math.sin((f - 1) * math.tau / 16)) for f in range(1, 34, 2)])
    author('Wag', [(f, 0, .53 * math.sin((f - 1) * math.tau / 12)) for f in range(1, 26, 2)])
    author_squat()
    RIG.animation_data.action = idle
    bpy.context.scene.frame_set(1)
    bpy.ops.object.select_all(action='DESELECT')
    BODY.select_set(True)
    RIG.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format='GLB', use_selection=True,
                              export_lights=False, export_cameras=False, export_skins=True,
                              export_vertex_color='ACTIVE', export_animation_mode='ACTIONS',
                              export_anim_single_armature=True, export_force_sampling=True,
                              export_anim_slide_to_zero=True, export_optimize_animation_size=True)


main()
