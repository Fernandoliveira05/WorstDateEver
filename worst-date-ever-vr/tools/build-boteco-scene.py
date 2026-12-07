"""Bake and export the street bar, keeping its original material and light cues.

blender --factory-startup -b assets/source/scenarios/bar-de-rua.blend -t 6 \
  --python tools/build-boteco-scene.py
node tools/optimize-cantina.mjs public/assets/boteco/{room,props}.glb
"""

import json
import math
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bake_venue_light import bake_vertices, select

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / 'public/assets/boteco'
OBJECTS = bpy.data.objects
COLLECTIONS = bpy.data.collections
FRAME = Matrix.Translation((1.6, 6.27, -.15)) @ Matrix.Rotation(math.pi / 2, 4, 'Z')

EMITTERS = {
    'Janela_Acesa': (.77, .57, .39),
    'Lampada_Cordao': (1, .77, .47),
    'Lampada_Placa': (1, .84, .59),
    'Vidro_Lanterna': (.96, .74, .45),
    'Luz_Interna': (1, .78, .48),
    'Lampada_Quente': (1, .73, .46),
    'Luz_Prateleira': (.89, .69, .41),
    'Neon_Rosa': (1, .11, .28),
    'Farol': (1, .91, .71),
}
VISUALS = {}


def xyz(point, height=None):
    p = FRAME @ point
    return [round(p.x, 4), round(p.z if height is None else height, 4), round(-p.y, 4)]


def bounds(obj):
    corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    return [Vector(fn(v[axis] for v in corners) for axis in range(3)) for fn in (min, max)]


def size(low, high):
    return [round(high[i] - low[i], 4) for i in (1, 2, 0)]


def shader(material):
    return next((node for node in material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED'), None)


def init_images():
    directory = Path(bpy.data.filepath).parent / 'texturas_bar'
    for image in bpy.data.images:
        if image.source != 'FILE' or image.packed_file:
            continue
        local = directory / image.filepath.replace('\\', '/').rsplit('/', 1)[-1]
        if local.is_file():
            image.filepath = str(local)
            image.reload()
            image.pack()


def material_data(material):
    base = shader(material).inputs['Base Color'] if material.use_nodes and shader(material) else None
    color = tuple(base.default_value) if base else tuple(material.diffuse_color)
    # Follow the base colour upstream (Asfalto mixes its image with a tint)
    # to the first image texture.
    image, pending, seen = None, [base.links[0].from_node] if base and base.is_linked else [], set()
    while pending and not image:
        node = pending.pop(0)
        if node.name in seen:
            continue
        seen.add(node.name)
        if node.type == 'TEX_IMAGE':
            image = node.image
        pending += [link.from_node for socket in node.inputs for link in socket.links]
    return color, image


def palette(material, image):
    emission = EMITTERS.get(material.name)
    # Amber bottle glass gets its own (opaque) slot so the liquid runtime can
    # turn just the shell see-through on the live 600 ml bottle.
    key = (material.name if emission else image.name if image else 'Glass' if material.name == 'Vidro_Copo'
           else 'Amber' if material.name == 'Vidro_Ambar' else 'Flat')
    if key in VISUALS:
        return VISUALS[key]
    result = bpy.data.materials.new('Boteco_' + key)
    result.use_nodes = True
    bsdf = shader(result)
    bsdf.inputs['Base Color'].default_value = (1, 1, 1, 1)
    bsdf.inputs['Roughness'].default_value = .78
    if image:
        tex = result.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        result.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if emission:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1)
        bsdf.inputs['Emission Strength'].default_value = .5
        EMITTERS[result.name] = emission
    if key == 'Glass':
        bsdf.inputs['Alpha'].default_value = .29
        bsdf.inputs['Roughness'].default_value = .25
    if key == 'Amber':
        bsdf.inputs['Roughness'].default_value = .3
    VISUALS[key] = result
    return result


def convert(source, origin=None, ratio=1, omit=()):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(source.evaluated_get(depsgraph))
    matrix = FRAME @ source.matrix_world
    if origin is not None:
        matrix.translation -= FRAME @ origin
    mesh.transform(matrix)
    obj = bpy.data.objects.new('Boteco_' + source.name, mesh)
    bpy.context.collection.objects.link(obj)
    # Joining keeps only UV layers whose names match the active object's, and
    # ~300 of the 333 parts have none: give every part one 'UVMap' layer so the
    # calçada, asphalt, azulejo and sign textures keep their coordinates.
    for layer in list(mesh.uv_layers)[1:]:
        mesh.uv_layers.remove(layer)
    if mesh.uv_layers:
        mesh.uv_layers[0].name = 'UVMap'
    else:
        mesh.uv_layers.new(name='UVMap')
    materials = list(mesh.materials)
    colors_images = [material_data(material) for material in materials]
    if omit:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.delete(bm, geom=[face for face in bm.faces
                                  if materials[face.material_index].name in omit], context='FACES')
        bm.to_mesh(mesh)
        bm.free()
    fields = [palette(material, image) for material, (_, image) in zip(materials, colors_images)]
    slots = list(dict.fromkeys(fields))
    mapping = [slots.index(field) for field in fields]
    attr = mesh.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
    for face in mesh.polygons:
        color, image = colors_images[face.material_index]
        for index in face.loop_indices:
            attr.data[index].color = (1, 1, 1, 1) if image else (*color[:3], 1)
    indices = [mapping[face.material_index] for face in mesh.polygons]
    mesh.materials.clear()
    for material in slots:
        mesh.materials.append(material)
    for face, index in zip(mesh.polygons, indices):
        face.material_index = index
    mesh.color_attributes.active_color = attr
    mesh.color_attributes.render_color_index = list(mesh.color_attributes).index(attr)
    if ratio < 1:
        bpy.context.view_layer.objects.active = obj
        decimate = obj.modifiers.new('Street triangle budget', 'DECIMATE')
        decimate.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=decimate.name)
    return obj


