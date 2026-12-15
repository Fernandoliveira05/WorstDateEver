#!/usr/bin/env python3
"""Build the authored "Parque" scene for the WebXR picnic date.

Source:  assets/source/scenarios/parque.blend  (Isadora's authored park)
Target:  public/assets/park/park-scenery.glb  (one static + one foliage mesh)
         public/assets/park/park-props.glb    (one small node per interactive item)
         content/shared/park-layout.json      (world transforms, colliders, metadata)

Run headless:
    blender -b assets/source/scenarios/parque.blend --python tools/build-park-scene.py

Design notes
------------
* Blender is Z-up; glTF export uses Y-up, so a Blender point (x, y, z) becomes
  (x, z, -y) in the game. Everything written to the layout JSON is already in
  game coordinates.
* The 140 authored materials are almost all flat Principled colours. They are
  baked to one vertex-colour palette material so the lawn, 118 trees, furniture,
  running track and skyline collapse to two draw calls (static + swaying
  foliage). Book covers/pages keep their textures (resized to <= 512 px).
* Every interactive object is exported as its own node whose origin sits at the
  object's base centre, with the world rotation baked into the vertices. The
  layout records the visual size, physics shapes, mass, grip profile and audio
  id so the runtime and the tests share one source of truth.
"""

import bpy
import bmesh
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
from collections import Counter, defaultdict

from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(bpy.data.filepath), '..', '..', '..'))
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'park')
LAYOUT_PATH = os.path.join(ROOT, 'content', 'shared', 'park-layout.json')
SCENERY_NAME = 'park-scenery.glb'
PROPS_NAME = 'park-props.glb'
WALKER_LANES = [[[-11, 0, -3.08], [11, 0, -3.08]], [[11, 0, -3.72], [-11, 0, -3.72]]]
WALKER_RADIUS = .235

os.makedirs(OUT_DIR, exist_ok=True)

# ---------------------------------------------------------------------------
# Fallback flat colours for a few shader-driven materials. Values are linear,
# sampled from the authored material graphs.
# ---------------------------------------------------------------------------
CHECKER = {
    'cream': (0.9301108717918396, 0.8631572127342224, 0.7379103899002075, 1.0),
    'rose': (0.7379103899002075, 0.38642942905426025, 0.46207699179649353, 1.0),
    'dark': (0.4793201684951782, 0.11443537473678589, 0.19806931912899017, 1.0),
}
FOLIAGE_RE = re.compile(
    r'^(Copa_|Arvore_Ipe_.*flor|Palmeira_Coroa|Palmeira_Folha|Arbusto_|Flor_|Folha_|Caule$|Grama_grass|Grama_sage|Trevo$)'
)
TRUNK_RE = re.compile(r'^(Tronco|Palmeira_Tronco|Palmeira_Anel)$')

PALETTE_MATERIAL = None


def log(*args):
    print('[park-build]', *args, flush=True)


# ---------------------------------------------------------------------------
# Scene helpers
# ---------------------------------------------------------------------------

def mesh_objects():
    return [o for o in bpy.data.objects if o.type == 'MESH']


def collection_name(obj):
    return obj.users_collection[0].name if obj.users_collection else ''


def object_tris(obj):
    me = obj.data
    return sum(max(0, len(p.vertices) - 2) for p in me.polygons)


def material_tex(mat):
    if not mat or not mat.use_nodes:
        return None
    for node in mat.node_tree.nodes:
        if node.type == 'TEX_IMAGE' and node.image:
            return node.image
    return None


def material_base_color(mat):
    if not mat:
        return (0.8, 0.8, 0.8, 1.0)
    if not mat.use_nodes:
        return tuple(mat.diffuse_color)
    bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf:
        return tuple(mat.diffuse_color)
    socket = bsdf.inputs.get('Base Color')
    if socket and not socket.is_linked:
        return tuple(socket.default_value)
    return (0.8, 0.8, 0.8, 1.0)


def palette_material():
    global PALETTE_MATERIAL
    if PALETTE_MATERIAL:
        return PALETTE_MATERIAL
    mat = bpy.data.materials.new('ParkPalette')
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    for node in list(nodes):
        nodes.remove(node)
    out = nodes.new('ShaderNodeOutputMaterial')
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    bsdf.inputs['Roughness'].default_value = 0.86
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Specular IOR Level'].default_value = 0.35
    links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    PALETTE_MATERIAL = mat
    return mat


