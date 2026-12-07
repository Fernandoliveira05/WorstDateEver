"""Skin the venue character sheets' Blender models and export shared clip names.

blender --factory-startup -b assets/source/characters/japones-01-kenji-garcom.blend \
  --python tools/build-venue-npc.py -- Kenji
node tools/optimize-cantina.mjs --keep-floats public/assets/bedroom/Characters/Kenji.glb
node tools/normalize-characters.mjs Kenji   # spec scale/origin, Walk, grounding, hand bones

The Walk authored below swings stiff legs from a fixed hip and never plants a
foot; tools/normalize-characters.mjs replaces it with the teammate-authored gait
mapped onto this rig (tools/character-spec.json clipSources), scales the export
to real-world size from the Neck joint and grounds every standing clip.
"""

import math
from pathlib import Path
import sys

import bpy
from mathutils import Quaternion, Vector

NAME = sys.argv[-1]
OUT = Path(__file__).resolve().parent.parent / 'public/assets/bedroom/Characters'
OBJECTS = bpy.data.objects
SCENE = bpy.context.scene


def sources():
    pivot = OBJECTS['Cabeça'].parent
    return [obj for obj in pivot.children if obj.type in {'MESH', 'CURVE'}]
NEUTRAL = Quaternion()
X = Vector((1, 0, 0))
Z = Vector((0, 0, 1))


def box(obj):
    points = [obj.matrix_world @ Vector(point) for point in obj.bound_box]
    return [Vector(fn(point[axis] for point in points) for axis in range(3)) for fn in (min, max)]


def centre(obj):
    low, high = box(obj)
    return (low + high) / 2


def create_rig():
    armature = bpy.data.armatures.new('CharacterArmature')
    rig = bpy.data.objects.new('CharacterArmature', armature)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')

    def bone(name, head, tail, parent=None):
        item = armature.edit_bones.new(name)
        item.head, item.tail = head, tail
        if parent:
            item.parent = armature.edit_bones[parent]
        item.align_roll((0, -1, 0))
        return item

    bone('Root', (0, 0, .05), (0, 0, .26))
    bone('Hips', (0, 0, .88), (0, 0, .99), 'Root')
    bone('Abdomen', (0, 0, .99), (0, 0, 1.12), 'Hips')
    bone('Torso', (0, 0, 1.12), (0, 0, 1.22), 'Abdomen')
    bone('Chest', (0, 0, 1.22), (0, 0, 1.42), 'Torso')
    bone('Neck', (0, 0, 1.42), (0, 0, 1.55), 'Chest')
    bone('Head', (0, 0, 1.55), (0, 0, 1.98), 'Neck')
    for side, sign, suffix in [('R', -1, ''), ('L', 1, '.001')]:
        hand = centre(OBJECTS['Mão' + suffix])
        bent = hand.y < -.18
        shoulder = Vector((sign * .23, 0, 1.37))
        elbow = Vector((sign * .305, .012, 1.16 if bent else 1.19))
        wrist = hand.lerp(elbow, .27)
        finger = hand.lerp(wrist, -.66)
        bone('Shoulder.' + side, (sign * .10, 0, 1.38), shoulder, 'Chest')
        bone('UpperArm.' + side, shoulder, elbow, 'Shoulder.' + side)
        bone('LowerArm.' + side, elbow, wrist, 'UpperArm.' + side)
        bone('Wrist.' + side, wrist, finger, 'LowerArm.' + side)
        bone('Middle2.' + side, finger, finger.lerp(wrist, -.18), 'Wrist.' + side)
        x = sign * .134
        bone('UpperLeg.' + side, (x, 0, .88), (x, 0, .53), 'Hips')
        bone('LowerLeg.' + side, (x, 0, .53), (x, 0, .16), 'UpperLeg.' + side)
        bone('Foot.' + side, (x, 0, .16), (x, -.13, .09), 'LowerLeg.' + side)
        bone('Toe.' + side, (x, -.13, .09), (x, -.22, .09), 'Foot.' + side)
        for part, source_name in [('FaceEye', 'Olho'), ('FaceBrow', 'Sobrancelha')]:
            pos = centre(OBJECTS[source_name + suffix])
            bone(part + '.' + side, pos, pos + Vector((0, 0, .075)), 'Head')
    mouth = OBJECTS.get('Boca aberta') or OBJECTS.get('Sorriso')
    pos = centre(mouth)
    bone('FaceMouth', pos, pos + Vector((0, 0, .075)), 'Head')
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


