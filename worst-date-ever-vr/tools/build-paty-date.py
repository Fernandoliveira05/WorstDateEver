"""Rig Isadora's Paty (paty-suavizada.blend) as the Bia date model.

blender --factory-startup -b assets/source/characters/paty-suavizada.blend \
  --python tools/build-paty-date.py
node tools/optimize-cantina.mjs --keep-floats public/assets/bedroom/Characters/Bia.glb
node tools/normalize-characters.mjs Bia   # spec scale/origin, Walk, grounding

tools/normalize-characters.mjs then brings the export to tools/character-spec.json:
real-world scale by skeleton, soles on the origin, the shared teammate Walk
(the procedural one in build-venue-npc.py never plants a foot) and per-frame
grounding of the standing clips.

Paty is a sculpted, chibi-proportioned figure (6.6 Blender units, head about a
third of the height) with a posed left arm holding her phone and the right
hand on the hip. The skeleton uses the venue-character bone names and clips
(tools/build-venue-npc.py), placed from her own landmarks: every joint is
measured from the part bounds, the elbows are the arm vertex farthest from
the shoulder-wrist line, and the arms are skinned along that polyline.
"""

import importlib.util
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.geometry import intersect_point_line

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('venue_npc', HERE / 'build-venue-npc.py')
npc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(npc)

OBJECTS = bpy.data.objects
PIVOT = OBJECTS['Paty · pivô da personagem']
HEIGHT = 1.62  # tools/normalize-characters.mjs sets the final scale from the Neck joint
DEPSGRAPH = bpy.context.evaluated_depsgraph_get()


def normalise():
    """Scale the figure to metres, feet on the ground, facing -Y."""
    for obj in [o for o in bpy.context.scene.objects if o.type == 'MESH' and max(o.dimensions) >= 20]:
        bpy.data.objects.remove(obj)
    stray = OBJECTS.get('Cube')
    if stray and stray.parent is None:
        bpy.data.objects.remove(stray)
    parts = [obj for obj in PIVOT.children if obj.type in {'MESH', 'CURVE'}]
    top = max(npc.box(obj)[1].z for obj in parts)
    PIVOT.scale = PIVOT.scale * (HEIGHT / top)
    bpy.context.view_layer.update()
    low = min(npc.box(obj)[0].z for obj in parts)
    PIVOT.location.z -= low
    bpy.context.view_layer.update()
    return parts


def part(name):
    return OBJECTS[name]


def world_vertices(obj):
    mesh = obj.evaluated_get(DEPSGRAPH).to_mesh()
    points = [obj.matrix_world @ v.co for v in mesh.vertices]
    obj.evaluated_get(DEPSGRAPH).to_mesh_clear()
    return points


