"""Export the authored Japanese restaurant and its gameplay layout with Blender.

blender --factory-startup -b assets/cenarios/japones.blend --python tools/build-sushi-scene.py
node tools/optimize-cantina.mjs --max-texture 2048 public/assets/sushi/{room,props}.glb

The static room is one mesh with one lightmap atlas: Cycles bakes the
artist's own lanterns, LED strip, sign spot and shoji glow, and the result is
graded with the file's AgX view/look (tools/bake_venue_light.py). The paper
lanterns are exported as a separate flat emissive mesh; in the bake the
authored lantern shades stay in place and shape their bulbs' light.
"""

import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bake_venue_light import bake_lightmap, finish_lightmapped, unwrap_lightmap

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / 'public/assets/sushi'
Z_OFFSET = .13  # Keep the main tabletop's centre at the indoor interaction anchor.
TOP = .77
LIGHTMAP_SIZE = int(__import__('os').environ.get('LIGHTMAP_SIZE', 2048))
LIGHTMAP_SAMPLES = int(__import__('os').environ.get('LIGHTMAP_SAMPLES', 96))
OBJECTS = bpy.data.objects
DEPSGRAPH = bpy.context.evaluated_depsgraph_get()

PALETTES = {
    'Room': (.82, None),
    'Glazed': (.34, None),
    'Glass': (.25, None),
    'LanternPaper': (.8, (1, .32, .18, 1)),
    'Shoji': (.8, (.76, .57, .36, 1)),
    'Banner': (.8, (.6, .08, .01, 1)),
    'CounterLED': (.8, (1, .7, .39, 1)),
}


def principled(material):
    return next(node for node in material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')


def color(material):
    socket = principled(material).inputs['Base Color']
    if material.name == 'RJ_Ferro_Bule':
        return (.051, .039, .032, 1)
    if material.name == 'RJ_Vaso':
        return (.045, .036, .034, 1)  # the dark speckled ceramic of the render
    ramps = [node for node in material.node_tree.nodes if node.type == 'VALTORGB']
    if socket.is_linked and ramps:
        ramp = ramps[-1 if material.name in {'RJ_Vaso', 'RJ_Creme_Ceramica'} else 0].color_ramp
        return tuple(ramp.evaluate(.54))
    return tuple(socket.default_value)


def palette(name):
    roughness, emission = PALETTES[name]
    material = bpy.data.materials.new('Sushi' + name)
    material.use_nodes = True
    shader = principled(material)
    shader.inputs['Base Color'].default_value = (1, 1, 1, 1)
    shader.inputs['Roughness'].default_value = roughness
    if name == 'Glass':
        shader.inputs['Alpha'].default_value = .32
    if emission:
        shader.inputs['Emission Color'].default_value = emission
        shader.inputs['Emission Strength'].default_value = 1 if name == 'LanternPaper' else .20
    return material


MATERIALS = {name: palette(name) for name in PALETTES}


def position(vector):
    return [round(vector.x, 4), round(vector.z, 4), round(Z_OFFSET - vector.y, 4)]


def bounds(obj):
    points = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    low = Vector(min(point[i] for point in points) for i in range(3))
    high = Vector(max(point[i] for point in points) for i in range(3))
    return low, high


def rounded_size(low, high):
    return [round(high[i] - low[i], 4) for i in (0, 2, 1)]


def export_mesh(source, origin=Vector((0, Z_OFFSET, 0)), ratio=1):
    mesh = bpy.data.meshes.new_from_object(source.evaluated_get(DEPSGRAPH))
    mesh.transform(mesh_matrix(source, origin))
    obj = bpy.data.objects.new('Export_' + source.name, mesh)
    bpy.context.collection.objects.link(obj)
    materials = list(mesh.materials)
    colors = [color(material) for material in materials]
    attribute = mesh.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
    mesh.color_attributes.active_color = attribute
    mesh.color_attributes.render_color_index = list(mesh.color_attributes).index(attribute)
    mapping = []
    for material in materials:
        name = material.name
        category = ('LanternPaper' if name == 'RJ_Lanterna_Papel' else
                    'Shoji' if name == 'RJ_Shoji_Papel' else
                    'Banner' if name == 'RJ_Bandeira_Vermelha' else
                    'CounterLED' if name == 'SushiLEDSource' else
                    'Glass' if name == 'RJ_Vidro' else
                    'Glazed' if name.startswith(('RJ_Garrafa', 'RJ_Creme')) else 'Room')
        mapping.append(list(PALETTES).index(category))
    indices = [mapping[face.material_index] for face in mesh.polygons]
    for face in mesh.polygons:
        for corner in face.loop_indices:
            attribute.data[corner].color = colors[face.material_index]
    mesh.materials.clear()
    for material in MATERIALS.values():
        mesh.materials.append(material)
    for face, index in zip(mesh.polygons, indices):
        face.material_index = index
    if ratio < 1:
        bpy.context.view_layer.objects.active = obj
        decimate = obj.modifiers.new('Runtime triangle budget', 'DECIMATE')
        decimate.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=decimate.name)
    return obj