def mix(a, b, value, low, high):
    weight = min(1, max(0, (value - low) / (high - low)))
    return [(a, 1 - weight), (b, weight)]


def face_bone(name, p):
    side = 'L' if p.x > 0 else 'R'
    if name.startswith(('Olho', 'Reflexo do olho', 'Cílio')):
        return 'FaceEye.' + side
    if name.startswith('Sobrancelha'):
        return 'FaceBrow.' + side
    if name.startswith(('Boca', 'Sorriso', 'Dentes', 'Língua', 'Lábio')):
        return 'FaceMouth'
    return None


def assign(name, p, source_centre):
    side = 'L' if source_centre.x > 0 else 'R'
    arm = 'UpperArm.' + side
    forearm = 'LowerArm.' + side
    wrist = 'Wrist.' + side
    face = face_bone(name, source_centre)
    if face:
        return [(face, 1)]
    if name.startswith(('Manga longa', 'Braço')):
        if source_centre.y < -.09 and p.y < -.065:
            return [(forearm, 1)]
        return mix(forearm, arm, p.z, 1.14, 1.29)
    if name.startswith(('Manga curta', 'Bainha manga')):
        return [(arm, 1)]
    if name.startswith('Punho elástico'):
        return [(forearm, 1)]
    if name.startswith(('Mão', 'Polegar')):
        return [(wrist, 1)]
    if source_centre.z > 1.51 or name.startswith(('Cabelo', 'Orelha', 'Franja', 'Cacho', 'Trança', 'Boné', 'Aba do boné')):
        return [('Head', 1)]
    if name.startswith('Pescoço'):
        return [('Neck', 1)]
    if name.startswith(('Sapato', 'Tênis', 'Sandália', 'Sola', 'Meia', 'Fivela')):
        return [('Foot.' + side, 1)]
    if name.startswith(('Perna', 'Calça • perna')):
        return mix('LowerLeg.' + side, 'UpperLeg.' + side, p.z, .45, .62)
    if name.startswith('Saia'):
        # A skirt follows the thigh at the hem and the pelvis at the waist.
        side = 'L' if p.x > 0 else 'R'
        return mix('UpperLeg.' + side, 'Hips', p.z, .76, .96)
    if source_centre.z < .22:
        return [('Foot.' + side, 1)]
    return mix('Hips', 'Chest', p.z, .86, 1.33)