def landmarks():
    head_low, head_high = npc.box(part('Rosto'))
    neck_low, neck_high = npc.box(part('Pescoço'))
    hips_low, hips_high = npc.box(part('Calça · quadril'))
    shirt_low, shirt_high = npc.box(part('Blusa · corpo'))
    marks = {
        'neck': Vector((0, (neck_low.y + neck_high.y) / 2, neck_low.z + (neck_high.z - neck_low.z) * .25)),
        'head': Vector((0, (neck_low.y + neck_high.y) / 2, head_low.z + (head_high.z - head_low.z) * .18)),
        'top': Vector((0, 0, head_high.z)),
        'hips': Vector((0, (hips_low.y + hips_high.y) / 2, hips_low.z + (hips_high.z - hips_low.z) * .55)),
        'chest': Vector((0, (shirt_low.y + shirt_high.y) / 2, shirt_low.z + (shirt_high.z - shirt_low.z) * .55)),
    }
    for side, leg_name, shoe_name in [('L', 'direita', 'direito'), ('R', 'esquerda', 'esquerdo')]:
        leg_low, leg_high = npc.box(part('Calça · perna ' + leg_name))
        shoe_low, shoe_high = npc.box(part('Sapato · ' + shoe_name))
        x = (leg_low.x + leg_high.x) / 2
        marks['hip.' + side] = Vector((x, marks['hips'].y, marks['hips'].z - (hips_high.z - hips_low.z) * .15))
        marks['ankle.' + side] = Vector((x, (shoe_low.y + shoe_high.y) / 2 + .02, shoe_high.z * .8))
        marks['knee.' + side] = marks['hip.' + side].lerp(marks['ankle.' + side], .5) + Vector((0, -.015, 0))
        marks['toe.' + side] = Vector((x, shoe_low.y + .01, shoe_low.z + .02))
        marks['ball.' + side] = marks['ankle.' + side].lerp(marks['toe.' + side], .6)
    arms = {'L': ('Braço direito · mão na cintura', 'Mão direita · apoiada'),
            'R': ('Braço esquerdo · celular', 'Mão esquerda · segurando o celular')}
    for side, (arm_name, hand_name) in arms.items():
        sign = 1 if side == 'L' else -1
        sleeve_low, sleeve_high = npc.box(part('Manga ' + ('direita' if side == 'L' else 'esquerda')))
        shoulder = Vector((sign * (abs(sleeve_low.x if sign < 0 else sleeve_high.x) * .45 + .02),
                           (sleeve_low.y + sleeve_high.y) / 2, sleeve_high.z - .035))
        hand = npc.centre(part(hand_name))
        points = world_vertices(part(arm_name))
        wrist = min(points, key=lambda p: (p - hand).length)
        wrist = wrist.lerp(hand, .35)

        def bend(p):
            closest, _ = intersect_point_line(p, shoulder, wrist)
            return (p - closest).length

        elbow = max(points, key=bend)
        # The farthest vertex is on the elbow's outer skin; move half-way in.
        closest, _ = intersect_point_line(elbow, shoulder, wrist)
        elbow = elbow.lerp(closest, .45)
        marks['clavicle.' + side] = Vector((sign * .04, shoulder.y, shoulder.z - .01))
        marks['shoulder.' + side] = shoulder
        marks['elbow.' + side] = elbow
        marks['wrist.' + side] = wrist
        marks['finger.' + side] = hand + (hand - wrist).normalized() * .03
    for side, eye, brow in [('L', 'Olho direito', 'Sobrancelha direita'), ('R', 'Olho esquerdo', 'Sobrancelha esquerda')]:
        marks['eye.' + side] = npc.centre(part(eye))
        marks['brow.' + side] = npc.centre(part(brow))
    marks['mouth'] = npc.centre(part('Abertura da boca'))
    return marks


def create_rig(m):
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

    up = Vector((0, 0, 1))
    spine = (m['chest'] - m['hips'])
    bone('Root', (0, 0, .02), (0, 0, .2))
    bone('Hips', m['hips'], m['hips'] + spine * .2, 'Root')
    bone('Abdomen', m['hips'] + spine * .2, m['hips'] + spine * .5, 'Hips')
    bone('Torso', m['hips'] + spine * .5, m['chest'], 'Abdomen')
    bone('Chest', m['chest'], m['neck'], 'Torso')
    bone('Neck', m['neck'], m['head'], 'Chest')
    bone('Head', m['head'], m['top'], 'Neck')
    for side in ('L', 'R'):
        bone('Shoulder.' + side, m['clavicle.' + side], m['shoulder.' + side], 'Chest')
        bone('UpperArm.' + side, m['shoulder.' + side], m['elbow.' + side], 'Shoulder.' + side)
        bone('LowerArm.' + side, m['elbow.' + side], m['wrist.' + side], 'UpperArm.' + side)
        bone('Wrist.' + side, m['wrist.' + side], m['finger.' + side], 'LowerArm.' + side)
        finger = m['finger.' + side]
        bone('Middle2.' + side, finger, finger + (finger - m['wrist.' + side]).normalized() * .03, 'Wrist.' + side)
        bone('UpperLeg.' + side, m['hip.' + side], m['knee.' + side], 'Hips')
        bone('LowerLeg.' + side, m['knee.' + side], m['ankle.' + side], 'UpperLeg.' + side)
        bone('Foot.' + side, m['ankle.' + side], m['ball.' + side], 'LowerLeg.' + side)
        bone('Toe.' + side, m['ball.' + side], m['toe.' + side], 'Foot.' + side)
        bone('FaceEye.' + side, m['eye.' + side], m['eye.' + side] + up * .04, 'Head')
        bone('FaceBrow.' + side, m['brow.' + side], m['brow.' + side] + up * .04, 'Head')
    bone('FaceMouth', m['mouth'], m['mouth'] + up * .04, 'Head')
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