def raw_mesh(source, ratio=1):
    """World-space copy that keeps the authored materials for the Cycles bake."""
    mesh = bpy.data.meshes.new_from_object(source.evaluated_get(DEPSGRAPH))
    mesh.transform(mesh_matrix(source, Vector((0, Z_OFFSET, 0))))
    obj = bpy.data.objects.new('Bake_' + source.name, mesh)
    bpy.context.collection.objects.link(obj)
    if ratio < 1:
        bpy.context.view_layer.objects.active = obj
        decimate = obj.modifiers.new('Runtime triangle budget', 'DECIMATE')
        decimate.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=decimate.name)
    return obj


def mesh_matrix(source, origin):
    matrix = source.matrix_world.copy()
    matrix.translation -= origin
    return matrix


def select(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def join(objects, name):
    select(objects)
    if len(objects) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    return obj


def export(path, objects):
    select(objects)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT / path), export_format='GLB',
                              use_selection=True, export_animations=False,
                              export_lights=False, export_cameras=False,
                              export_vertex_color='ACTIVE')


def box(name, low, high, material):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(Vector(low) + Vector(high)) / 2)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = Vector(high) - Vector(low)
    bpy.context.view_layer.update()
    obj.data.materials.append(material)
    bpy.context.view_layer.update()
    return obj


def cut_doorway(source, axis, low, high, colliders):
    start, end = (list(point) for point in bounds(source))
    pieces = []
    for order, (a, b, bottom) in enumerate(((start[axis], low, 0), (high, end[axis], 0), (low, high, 2.15))):
        corner, far = start.copy(), end.copy()
        corner[axis], far[axis], corner[2] = a, b, bottom
        obj = box(f'{source.name}_Segment{order}', corner, far, source.data.materials[0])
        pieces.append(obj)
        colliders.append(collider(obj))
    return pieces