def build_mesh(rig, source_objects=None, assign_weights=None, name=None, keep=()):
    source_objects = source_objects or sources()
    assign_weights = assign_weights or assign
    palette = bpy.data.materials.new('NPCBody')
    palette.diffuse_color = (1, 1, 1, 1)
    face_palette = bpy.data.materials.new('NPCFace')
    face_palette.diffuse_color = (1, 1, 1, 1)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    loose = ('Bandeja', 'Copo', 'Caneca', 'Base da caneca', 'Borda da caneca', 'Espuma',
             'Alça da caneca', 'Chopp', 'Chope', 'Bloco', 'Páginas', 'Espiral', 'Lápis', 'Caneta',
             'Celular', 'Fatia de limão', 'Gelo', 'Garrafa', 'Taça', 'Guardanapo na mão')
    pieces = []
    for source in source_objects:
        if (source.name.startswith(loose) and not source.name.startswith(keep)) or not source.visible_get():
            continue
        # Retain the sculpted shape with the authored low subdivision.
        for modifier in source.modifiers:
            if modifier.type == 'SUBSURF':
                modifier.levels = min(1, modifier.levels)
        bpy.context.view_layer.update()
        mesh = bpy.data.meshes.new_from_object(source.evaluated_get(depsgraph))
        if not mesh.polygons:
            continue
        mesh.transform(source.matrix_world)
        obj = bpy.data.objects.new('Skin_' + source.name, mesh)
        bpy.context.collection.objects.link(obj)
        center = centre(source)
        colors = [tuple(material.diffuse_color) for material in mesh.materials]
        for i, material in enumerate(mesh.materials):
            if material.use_nodes:
                shader = next((node for node in material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED'), None)
                if shader:
                    colors[i] = tuple(shader.inputs['Base Color'].default_value)
        col = mesh.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
        for face in mesh.polygons:
            for index in face.loop_indices:
                col.data[index].color = (*colors[face.material_index][:3], 1) if colors else (1, 1, 1, 1)
        mesh.color_attributes.active_color = col
        mesh.color_attributes.render_color_index = list(mesh.color_attributes).index(col)
        mesh.materials.clear()
        mesh.materials.append(face_palette if face_bone(source.name, center) else palette)
        groups = {}
        for vertex in mesh.vertices:
            for bone, weight in assign_weights(source.name, vertex.co, center):
                if weight <= 0:
                    continue
                if bone not in groups:
                    groups[bone] = obj.vertex_groups.new(name=bone)
                groups[bone].add([vertex.index], weight, 'REPLACE')
        pieces.append(obj)
    bpy.ops.object.select_all(action='DESELECT')
    for piece in pieces:
        piece.select_set(True)
    bpy.context.view_layer.objects.active = pieces[0]
    bpy.ops.object.join()
    body = bpy.context.object
    body.name = name or NAME
    body.parent = rig
    body.modifiers.new('Shared skeleton', 'ARMATURE').object = rig
    body.location.z = -.05
    rig.location.z = -.05
    body.location.z = 0
    return body


def author(rig, name, duration, sample):
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = action
    for pose in rig.pose.bones:
        pose.rotation_mode = 'QUATERNION'
        pose.rotation_quaternion = NEUTRAL
    for frame in range(1, duration + 2, 3):
        phase = math.tau * (frame - 1) / duration
        for bone, (axis, angle) in sample(phase).items():
            pose = rig.pose.bones[bone]
            local_axis = pose.bone.matrix_local.to_quaternion().inverted() @ axis
            pose.rotation_quaternion = Quaternion(local_axis, angle)
            pose.keyframe_insert(data_path='rotation_quaternion', frame=frame)


def idle(t):
    return {'Chest': (X, .024 * math.sin(t)), 'Head': (Z, .05 * math.sin(t)),
            'UpperArm.L': (X, .022 * math.sin(t)), 'UpperArm.R': (X, -.025 * math.sin(t))}


def walk(t):
    stride = math.sin(t)
    pose = idle(t)
    for side, value in [('L', stride), ('R', -stride)]:
        pose['UpperLeg.' + side] = (X, .52 * value)
        pose['LowerLeg.' + side] = (X, -.42 * max(0, -value))
        pose['UpperArm.' + side] = (X, -.32 * value)
        pose['Foot.' + side] = (X, .12 * value)
    return pose


def gesture(t, name):
    peak = (1 - math.cos(t)) / 2
    pose = idle(t)
    if name == 'Sit':
        for side in ('L', 'R'):
            pose['UpperLeg.' + side] = (X, -1.39 * peak)
            pose['LowerLeg.' + side] = (X, 1.32 * peak)
    elif name == 'Talk':
        pose['Head'] = (X, .065 * math.sin(t * 3))
    elif name == 'React':
        pose['Chest'] = (X, -.21 * peak)
        pose['Head'] = (X, -.15 * peak)
    else:
        pose['UpperArm.L'] = (X, -.72 * peak)
        pose['LowerArm.L'] = (X, -.92 * peak)
        if name == 'Wave':
            pose['Wrist.L'] = (Z, .33 * math.sin(t * 3) * peak)
        elif name == 'Drink':
            pose['Head'] = (X, -.18 * peak)
        else:
            pose['Head'] = (X, .18 * peak)
    return pose


def author_clips(rig):
    """The clip set every venue character exports (see src/date/venue.js)."""
    SCENE.render.fps = 24
    author(rig, 'Idle', 72, idle)
    author(rig, 'Walk', 30, walk)
    for name in ('Sit', 'Talk', 'Wave', 'Eat', 'Drink', 'React'):
        author(rig, name, 48, lambda t, name=name: gesture(t, name))
    rig.animation_data.action = bpy.data.actions['Idle']
    SCENE.frame_set(1)


def export_character(rig, body, name):
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    rig.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(OUT / (name + '.glb')), export_format='GLB',
                              use_selection=True, export_animations=True, export_skins=True,
                              export_animation_mode='ACTIONS', export_vertex_color='ACTIVE',
                              export_anim_slide_to_zero=True, export_optimize_animation_size=True)


def main():
    rig = create_rig()
    body = build_mesh(rig)
    author_clips(rig)
    export_character(rig, body, NAME)


if __name__ == '__main__':
    main()