def export(name, models):
    select(models)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT / (name + '.glb')), export_format='GLB',
                              use_selection=True, export_animations=False,
                              export_vertex_color='ACTIVE', export_lights=False, export_cameras=False)


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    init_images()
    live, seats, props, used = [], [], [], set()
    assignments = [
        ('player_seat', 'Mesa_Jogador_1', math.pi), ('date_seat', 'Mesa_Jogador_2', 0),
        ('chat_near', 'Mesa_01a_1', -math.pi / 2), ('chat_far', 'Mesa_01a_2', math.pi / 2),
        ('restroom_guest', 'Mesa_02_2', math.pi / 2), ('entry_guest', 'Mesa_03a_1', -math.pi / 2),
        ('spare_1', 'Mesa_02_1', -math.pi / 2), ('spare_2', 'Mesa_03a_2', math.pi / 2)
    ]
    for id, name, yaw in assignments:
        source = OBJECTS['Cadeira_' + name]
        point = source.matrix_world.translation
        obj = convert(source, point)
        used.add(source.name)
        live.append(obj)
        seats.append(dict(id=id, node=obj.name, position=xyz(point, 0), yaw=yaw, padTop=.455))

    def prop(source_name, id, mass, material, **options):
        source = OBJECTS[source_name]
        low, high = bounds(source)
        model = convert(source, (low + high) / 2, omit=options.pop('omit', ()))
        live.append(model)
        used.add(source.name)
        props.append(dict(id=id, node=model.name, position=xyz((low + high) / 2),
                          size=size(low, high), mass=mass, material=material, **options))

    prop('Chope_Tulipa_01', 'cup', .15, 'glass', profileId='boteco-tulipa',
         kind='cup', restock=True, omit=('Chope', 'Espuma', 'Bolha'), audioId='beer-mug')
    prop('Caipirinha_01', 'water-glass', .15, 'glass', profileId='boteco-caipirinha',
         omit=('Caipirinha_Liquido', 'Gelo'))
    prop('Prato_Petisco_01', 'plate', .19, 'ceramic', kind='plate', restock=True)
    prop('Balde_Gelo_01', 'beer-bucket', .66, 'metal')
    prop('Garrafa_600_01', 'bar-bottle', .29, 'glass', profileId='boteco-beer-bottle',
         omit=('Cerveja_Garrafa',))
    prop('Limao_e_Pimenta_01', 'shoyu-dish', .13, 'ceramic')
    for index in range(1, 7):
        prop(f'Coxinha_{index:02}', f'boteco-coxinha-{index}', .05, 'ceramic',
             profileId='sushi-nigiri', edible=True, audioId='petiscos-bowl')
        # Keep the individual snacks seated on top of the shared plate.
        props[-1]['position'][1] += .018
    used.add('Cardapio_Mesa_01')

    colliders = [
        dict(position=[-.25, -.05, -8], size=[5.0, .1, 38], material='tile', profile='boteco-floor'),
        dict(position=[-2.95, 1.45, -6.23], size=[.38, 2.9, 10.4],
             material='tile', profile='venue-structure')
    ]
    tables = [source for source in COLLECTIONS['05_Calcada_e_Mobilia'].objects if source.name.startswith('Mesa_')]
    for source in tables:
        low, high = bounds(source)
        dims = size(low, high)
        dims[1] = .055
        colliders.append(dict(position=xyz((low + high) / 2, .7225), size=dims,
                              material='wood', profile='venue-table'))
    for name in ['Banqueta_1', 'Banqueta_2', 'Banqueta_3', 'Banqueta_4', 'Janela_Balcao']:
        low, high = bounds(OBJECTS[name])
        colliders.append(dict(position=xyz((low + high) / 2), size=size(low, high),
                              material='wood', profile='venue-furniture-wood'))

    original = [obj for coll in COLLECTIONS if coll.name != '00_Modelos_Base'
                for obj in coll.objects if obj.type == 'MESH' and obj.visible_get()]
    scenery = []
    for obj in original:
        if obj.name in used:
            continue
        faces = len(obj.data.polygons)
        # Triangles are cheap next to draw calls on Quest: keep the deck, the
        # bar and the furniture as authored and only thin the dense neon
        # lettering and the far neighbourhood/cars.
        far = any(c.name in {'04_Vizinhanca', '06_Carros'} for c in obj.users_collection)
        ratio = .6 if faces > 10000 else .8 if far and faces > 900 else 1
        if obj.name == 'Cordao_de_Lampadas':
            ratio = 1  # preserve every individual filament bulb
        scenery.append(convert(obj, ratio=ratio))
    select(scenery)
    bpy.ops.object.join()
    room = bpy.context.object
    room.name = 'BotecoRoom'
    for obj in original + live:
        obj.hide_render = True
    for source in bpy.context.scene.objects:
        if source.type == 'LIGHT':
            source.matrix_world = FRAME @ source.matrix_world
    bake_vertices([room], EMITTERS, strength=1.05, samples=32)
    export('room', [room])
    for obj in live:
        obj.hide_render = False
    export('props', live)
    (ROOT / 'content/shared/boteco-layout.json').write_text(json.dumps(dict(
        tableHeight=.75, tables=[xyz(table.matrix_world.translation) for table in tables],
        seats=seats, props=props, colliders=colliders, menu=[-.16, .761, -.035], menuYaw=math.pi / 2,
        entrance=[-1.40, 0, 1.6], restroom=[-2.64, 0, -4.08],
        staff=[-3.26, 0, -7.75],
        lights=[dict(position=[-.45, 2.85, -.64], color=0xffb475, intensity=6, distance=5),
                dict(position=[-3.45, 2.12, -7.6], color=0xffa878, intensity=8, distance=5)],
        anchors={'boteco-counter': [-3.4, 1.5, -7.3], 'boteco-street': [3.1, .9, -4.6]}
    ), indent=2) + '\n')


main()