def collider(obj, kind='wood', profile='venue-structure'):
    low, high = bounds(obj)
    return dict(position=position((low + high) / 2), size=rounded_size(low, high),
                material=kind, profile=profile)


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    colliders = [collider(OBJECTS[name], material) for name, material in
                 [('Piso', 'wood'), ('Parede_Fundo', 'wood'), ('Parede_Dir', 'wood'), ('Balcao', 'wood')]]
    planter = OBJECTS['Vaso_Sakura_2']
    planter.location.x, planter.location.y = -4.54, 4.82
    bpy.context.view_layer.update()
    start = list(bpy.context.scene.objects)
    walls = cut_doorway(OBJECTS['Parede_Frente'], 0, 2.70, 3.64, colliders)
    walls += cut_doorway(OBJECTS['Parede_Esq'], 1, 7.17, 8.11, colliders)
    # The authored room ends at the doorway plane. Enclose the short arrival
    # and WC routes and put collision floors under the threshold transitions.
    for name, low, high, material in [
        ('EntryFloor', (2.64, -2.82, -.1), (3.70, -2, 0), 'RJ_Madeira_Escura'),
        ('EntryWallA', (2.53, -2.82, 0), (2.68, -2.0, 2.37), 'RJ_Madeira_Escura'),
        ('EntryWallB', (3.66, -2.82, 0), (3.81, -2.0, 2.37), 'RJ_Madeira_Escura'),
        ('EntryBackdrop', (2.53, -2.97, 0), (3.81, -2.82, 2.37), 'RJ_Madeira_Escura'),
        ('WC_Floor', (-5.92, 7.12, -.1), (-5, 8.16, 0), 'RJ_Madeira_Escura'),
        ('WC_WallA', (-5.92, 7.02, 0), (-5, 7.17, 2.37), 'RJ_Parede_Creme'),
        ('WC_WallB', (-5.92, 8.11, 0), (-5, 8.26, 2.37), 'RJ_Parede_Creme'),
        ('WC_Backdrop', (-6.07, 7.02, 0), (-5.92, 8.26, 2.37), 'RJ_Parede_Creme'),
    ]:
        obj = box(name, low, high, bpy.data.materials[material])
        walls.append(obj)
        colliders.append(collider(obj))

    props, live_objects, names = [], [], set()

    def live_prop(name, id, sources, mass, **details):
        low, high = bounds(sources[0])
        for source in sources[1:]:
            other_low, other_high = bounds(source)
            low = Vector(min(a, b) for a, b in zip(low, other_low))
            high = Vector(max(a, b) for a, b in zip(high, other_high))
        centre = (low + high) / 2
        names.update(source.name for source in sources)
        name = 'Sushi_' + name
        live_objects.append(join([export_mesh(source, centre) for source in sources], name))
        point = position(centre)
        if details.pop('on_table', False):
            point[1] = round(TOP + (high.z - low.z) / 2, 4)
        props.append(dict(id=id, node=name, position=point, size=rounded_size(low, high),
                          mass=mass, **details))

    def prop(name, id, mass, material, **details):
        live_prop(name, id, [OBJECTS[name]], mass, material=material, **details)

    prop('Xicara_Jogador', 'cup', .11, 'ceramic', kind='cup', grip='power', breakSpeed=3, restock=True, profileId='sushi-tea-cup')
    prop('Xicara_Date', 'sake-cup', .11, 'ceramic', grip='power', breakSpeed=3, profileId='sushi-tea-cup')
    prop('Bule', 'sake-flask', .35, 'metal', grip='power', profileId='sushi-teapot')
    prop('Shoyu_Pratinho', 'shoyu-dish', .13, 'ceramic', grip='lateral', breakSpeed=3)
    prop('Hashi', 'chopsticks', .04, 'wood', grip='pinch', on_table=True)
    prop('Vasinho_Sakura', 'flower-vase', .24, 'ceramic', grip='power', breakSpeed=3)
    prop('Tabua_Sushi', 'sushi-platter', .25, 'wood', grip='lateral', on_table=True, profileId='sushi-board')
    for name, id in [('Sushi_Nigiri_1', 'sushi-nigiri'), ('Sushi_Nigiri_2', 'sushi-nigiri-2'),
                     ('Sushi_Nigiri_3', 'sushi-nigiri-3'), ('Sushi_Maki_1', 'sushi-maki-1'),
                     ('Sushi_Maki_2', 'sushi-maki-2')]:
        prop(name, id, .035, 'food', edible=True, grip='pinch', profileId='sushi-nigiri', audioId='sushi-nigiri')
    # Use an identical authored side plate as the serving plate at the date.
    prop('Prato_Mesa0_1', 'plate', .19, 'ceramic', kind='plate', grip='lateral', breakSpeed=3.3, restock=True)
    props[-1]['position'] = [.31, .78, -.43]
    kettle = next(item for item in props if item['id'] == 'sake-flask')['position']
    kettle[0], kettle[2] = .43, -.57
    next(item for item in props if item['id'] == 'chopsticks')['position'][0] -= .17
    for obj in start:
        name = obj.name
        if name.startswith('Prato_Mesa') and name not in names:
            prop(name, 'side-plate ' + name, .19, 'ceramic', kind='plate', grip='lateral', breakSpeed=3.3)
        if name.startswith('Copo_Mesa'):
            prop(name, 'side-mug ' + name, .09, 'glass', kind='cup', grip='power', breakSpeed=2.65, profileId='sushi-water-glass', audioId='water-glass')
    prop('Garrafa_D0_0', 'bar-bottle', .27, 'glass', grip='power', breakSpeed=2.7, profileId='sushi-sake-bottle')

    seat_defs = [
        ('player_seat', 'MesaJogador_Jogador', math.pi), ('date_seat', 'MesaJogador_Date', 0),
        ('chat_near', 'Mesa0_A', math.pi), ('chat_far', 'Mesa0_B', 0),
        ('entry_guest', 'Mesa1_A', math.pi), ('spare_1', 'Mesa1_B', 0),
        ('spare_2', 'Mesa2_A', math.pi), ('restroom_guest', 'Mesa2_B', 0),
        ('spare_3', 'Mesa3_A', math.pi), ('spare_4', 'Mesa3_B', 0),
    ]
    seats = []
    for id, suffix, yaw in seat_defs:
        name = 'Cadeira_' + suffix
        source = OBJECTS[name]
        names.add(name)
        point = source.matrix_world.translation
        node = 'Sushi_' + name
        live_objects.append(join([export_mesh(source, point)], node))
        seats.append(dict(id=id, node=node, position=position(point), yaw=yaw, padTop=.465))

    tables = [OBJECTS['Mesa_Jogador'], *(OBJECTS[f'Mesa_{i}'] for i in range(4))]
    for table in tables:
        low, high = bounds(table)
        specs = collider(table, 'wood', 'venue-table')
        specs['position'][1], specs['size'][1] = TOP - .025, .05
        colliders.append(specs)
        # Use narrow leg pads to keep the space below the tabletop open.
        centre = (low + high) / 2
        for x in (-1, 1):
            for y in (-1, 1):
                leg = centre + Vector((x * ((high.x - low.x) / 2 - .05), y * .35, 0))
                leg.z = .36
                colliders.append(dict(position=position(leg), size=[.075, .72, .075],
                                      material='wood', profile='venue-table'))

    for obj in start:
        if obj.name.startswith(('Banqueta_', 'Prateleira_', 'Vaso_Sakura_')):
            colliders.append(collider(obj, 'wood', 'venue-furniture-wood'))
    replaced = {'Cube', 'Parede_Frente', 'Parede_Esq', 'Lambri_Esq'}
    statics = [obj for obj in start + walls if obj.type == 'MESH' and obj.name not in names | replaced]
    lantern_sources = [obj for obj in statics if obj.name.startswith('Lanterna_')]
    room = [raw_mesh(obj, ratio=.8 if obj.name.startswith(('Garrafa_', 'Pote_')) else 1)
            for obj in statics if obj not in lantern_sources]
    strip_material = bpy.data.materials.new('SushiLEDSource')
    strip_material.use_nodes = True
    strip_shader = principled(strip_material)
    strip_shader.inputs['Base Color'].default_value = (1, .8, .55, 1)
    strip_shader.inputs['Emission Color'].default_value = (1, .72, .45, 1)
    strip_shader.inputs['Emission Strength'].default_value = 6
    strip = box('CounterLED', (-4.10, 7.992, 1.001), (4.10, 8.015, 1.028), strip_material)
    room.append(raw_mesh(strip))
    room = join(room, 'SushiRoom')
    lanterns = join([export_mesh(obj) for obj in lantern_sources], 'SushiLanterns')
    paper = list(MATERIALS).index('LanternPaper')
    colours = lanterns.data.color_attributes['Col']
    for face in lanterns.data.polygons:
        if face.material_index == paper:
            for corner in face.loop_indices:
                colours.data[corner].color = (.96, .36, .25, 1)
    for obj in start + walls + live_objects + [strip, lanterns]:
        if obj.type == 'MESH':
            # The authored lanterns stay in the bake as shades: their bulbs
            # only escape through the open bottom, which is what pools the
            # light on the tables and leaves the ceiling dark.
            obj.hide_render = obj not in lantern_sources
        elif obj.type == 'LIGHT' and not obj.parent:
            obj.location.y -= Z_OFFSET
    # Child light pivots retain their authored offset. Apply the translation
    # to their original lamp mesh even though the mesh itself is hidden.
    for obj in start:
        if obj.type == 'MESH' and any(child.type == 'LIGHT' for child in obj.children):
            obj.location.y -= Z_OFFSET
    bpy.context.view_layer.update()
    unwrap_lightmap(room, weights={'RJ_Piso_Madeira': 1.6, 'RJ_Madeira_Mesa': 1.8})
    image = bake_lightmap(room, Path(bpy.app.tempdir) / 'sushi-lightmap.png',
                          size=LIGHTMAP_SIZE, samples=LIGHTMAP_SAMPLES,
                          indirect_gain=.42, emission_gain=1.6, exposure=-.3)
    image.pack()
    finish_lightmapped(room, image, 'SushiLightmap')
    lanterns.hide_render = False
    export('room.glb', [room, lanterns])
    for obj in live_objects:
        obj.hide_render = False
    export('props.glb', live_objects)
    (ROOT / 'content/shared/sushi-layout.json').write_text(json.dumps(dict(
        tableHeight=TOP,
        tables=[position(table.matrix_world.translation) for table in tables],
        seats=seats, colliders=colliders, props=props, menu=[.01, TOP + .011, .02], menuYaw=math.pi / 2,
        entrance=[2.70, 0, 2.055], restroom=[-5.0, 0, -7.04],
        staff=[-1.55, 0, -9.12],
        lights=[dict(position=[0, 2.10, -.27], color=0xffb586, intensity=5, distance=4.0),
                dict(position=[0, 2.15, -7.7], color=0xffaf95, intensity=8, distance=5)],
        anchors=dict(**{'sushi-speaker': [0, 2.4, -8.3], 'sushi-counter': [0, 1.2, -8.33],
                        'sushi-kitchen': [0, 1.5, -9.65], 'sushi-entry': [3.17, 1.8, 2.05]})
    ), indent=2) + '\n')


main()
