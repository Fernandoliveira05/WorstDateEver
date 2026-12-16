"""Emit mapping-data.json for MAPPING.md from the prepared blend.

Run:
  blender -b assets/source/scenarios/bedroom.blend --python tools/bedroom-export/mapping_data.py

Coordinates are converted to glTF Y-up: (x, y, z)_gltf = (x, z, -y)_blender.
"""
import bpy
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from materials_lib import MATERIAL_SOUND  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'docs/pietra-bedroom/evidence/blender/mapping-data.json'

view_layer = bpy.context.view_layer
view_layer.update()

def g(p):
    return [round(p[0], 4), round(p[2], 4), round(-p[1], 4)]

def bbox(o):
    mw = o.matrix_world
    pts = [mw @ v.co for v in o.data.vertices]
    mn = [min(p[i] for p in pts) for i in range(3)]
    mx = [max(p[i] for p in pts) for i in range(3)]
    return mn, mx

OPENABLE = {
    'Criado_Mudo_Gaveta', 'Comoda_Gaveta_1', 'Comoda_Gaveta_2',
    'Escrivaninha_Gaveta_1', 'Escrivaninha_Gaveta_2', 'Escrivaninha_Gaveta_3',
    'Guarda_Roupa_Gaveta', 'Guarda_Roupa_Porta_Esq', 'Guarda_Roupa_Porta_Dir',
}
STRUCTURE = {'Parede_Leste', 'Parede_Norte_A', 'Parede_Norte_B', 'Parede_Norte_C',
             'Parede_Norte_SobJanela', 'Parede_Norte_SobreJanela', 'Parede_Norte_SobrePorta',
             'Parede_Oeste', 'Parede_Sul', 'Piso', 'Teto', 'Rodape_Leste', 'Rodape_Norte_A',
             'Rodape_Norte_B', 'Rodape_Oeste', 'Rodape_Sul', 'Peitoril', 'Janela_Moldura',
             'Janela_Vidro', 'Porta_Batente', 'Exterior_Ceu'}
FURNITURE = {'Cama', 'Comoda', 'Criado_Mudo', 'Escrivaninha', 'Guarda_Roupa', 'Porta',
             'Cadeira_Escritorio', 'Prateleira_Parede', 'Varao_Cortina',
             'Ventilador_Corpo', 'Ventilador_Pas', 'Ventilador_Lampada'}

objects = []
for o in sorted(bpy.data.objects, key=lambda o: o.name):
    if o.type != 'MESH':
        continue
    mn, mx = bbox(o)
    coll = o.users_collection[0].name if o.users_collection else ''
    mats = [m.name for m in o.data.materials if m]
    classes = []
    for m in mats:
        c = MATERIAL_SOUND.get(m, '?')
        if c not in classes:
            classes.append(c)
    # role-based overrides where one colour material is shared by different props
    override = {
        'Pasta_Verde': ['paper'],          # school folder
        'Planta_Vaso': ['ceramic', 'fabric', 'wood'],  # pot ceramic, leaves soft, soil/wood
    }.get(o.name)
    if override:
        classes = override
    if o.name in OPENABLE:
        role = 'openable ' + ('drawer' if 'Gaveta' in o.name else 'door')
    elif coll == '03_Interativos':
        role = 'interactable prop'
    elif coll == '01_Estrutura':
        role = 'structure'
    elif coll == '02_Moveis':
        role = 'furniture / fixture'
    elif coll == '04_Decoracao':
        role = 'decor / fixture'
    else:
        role = 'static'
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    d = dict(
        name=o.name, collection=coll, role=role,
        origin_gltf=g(o.matrix_world.translation),
        bbox_min_gltf=g(mn), bbox_max_gltf=g([mx[0], mx[1], mx[2]]) if False else None,
        materials=mats, sound_classes=classes, tris=tris,
        exported=(o.name != 'Exterior_Ceu'),
    )
    # proper gltf bbox: x [mn0,mx0], y [mn2,mx2], z [-mx1,-mn1]
    bmin = [round(mn[0], 4), round(mn[2], 4), round(-mx[1], 4)]
    bmax = [round(mx[0], 4), round(mx[2], 4), round(-mn[1], 4)]
    d['bbox_min_gltf'] = bmin
    d['bbox_max_gltf'] = bmax
    d['size_gltf'] = [round(bmax[i] - bmin[i], 4) for i in range(3)]
    objects.append(d)

lights = []
for o in bpy.data.objects:
    if o.type != 'LIGHT':
        continue
    l = o.data
    r = o.matrix_world.to_euler()
    lights.append(dict(
        name=o.name, type=l.type, energy=round(l.energy, 3),
        color=[round(c, 4) for c in l.color],
        location_blender=[round(v, 4) for v in o.location],
        location_gltf=g(o.location),
        rotation_blender=[round(v, 4) for v in r],
        # direction the light points (local -Z in Blender)
        direction_gltf=[round(v, 4) for v in g(o.matrix_world.to_quaternion() @ __import__('mathutils').Vector((0, 0, -1)))],
        size=getattr(l, 'size', None), size_y=getattr(l, 'size_y', None),
        shape=getattr(l, 'shape', None), angle_deg=round(math.degrees(l.angle), 3) if l.type == 'SUN' else None,
        shadow=getattr(l, 'use_shadow', None),
    ))

out = dict(objects=objects, lights=lights,
           total_tris=sum(o['tris'] for o in objects),
           exported_tris=sum(o['tris'] for o in objects if o['exported']),
           cameras=[o.name for o in bpy.data.objects if o.type == 'CAMERA'],
           world=None)