def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_transform(obj):
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    activate(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def apply_decimate(obj, ratio):
    # Lossless asset policy (docs/perf-lossless-2026-12-07.md): no decimation,
    # no texture downscaling. Geometry ships exactly as authored.
    return obj


def duplicate_object(obj):
    dup = obj.copy()
    dup.data = obj.data.copy()
    bpy.context.scene.collection.objects.link(dup)
    return dup


def remove_faces(obj, keep):
    """Delete faces for which keep(material_name) is False."""
    me = obj.data
    names = [mat.name if mat else '' for mat in me.materials]
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    doomed = []
    for face in bm.faces:
        name = names[face.material_index] if 0 <= face.material_index < len(names) else ''
        if not keep(name):
            doomed.append(face)
    if doomed:
        bmesh.ops.delete(bm, geom=doomed, context='FACES')
    bm.to_mesh(me)
    bm.free()
    me.update()


def remove_unused_materials(obj):
    me = obj.data
    used = {poly.material_index for poly in me.polygons}
    if not used:
        me.materials.clear()
        return
    keep = [i for i in range(len(me.materials)) if i in used]
    if len(keep) == len(me.materials):
        return
    remap = {old: new for new, old in enumerate(keep)}
    old_mats = list(me.materials)
    me.materials.clear()
    for i in keep:
        me.materials.append(old_mats[i])
    for poly in me.polygons:
        poly.material_index = remap.get(poly.material_index, 0)


def ensure_corner_colors(obj):
    me = obj.data
    attr = me.color_attributes.get('Col')
    if attr:
        me.color_attributes.remove(attr)
    return me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')


def checker_color(x, y, scale=7.142857074737549):
    fx = (x * scale) % 1.0
    fy = (y * scale) % 1.0
    s = (1 if fx > 0.5 else 0) + (1 if fy > 0.5 else 0)
    return CHECKER['cream'] if s == 0 else CHECKER['rose'] if s == 1 else CHECKER['dark']


def bake_material_colors(obj):
    """Write one linear colour per face corner: ground height field, gingham
    blanket, or the Principled base colour of the face material."""
    me = obj.data
    attr = ensure_corner_colors(obj)
    mats = list(me.materials)
    base = [material_base_color(mat) for mat in mats]
    ground = me.color_attributes.get('cor_grama') or me.attributes.get('cor_grama')
    check = 'Toalha_Xadrez' in [m.name for m in mats if m]
    for poly in me.polygons:
        if ground:
            color = tuple(ground.data[poly.index].color)
        elif check and mats[poly.material_index].name == 'Toalha_Xadrez':
            color = None  # per-corner below
        else:
            color = base[poly.material_index]
        for loop_index in poly.loop_indices:
            if color is None:
                vert = me.vertices[me.loops[loop_index].vertex_index].co
                color = checker_color(vert.x, vert.y)
            attr.data[loop_index].color = color
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = list(me.color_attributes).index(attr)


def merge_materials(obj, keep_textured=True):
    """Collapse flat materials into the shared vertex-colour palette. Materials
    with an image texture stay as their own slots; their corners are white so
    the texture is not tinted."""
    me = obj.data
    mats = list(me.materials)
    textured = [i for i, mat in enumerate(mats) if keep_textured and material_tex(mat)]
    attr = me.color_attributes.get('Col')
    if keep_textured and textured:
        # Paint texture faces white so COLOR_0 does not tint them.
        white = (1.0, 1.0, 1.0, 1.0)
        for poly in me.polygons:
            if poly.material_index in textured:
                for loop_index in poly.loop_indices:
                    attr.data[loop_index].color = white
    palette = palette_material()
    new_mats = [palette] + [mats[i] for i in textured]
    index_map = {i: new_index + 1 for new_index, i in enumerate(textured)}
    old_indices = [poly.material_index for poly in me.polygons]
    # Clearing the slots resets every polygon index to 0, so remap after refill.
    me.materials.clear()
    for mat in new_mats:
        me.materials.append(mat)
    for poly, old in zip(me.polygons, old_indices):
        poly.material_index = index_map.get(old, 0)


def merge_into(target, sources, name):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in sources:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = sources[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    joined.matrix_world = Matrix.Identity(4)
    me = joined.data
    palette = palette_material()
    me.materials.clear()
    me.materials.append(palette)
    for poly in me.polygons:
        poly.material_index = 0
    return joined


# ---------------------------------------------------------------------------
# Static scenery
# ---------------------------------------------------------------------------

STATIC_COLLECTIONS = {'02_Gramado', '03_Arvores', '06_Detalhes_Chao', '07_Mobiliario',
                      '08_Fundo_Cidade', '09_Pista_Corrida'}
STATIC_EXTRA = {'Almofada_Caio', 'Almofada_Jogador'}


def static_ratio(obj):
    name = obj.name
    if name.startswith('Gramado'):
        return 0.05
    if name.startswith('Pista'):
        return 1.0
    if name.startswith(('Predio_', 'Torre_TV')):
        return 0.85
    if name.startswith(('Banco_Parque', 'Lixeira_Parque', 'Poste_Parque', 'Almofada_')):
        return 1.0
    if name.startswith(('Arvore_', 'Arbusto_')):
        # Isa's trees are hand-built low poly: any decimation pulls branches
        # off the trunk and canopies off the branches. Ship them as authored.
        return 1.0
    # The seated picnic view sits well under the 300-420k target, so the
    # ground detail around the blanket ships as authored; only the far
    # buildings and the ground plane are reduced.
    return 1.0


def object_has_foliage(obj):
    names = [m.name if m else '' for m in obj.data.materials]
    return any(FOLIAGE_RE.search(name) for name in names)


def split_tree(obj):
    """Return (static_part, foliage_part) or (obj, None)."""
    names = [m.name if m else '' for m in obj.data.materials]
    foliage = any(FOLIAGE_RE.search(name) for name in names)
    solid = any(not FOLIAGE_RE.search(name) for name in names)
    if not (foliage and solid):
        return (None, obj) if foliage else (obj, None)
    static_part = duplicate_object(obj)
    remove_faces(static_part, lambda name: not FOLIAGE_RE.search(name))
    remove_faces(obj, lambda name: bool(FOLIAGE_RE.search(name)))
    return static_part, obj


def build_static():
    static_parts = []
    foliage_parts = []
    sources = []
    for obj in mesh_objects():
        col = collection_name(obj)
        if obj.name in STATIC_EXTRA or col in STATIC_COLLECTIONS:
            if obj.hide_viewport or obj.hide_render:
                continue
            sources.append(obj)
    log('static sources', len(sources), 'tris', sum(object_tris(o) for o in sources))

    processed = []
    for obj in sources:
        apply_transform(obj)
        bake_material_colors(obj)
        apply_decimate(obj, static_ratio(obj))
        static, foliage = split_tree(obj)
        if static:
            remove_unused_materials(static)
            processed.append(('static', static))
        if foliage:
            remove_unused_materials(foliage)
            processed.append(('foliage', foliage))
        # Drop the original reference if it was split into new objects.
        if static is not obj and foliage is not obj:
            bpy.data.objects.remove(obj, do_unlink=True)
        elif static is obj:
            pass
        elif foliage is obj:
            pass

    for kind, obj in processed:
        (foliage_parts if kind == 'foliage' else static_parts).append(obj)

    static = merge_into(static_parts[0], static_parts, 'ParkStatic')
    foliage = merge_into(foliage_parts[0], foliage_parts, 'ParkFoliage')
    for obj in (static, foliage):
        obj.hide_viewport = False
        obj.hide_render = False
        obj.data.polygons.foreach_set('use_smooth', [False] * len(obj.data.polygons))
        obj.data.update()
    log('static merged tris', object_tris(static), 'foliage tris', object_tris(foliage))
    return static, foliage


# ---------------------------------------------------------------------------
# Interactive props
# ---------------------------------------------------------------------------

PROP_SPECS = []


def prop(spec_id, source, *, node=None, split=None, mass=0.2, material='wood',
         grip='park-object', category=None, breakSpeed=None, edible=False,
         audio=None, shape=None, kind='box', name=None, min_base=None, nudge=None,
         container=None):
    PROP_SPECS.append(dict(id=spec_id, source=source, node=node or spec_id, split=split,
                           mass=mass, material=material, grip=grip, category=category,
                           breakSpeed=breakSpeed, edible=edible, audio=audio or spec_id,
                           shape=shape, kind=kind, name=name, min_base=min_base, nudge=nudge,
                           container=container))


def build_prop_specs():
    # Picnic dressing and tableware from 05_Comidas.
    prop('picnic_basket', 'Cesta_Piquenique', mass=.75, material='wood', grip='park-basket',
         category='hook', audio='picnic_basket', name='Cesto de piquenique')
    # Export the blanket in the same GLB, then register it as scenery below.
    prop('picnic_blanket', 'Toalha_Piquenique', mass=0, material='cloth', shape=('base', 0.008))
    prop('picnic_kombucha', 'Kombucha_Garrafa', mass=.38, material='glass', grip='park-kombucha',
         category='power', breakSpeed=3.0, audio='picnic_kombucha', name='Kombucha de morango')
    prop('park-cup-0', 'Copo_1', mass=.11, material='glass', grip='park-cup', category='power',
         breakSpeed=3.0, audio='park-cup', name='Copo de kombucha com limão')
    prop('park-cup-1', 'Copo_2', mass=.10, material='glass', grip='park-cup', category='power',
         breakSpeed=3.0, audio='park-cup', name='Copo de kombucha', nudge=(0.0, 0.0, 0.15))
    prop('park-cheese-plate', 'Pao_de_Queijo_Prato', split=lambda n: n.startswith('Prato_'),
         mass=.24, material='ceramic', grip='park-plate', category='lateral',
         breakSpeed=3.2, audio='park-plate', name='Prato de cerâmica', nudge=(0.0, 0.0, 0.03))
    prop('park-cheese-bread', 'Pao_de_Queijo_Prato', split=lambda n: n.startswith('Pao_de_Queijo'),
         mass=.08, material='cloth', grip='park-bread', category='pinch', edible=True,
         audio='park-bread', name='Pão de queijo', min_base=0.034, nudge=(0.0, 0.0, 0.03))
    prop('park-board', 'Sanduiches_Tabua',
         split=lambda n: not n.startswith(('Pao', 'Casca_Pao', 'Queijo', 'Tomate', 'Alface', 'Azeitona', 'Papel')),
         mass=.28, material='wood', grip='park-board', category='lateral',
         audio='park-board', name='Tábua de sanduíches', shape=('base', 0.012), nudge=(0.03, 0.0, 0.0))
    prop('picnic_sandwich', 'Sanduiches_Tabua',
         split=lambda n: n.startswith(('Pao', 'Casca_Pao', 'Queijo', 'Tomate', 'Alface', 'Azeitona', 'Papel')),
         mass=.13, material='paper', grip='park-sandwich', category='pinch', edible=True,
         audio='picnic_sandwich', name='Sanduíches veganos', nudge=(0.03, 0.0, 0.0))
    prop('park-crate', 'Caixa_Morangos', mass=.30, material='wood', grip='park-crate',
         category='lateral', audio='park-crate', name='Caixa de morangos',
         shape=('base', 0.005), min_base=0.012)
    prop('park-napkins', 'Guardanapos', mass=.04, material='paper', grip='park-napkins',
         category='pinch', audio='park-napkins', name='Guardanapos')
    prop('park-bowl', 'Tigela_Madeira', mass=.18, material='wood', grip='park-bowl',
         category='power', audio='park-bowl', name='Tigela de madeira',
         shape=('base', 0.012), min_base=0.012)

    # Fruit bowl / loose fruit (05b_Objetos_Pegaveis).
    for i in range(1, 5):
        prop(f'park-banana-{i - 1}', f'Fruta_Banana_{i}', mass=.075, material='cloth',
             grip='park-banana', category='power', edible=True, audio='park-banana',
             name='Banana', shape=('custom', [0.205, 0.03, 0.028]), container='park-bowl')
    prop('park-grapes', 'Fruta_Cacho_Uva', mass=.09, material='cloth', grip='park-grapes',
         category='pinch', edible=True, audio='park-grapes', name='Cacho de uva', container='park-bowl')
    prop('park-orange', 'Fruta_Laranja', mass=.12, material='cloth', grip='park-orange',
         category='power', edible=True, audio='park-orange', name='Laranja', min_base=0.026, container='park-bowl')
    prop('park-mango', 'Fruta_Manga', mass=.14, material='cloth', grip='park-mango',
         category='power', edible=True, audio='park-mango', name='Manga', container='park-bowl')
    prop('park-papaya', 'Fruta_Mamao_Metade', mass=.16, material='cloth', grip='park-papaya',
         category='power', edible=True, audio='park-papaya', name='Metade de mamão', container='park-bowl')
    for i in range(1, 24):
        prop(f'park-strawberry-{i - 1:02d}', f'Fruta_Morango_{i:02d}', mass=.008,
             material='cloth', grip='park-strawberry', category='pinch', edible=True,
             audio='park-strawberry', name='Morango', shape=('base', 0.02),
             kind='small', min_base=0.026, container=('park-crate' if i <= 21 else None))

    # Books keep their cover/page textures (<=512 px).
    prop('park-book-open', 'Livro_Aberto', mass=.22, material='paper', grip='park-book',
         category='lateral', audio='park-book', name='Livro aberto', min_base=0.012,
         nudge=(0.030, 0.0, 0.0))
    prop('park-book-manual', 'Livro_Manual_do_Primeiro_Encontro', mass=.18, material='paper',
         grip='park-book', category='lateral', audio='park-book',
         name='Manual do Primeiro Encontro', min_base=0.012)
    prop('park-book-poems', 'Livro_Poemas_para_Dias_de_Sol', mass=.18, material='paper',
         grip='park-book', category='lateral', audio='park-book',
         name='Poemas para Dias de Sol', min_base=0.0705)


def scale_images(max_size=512):
    for image in bpy.data.images:
        if image.type != 'IMAGE' or not image.size[0]:
            continue
        if image.name in ('Render Result', 'Viewer Node'):
            continue
        width, height = image.size
        if max_size is None or max(width, height) <= max_size:
            continue
        ratio = max_size / max(width, height)
        image.scale(max(1, round(width * ratio)), max(1, round(height * ratio)))
        image.file_format = 'JPEG'
        log('resized texture', image.name, '->', image.size[:])


def build_props():
    scale_images(None)  # lossless policy: keep authored resolution
    built = []
    for spec in PROP_SPECS:
        source = bpy.data.objects.get(spec['source'])
        if not source:
            log('MISSING source', spec['source'])
            continue
        obj = duplicate_object(source)
        obj.name = spec['node']
        obj.data.name = spec['node']
        if spec['split']:
            remove_faces(obj, spec['split'])
            remove_unused_materials(obj)
        if len(obj.data.polygons) == 0:
            log('empty prop', spec['id'])
            bpy.data.objects.remove(obj, do_unlink=True)
            continue
        apply_transform(obj)
        bake_material_colors(obj)
        merge_materials(obj, keep_textured=True)

        # World bounds in game coordinates.
        coords = [obj.matrix_world @ v.co for v in obj.data.vertices]
        minx = min(v.x for v in coords); maxx = max(v.x for v in coords)
        miny = min(v.y for v in coords); maxy = max(v.y for v in coords)
        minz = min(v.z for v in coords); maxz = max(v.z for v in coords)
        dx, dy, dz = maxx - minx, maxy - miny, maxz - minz
        center_x = (minx + maxx) / 2
        center_y = (miny + maxy) / 2
        rest_minz = minz
        if spec['id'] != 'picnic_blanket':
            rest_minz = max(minz, spec.get('min_base') if spec.get('min_base') is not None else 0.012)
        # Node origin = authored base centre; the layout may lift the object
        # (book stacks, bread on the plate) without moving the vertices below
        # their own origin.
        obj.data.transform(Matrix.Translation(-Vector((center_x, center_y, minz))))
        obj.matrix_world = Matrix.Identity(4)
        obj.location = (0, 0, 0)

        nx, ny, nz = spec.get('nudge') or (0, 0, 0)
        size = [round(dx, 5), round(dz, 5), round(dy, 5)]  # three: x, y, z
        position = [round(center_x + nx, 5), round(rest_minz + size[1] / 2 + ny, 5),
                    round(-center_y + nz, 5)]
        shape_kind = spec['shape'][0] if spec['shape'] else 'full'
        if shape_kind == 'base':
            thickness = spec['shape'][1]
            shape = {'type': 'box', 'size': [round(size[0] * .96, 5), thickness, round(size[2] * .96, 5)],
                     'position': [0, round(-size[1] / 2 + thickness / 2, 5), 0]}
        elif shape_kind == 'custom':
            shape = {'type': 'box', 'size': [round(v, 5) for v in spec['shape'][1]], 'position': [0, 0, 0]}
        else:
            shape = {'type': 'box', 'size': size, 'position': [0, 0, 0]}

        entry = {
            'id': spec['id'], 'node': spec['node'], 'name': spec['name'],
            'position': position,
            'size': size,
            'shapes': [shape],
            'mass': spec['mass'],
            'material': spec['material'],
            'grip': spec['grip'],
            'graspCategory': spec['category'],
            'audioId': spec['audio'],
            'breakSpeed': spec['breakSpeed'],
            'edible': bool(spec['edible']),
            'kind': spec['kind'],
        }
        if spec.get('container'):
            entry['container'] = spec['container']
        built.append((obj, entry))
        log('prop', spec['id'], 'tris', object_tris(obj), 'size', size, 'pos', position)
    return built


# ---------------------------------------------------------------------------
# Colliders
# ---------------------------------------------------------------------------

def bbox_world(obj):
    coords = [obj.matrix_world @ v.co for v in obj.data.vertices]
    return {
        'min': [min(v.x for v in coords), min(v.y for v in coords), min(v.z for v in coords)],
        'max': [max(v.x for v in coords), max(v.y for v in coords), max(v.z for v in coords)],
    }


def trunk_bounds(obj):
    """Bounds of the trunk faces by material, in world space."""
    names = [m.name if m else '' for m in obj.data.materials]
    indices = {i for i, name in enumerate(names) if TRUNK_RE.search(name)}
    if not indices:
        return None
    verts = set()
    for poly in obj.data.polygons:
        if poly.material_index in indices:
            verts.update(poly.vertices)
    if not verts:
        return None
    points = [obj.matrix_world @ obj.data.vertices[i].co for i in verts]
    return {
        'min': [min(v.x for v in points), min(v.y for v in points), min(v.z for v in points)],
        'max': [max(v.x for v in points), max(v.y for v in points), max(v.z for v in points)],
    }


def fit_park_furniture():
    vertices, faces = [], []
    for name in ('Gramado', 'Pista_Corrida'):
        surface = bpy.data.objects[name]
        offset = len(vertices)
        vertices.extend(surface.matrix_world @ v.co for v in surface.data.vertices)
        faces.extend([offset + i for i in face.vertices] for face in surface.data.polygons)
    terrain = BVHTree.FromPolygons(vertices, faces)
    for obj in mesh_objects():
        if collection_name(obj) == '00_Modelos_Base':
            continue
        if obj.name.startswith(('Banco_Parque', 'Lixeira_Parque', 'Poste_Parque')):
            points = [obj.matrix_world @ v.co for v in obj.data.vertices]
            base = min(v.z for v in points)
            feet = [v for v in points if v.z < base + .01]
            hits = [terrain.ray_cast(v + Vector((0, 0, 1)), Vector((0, 0, -1)), 2)[0] for v in feet]
            ground = [hit.z for hit in hits if hit is not None]
            if ground:
                # Lower each fixture until all feet meet the uneven terrain.
                matrix = obj.matrix_world.copy()
                matrix.translation.z += min(ground) - base
                obj.matrix_world = matrix
        elif obj.name.startswith('Pedras_'):
            bounds = bbox_world(obj)
            for (start, end) in WALKER_LANES:
                x0, x1 = sorted((start[0], end[0]))
                if bounds['min'][0] > x1 + WALKER_RADIUS or bounds['max'][0] < x0 - WALKER_RADIUS:
                    continue
                y = -start[2]
                lo, hi = bounds['min'][1], bounds['max'][1]
                if lo < y + WALKER_RADIUS and hi > y - WALKER_RADIUS:
                    shift = (y - WALKER_RADIUS - hi if (lo + hi) / 2 < y
                             else y + WALKER_RADIUS - lo)
                    matrix = obj.matrix_world.copy()
                    matrix.translation.y += shift
                    obj.matrix_world = matrix
                    bounds = bbox_world(obj)
    bpy.context.view_layer.update()


def build_colliders(tree_objects):
    colliders = []
    index = 0
    for obj in tree_objects:
        coords = [obj.matrix_world @ v.co for v in obj.data.vertices]
        center_x = sum(v.x for v in coords) / len(coords)
        center_y = sum(v.y for v in coords) / len(coords)
        if math.hypot(center_x, center_y) > 34:
            continue
        bounds = trunk_bounds(obj)
        if not bounds:
            continue
        size_x = bounds['max'][0] - bounds['min'][0]
        size_y = bounds['max'][1] - bounds['min'][1]
        height = bounds['max'][2]
        if height < 0.5:
            continue
        radius = max(0.12, min(0.42, max(size_x, size_y) * .5 * .9))
        colliders.append({
            'id': f'tree-trunk-{index}', 'shape': 'cylinder', 'material': 'wood',
            'radius': round(radius, 4), 'height': round(height, 4),
            'position': [round((bounds['min'][0] + bounds['max'][0]) / 2, 4),
                         round(height / 2, 4),
                         round(-(bounds['min'][1] + bounds['max'][1]) / 2, 4)]
        })
        index += 1

    def add_box(name, obj, material, scale_y=1.0, base_offset=0.0):
        box = bbox_world(obj)
        base = max(0.0, box['min'][2])
        top = max(base + .02, box['max'][2])
        size = [box['max'][0] - box['min'][0],
                (top - base) * scale_y,
                box['max'][1] - box['min'][1]]
        position = [(box['min'][0] + box['max'][0]) / 2,
                    base + size[1] / 2 + base_offset,
                    -(box['min'][1] + box['max'][1]) / 2]
        colliders.append({'id': name, 'shape': 'box', 'material': material,
                          'size': [round(v, 4) for v in size],
                          'position': [round(v, 4) for v in position]})

    for obj in mesh_objects():
        if collection_name(obj) == '00_Modelos_Base':
            continue
        name = obj.name
        safe = re.sub(r'[^a-zA-Z0-9_-]', '-', name)
        if name.startswith('Banco_Parque'):
            add_box('park-bench-' + safe, obj, 'wood')
        elif name.startswith('Lixeira_Parque'):
            add_box('park-bin-' + safe, obj, 'metal')
        elif name.startswith('Poste_Parque'):
            colliders.append({
                'id': 'park-lamp-' + safe, 'shape': 'cylinder', 'material': 'metal',
                'radius': .16, 'height': 3.9,
                'position': [round((obj.matrix_world.translation.x), 4), 1.95,
                             round(-(obj.matrix_world.translation.y), 4)]
            })
        elif name.startswith('Pedras_'):
            box = bbox_world(obj)
            if math.hypot((box['min'][0] + box['max'][0]) / 2, (box['min'][1] + box['max'][1]) / 2) > 26:
                continue
            add_box('park-rock-' + safe, obj, 'metal', scale_y=.9)
    return colliders


# ---------------------------------------------------------------------------
# GLB stats
# ---------------------------------------------------------------------------

def glb_stats(path):
    with open(path, 'rb') as handle:
        magic, version, length = struct.unpack('<III', handle.read(12))
        chunk_length, chunk_type = struct.unpack('<II', handle.read(8))
        payload = handle.read(chunk_length)
    gltf = json.loads(payload.decode('utf-8').rstrip('\x00 '))
    triangles = 0
    for mesh in gltf.get('meshes', []):
        for primitive in mesh.get('primitives', []):
            if 'indices' in primitive:
                count = gltf['accessors'][primitive['indices']]['count']
            else:
                count = gltf['accessors'][primitive['attributes']['POSITION']]['count']
            triangles += count // 3
    return {
        'bytes': os.path.getsize(path),
        'triangles': triangles,
        'materials': len(gltf.get('materials', [])),
        'meshes': len(gltf.get('meshes', [])),
        'nodes': len(gltf.get('nodes', [])),
        'images': len(gltf.get('images', [])),
    }


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    # Hide the hidden prototype collection from the export.
    for collection in bpy.data.collections:
        if collection.name == '00_Modelos_Base':
            collection.hide_render = True
            collection.hide_viewport = True

    fit_park_furniture()
    tree_objects = [o for o in mesh_objects() if collection_name(o) == '03_Arvores'
                    and o.name.startswith('Arvore_')]
    colliders = build_colliders(tree_objects)

    def cushion_center(name):
        obj = bpy.data.objects[name]
        box = bbox_world(obj)
        return [round((box['min'][0] + box['max'][0]) / 2, 4),
                round(box['max'][2], 4),
                round(-(box['min'][1] + box['max'][1]) / 2, 4)]

    player_cushion = cushion_center('Almofada_Jogador')
    date_cushion = cushion_center('Almofada_Caio')

    static, foliage = build_static()
    build_prop_specs()
    props = build_props()

    # Selected export of the two scenery meshes.
    bpy.ops.object.select_all(action='DESELECT')
    static.select_set(True)
    foliage.select_set(True)
    bpy.context.view_layer.objects.active = static
    scenery_path = os.path.join(OUT_DIR, SCENERY_NAME)
    bpy.ops.export_scene.gltf(
        filepath=scenery_path, export_format='GLB', use_selection=True,
        export_apply=True, export_yup=True, export_normals=True, export_texcoords=False,
        export_cameras=False, export_lights=False, export_animations=False,
        export_materials='EXPORT', export_vertex_color='ACTIVE',
        export_active_vertex_color_when_no_material=True, export_attributes=False,
        export_extras=False, export_image_format='NONE'
    )
    log('wrote', scenery_path)

    # Props export.
    bpy.ops.object.select_all(action='DESELECT')
    for obj, _ in props:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = props[0][0]
    props_path = os.path.join(OUT_DIR, PROPS_NAME)
    bpy.ops.export_scene.gltf(
        filepath=props_path, export_format='GLB', use_selection=True,
        export_apply=True, export_yup=True, export_normals=True, export_texcoords=True,
        export_cameras=False, export_lights=False, export_animations=False,
        export_materials='EXPORT', export_vertex_color='ACTIVE',
        export_active_vertex_color_when_no_material=True, export_attributes=False,
        export_extras=False, export_image_format='AUTO'
    )
    log('wrote', props_path)

    # Lossless shipping step (scripts/optimize-assets.mjs): dedup/prune/weld/
    # reorder + EXT_meshopt_compression without quantization. Its guards
    # (dropped geometry or names) must fail the build, not ship the raw GLB.
    if not shutil.which('node'):
        raise RuntimeError('node not found: cannot run scripts/optimize-assets.mjs')
    # In place: the optimizer only writes after its guards pass, and records
    # the result in content/shared/lossless-assets.json.
    for path in (scenery_path, props_path):
        subprocess.run(['node', os.path.join(ROOT, 'scripts', 'optimize-assets.mjs'), 'file', path], check=True)
        log('meshopt', path, os.path.getsize(path))

    scenery = glb_stats(scenery_path)
    props_stats = glb_stats(props_path)

    blanket = next(entry for _, entry in props if entry['id'] == 'picnic_blanket')
    sheet = blanket['shapes'][0]
    picnic_surface = {
        'id': 'park-picnic-surface', 'profile': 'park-picnic-surface', 'shape': 'box', 'size': sheet['size'],
        'position': [round(center + offset, 5) for center, offset in zip(blanket['position'], sheet['position'])],
        'material': 'cloth', 'walkable': True,
    }

    layout = {
        'schemaVersion': 1,
        'generatedFrom': 'assets/source/scenarios/parque.blend',
        'coordinateSystem': 'three-y-up-metres',
        'scenery': {
            'file': 'assets/park/' + SCENERY_NAME,
            'triangles': scenery['triangles'],
            'materials': scenery['materials'],
            'bytes': scenery['bytes'],
            'staticNode': 'ParkStatic',
            'foliageNode': 'ParkFoliage',
            'windIds': ['park-foliage'],
        },
        'propsFile': {
            'file': 'assets/park/' + PROPS_NAME,
            'triangles': props_stats['triangles'],
            'materials': props_stats['materials'],
            'bytes': props_stats['bytes'],
            'nodes': props_stats['nodes'],
            'images': props_stats['images'],
        },
        'seats': {
            'player': {'position': player_cushion, 'cushion': 'Almofada_Jogador'},
            'date': {'position': date_cushion, 'cushion': 'Almofada_Caio'},
        },
        'blanket': {
            'node': blanket['node'],
            'position': blanket['position'],
            'size': blanket['size'],
        },
        'routes': {
            'walkerLanes': WALKER_LANES[0],
            'walkerReturn': WALKER_LANES[1],
            # Authored running-track centre lines (outer/inner lane). The
            # track rings below are the red band's baked edges, so the runtime
            # and the tests can prove the jogger loops stay on the track.
            'joggerLanes': [
                {'center': [2, 0, -4.5], 'radius': [18.74, 12.70]},
                {'center': [2, 0, -4.5], 'radius': [17.05, 11.00]},
            ],
            'track': {'center': [2, 0, -4.5], 'inner': [16.20, 10.30],
                      'outer': [19.47, 13.38]},
            'chatPair': [[-5.55, 0, -2.30], [-4.55, 0, -2.30]],
            'vendor': [4.40, 0, -3.10],
            'guest': [-5.10, 0, -2.80],
            'serviceHome': [4.30, 0, -3.10],
            'serviceEnd': [1.15, 0, -.72],
            'arrival': [[5.80, 0, -1.10], [1.50, 0, -1.10], [.35, 0, -.90], [0, 0, -.66]],
            'visitor': [[-5.60, 0, -1.15], [-1.55, 0, -1.15], [-1.30, 0, -.85]],
        },
        'colliders': [picnic_surface, *colliders],
        'props': [entry for _, entry in props if entry is not blanket],
        # Stable nodes for the 3D ambience. The audio runtime resolves
        # `anchor` by name in the venue group; `position` is the portable
        # fallback stored next to it in audio-design.json.
        'ambienceAnchors': [
            {'id': 'park-anchor-birds-canopy', 'position': [-2.43, 4.1, -7.66],
             'label': 'copa da árvore atrás do piquenique'},
            {'id': 'park-anchor-birds-lawn', 'position': [7.87, 2.2, -9.47],
             'label': 'árvore pequena à direita do gramado'},
            {'id': 'park-anchor-birds-far', 'position': [-16.13, 2.4, 7.42],
             'label': 'árvore distante à esquerda'},
            {'id': 'park-anchor-visitors', 'position': [7.0, 1.2, -12.0],
             'label': 'pessoas e visitantes perto da pista'},
            {'id': 'park-anchor-city', 'position': [6.0, 5.0, -60.0],
             'label': 'trânsito distante na direção dos prédios'},
            {'id': 'park-anchor-track-north', 'position': [2.0, 0.5, -17.0],
             'label': 'reta norte da pista de corrida'},
            {'id': 'park-anchor-track-south', 'position': [2.0, 0.5, 8.5],
             'label': 'reta sul da pista de corrida'},
        ],
    }
    with open(LAYOUT_PATH, 'w') as handle:
        json.dump(layout, handle, indent=2)
        handle.write('\n')
    log('wrote', LAYOUT_PATH)
    log('scenery', scenery)
    log('props', props_stats)
    log('colliders', len(colliders), 'props', len(props))
    log('seats', player_cushion, date_cushion)


main()