def weights(m):
    def along(p, side):
        """Blend upper/lower arm along the shoulder-elbow-wrist polyline."""
        shoulder, elbow, wrist = (m[k + '.' + side] for k in ('shoulder', 'elbow', 'wrist'))
        _, t_upper = intersect_point_line(p, shoulder, elbow)
        _, t_lower = intersect_point_line(p, elbow, wrist)
        if t_lower > .12:
            return [('LowerArm.' + side, 1)]
        if t_upper < .82:
            return [('UpperArm.' + side, 1)]
        blend = min(1, max(0, (t_lower + .12) / .24))
        return [('UpperArm.' + side, 1 - blend), ('LowerArm.' + side, blend)]

    def leg(p, side):
        hip, knee = m['hip.' + side], m['knee.' + side]
        if p.z > hip.z + .02:
            return [('Hips', 1)]
        if p.z > hip.z - .05:
            w = (hip.z + .02 - p.z) / .07
            return [('Hips', 1 - w), ('UpperLeg.' + side, w)]
        return npc.mix('LowerLeg.' + side, 'UpperLeg.' + side, p.z, knee.z - .04, knee.z + .04)

    def assign(name, p, centre):
        side = 'L' if centre.x > 0 else 'R'
        if name.startswith(('Olho', 'Reflexo')):
            return [('FaceEye.' + side, 1)]
        if name.startswith('Sobrancelha'):
            return [('FaceBrow.' + side, 1)]
        if name.startswith(('Lábio', 'Abertura da boca')):
            return [('FaceMouth', 1)]
        if name.startswith(('Mão', 'Celular', 'Câmera')):
            return [('Wrist.' + side, 1)]
        if name.startswith('Braço') or name.startswith(('Manga', 'Bainha da manga')):
            # Sleeves hug the shoulder; the bare arm follows the polyline.
            point_side = 'L' if p.x > 0 else 'R'
            if name.startswith(('Manga', 'Bainha')) and abs(p.x) < abs(m['shoulder.' + point_side].x) - .01:
                return [('Chest', 1)]
            return along(p, point_side)
        if name.startswith('Tatuagem'):
            return along(p, 'L')
        if name.startswith(('Rosto', 'Nariz', 'Orelha', 'Coroa', 'Franja', 'Mecha', 'Onda')):
            return [('Head', 1)]
        if name.startswith('Pescoço'):
            return npc.mix('Neck', 'Head', p.z, m['head'].z - .02, m['head'].z + .03)
        if name.startswith(('Sapato', 'Solado')):
            return [('Foot.' + side, 1)]
        if name.startswith(('Calça', 'Barra dobrada')):
            point_side = 'L' if p.x > 0 else 'R'
            return leg(p, point_side)
        # Shirt, collar, buttons.
        return npc.mix('Hips', 'Chest', p.z, m['hips'].z + .02, m['chest'].z)

    return assign


def main():
    parts = normalise()
    marks = landmarks()
    rig = create_rig(marks)
    # The modelled phone stays in her hand; it is part of who she is.
    body = npc.build_mesh(rig, parts, weights(marks), name='Bia', keep=('Celular',))
    # The sculpt is ~60k triangles at subdivision 1; the date budget is ~30k.
    bpy.context.view_layer.objects.active = body
    decimate = body.modifiers.new('Date triangle budget', 'DECIMATE')
    decimate.ratio = .5
    bpy.ops.object.modifier_move_to_index(modifier=decimate.name, index=0)
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    body.location.z = 0
    rig.location.z = 0
    npc.author_clips(rig)
    npc.export_character(rig, body, 'Bia')


main()