# ---------------------------------------------------------------------------
# Drawer / wardrobe content mapping (vertical-order preserving)
# ---------------------------------------------------------------------------
contents_fit_path = ROOT / 'docs/pietra-bedroom/evidence/blender/contents/contents-fit.json'
contents_fit = json.loads(contents_fit_path.read_text()) if contents_fit_path.exists() else None

OLD_TO_NEW_DRAWERS = [
    dict(new_drawer='Criado_Mudo_Gaveta', vertical_position='only',
         old_drawer='wde_181', old_pull='wde_46',
         contents=['wde_47', 'wde_48', 'wde_49']),
    dict(new_drawer='Escrivaninha_Gaveta_1', vertical_position='top',
         old_drawer='wde_184 (old desk drawer 3, top)', old_pull='wde_56',
         contents=[f'wde_{i}' for i in range(57, 77)]),
    dict(new_drawer='Escrivaninha_Gaveta_2', vertical_position='middle',
         old_drawer='wde_183 (old desk drawer 2)', old_pull='wde_54',
         contents=['wde_55']),
    dict(new_drawer='Escrivaninha_Gaveta_3', vertical_position='bottom',
         old_drawer='wde_182 (old desk drawer 1, lower)', old_pull='wde_52',
         contents=['wde_53']),
    dict(new_drawer='Comoda_Gaveta_1', vertical_position='top',
         old_drawer='wde_186 (old low cabinet drawer 2, upper)', old_pull='wde_149',
         contents=['wde_150'], frog='wde_150'),
    dict(new_drawer='Comoda_Gaveta_2', vertical_position='bottom',
         old_drawer='wde_185 (old low cabinet drawer 1, lower)', old_pull='wde_139',
         contents=['wde_140', 'wde_143', 'wde_146']),
    dict(new_drawer='Guarda_Roupa_Gaveta', vertical_position='plinth',
         old_drawer='wardrobe-drawer (empty)', old_pull=None, contents=[]),
]
drawer_mapping = []
for entry in OLD_TO_NEW_DRAWERS:
    d = dict(entry)
    if contents_fit:
        fit = contents_fit['drawers'].get(entry['new_drawer'])
        if fit:
            d['interior_size_m'] = fit['interior_size']
            d['min_top_clearance_m'] = fit['min_top_clearance_m']
            d['min_wall_clearance_m'] = fit['min_wall_clearance_m']
            d['placements'] = [
                dict(id=c['id'], label=c['label'],
                     pos_gltf_local=c['pos_gltf_local'],
                     bbox_min_gltf_local=c['bbox_min'],
                     bbox_max_gltf_local=c['bbox_max'],
                     clearance_m=c['clearance_m'])
                for c in fit['contents']
            ]
    drawer_mapping.append(d)
out['drawer_mapping'] = dict(
    rule='vertical order preserved: old lower/upper -> new lower/upper; '
         'desk balls->Escrivaninha_Gaveta_1 (top), teeth->_2, stamp->_3 (bottom); '
         'low cabinet frog->Comoda_Gaveta_1 (top), outfits->Comoda_Gaveta_2 (bottom); '
         'sock->Criado_Mudo_Gaveta unchanged',
    drawers=drawer_mapping,
)
if contents_fit:
    out['content_fit'] = contents_fit

# ---------------------------------------------------------------------------
# GLB / texture summary
# ---------------------------------------------------------------------------
import struct  # noqa: E402
glb_path = ROOT / 'assets/source/scenarios/bedroom.glb'
if glb_path.exists():
    raw = glb_path.read_bytes()
    clen, _ctype = struct.unpack('<II', raw[12:20])
    gj = json.loads(raw[20:20 + clen])
    binoff = 20 + clen + 8

    def jpeg_dims(data):
        i = 2
        while i < len(data):
            if data[i] != 0xFF:
                break
            m = data[i + 1]; i += 2
            if m in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack('>HH', data[i + 3:i + 7])
                return w, h
            ln = struct.unpack('>H', data[i:i + 2])[0]
            i += ln
        return 0, 0

    tex_items = []
    total_rgba = 0
    for im in gj.get('images', []):
        bv = gj['bufferViews'][im['bufferView']]
        off = binoff + bv.get('byteOffset', 0)
        data = raw[off:off + bv['byteLength']]
        w, h = jpeg_dims(data)
        rgba = w * h * 4
        total_rgba += rgba
        tex_items.append(dict(
            material=im.get('name'), mime=im.get('mimeType'), width=w, height=h,
            embedded_bytes=len(data), rgba_bytes=rgba,
        ))
    tex_items.sort(key=lambda t: t['material'] or '')
    out['glb'] = dict(
        path='assets/source/scenarios/bedroom.glb',
        file_bytes=len(raw), nodes=len(gj.get('nodes', [])),
        meshes=len(gj.get('meshes', [])), materials=len(gj.get('materials', [])),
        textures=len(gj.get('textures', [])), images=len(gj.get('images', [])),
        extensions_used=gj.get('extensionsUsed', []),
        texture_memory_bytes_rgba=total_rgba,
        texture_memory_mib=round(total_rgba / 1048576.0, 2),
        embedded_image_bytes=sum(t['embedded_bytes'] for t in tex_items),
        texture_items=tex_items,
    )
world = bpy.context.scene.world
if world and world.use_nodes:
    bg = next((n for n in world.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg:
        out['world'] = dict(color=[round(v, 4) for v in bg.inputs['Color'].default_value[:3]],
                            strength=round(bg.inputs['Strength'].default_value, 4))
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False))
print('WROTE', OUT)
