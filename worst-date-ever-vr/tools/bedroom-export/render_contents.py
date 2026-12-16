"""Prove drawer / wardrobe contents fit, with proxy renders.

Run with:
  blender -b assets/source/scenarios/bedroom.blend --python tools/bedroom-export/render_contents.py

Contents are NOT in the GLB: the game (step 2) builds them in code / physics
from public/assets/bedroom/scene.json and src/bedroom-wardrobe.js.  This
script places simple proxy boxes/spheres at the proposed positions with the
true collider sizes from scene.json / bedroom-wardrobe.js, checks every item
against the measured drawer interior boxes / wardrobe cavity (no wall
intersection, resting contact only; closed drawer top clearance >= 5 mm) and
renders each drawer open (7) + the wardrobe with both doors open (front and
oblique) into docs/pietra-bedroom/evidence/blender/contents/.
"""
import bpy
import json
import math
from pathlib import Path
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'docs/pietra-bedroom/evidence/blender/contents'
OUT.mkdir(parents=True, exist_ok=True)
SCENE_JSON = ROOT / 'public/assets/bedroom/scene.json'

bpy.context.view_layer.update()
scene = bpy.context.scene
view_layer = bpy.context.view_layer

PROPS = {p['id']: p for p in json.loads(SCENE_JSON.read_text())['props']}

# ---------------------------------------------------------------------------
# Interior boxes measured from the blend (drawer-local glTF coords, closed)
# + open travel / axis in Blender world coords (see MAPPING.md §5)
# ---------------------------------------------------------------------------
DRAWERS = {
    'Criado_Mudo_Gaveta': dict(
        interior=([-0.174, -0.054, 0.020], [0.174, 0.050, 0.324]),
        axis_bl=(0, 1, 0), travel=0.34),
    'Comoda_Gaveta_1': dict(
        interior=([-0.344, -0.114, -0.414], [0.344, 0.110, -0.040]),
        axis_bl=(0, -1, 0), travel=0.41),
    'Comoda_Gaveta_2': dict(
        interior=([-0.344, -0.114, -0.414], [0.344, 0.110, -0.040]),
        axis_bl=(0, -1, 0), travel=0.41),
    'Escrivaninha_Gaveta_1': dict(
        interior=([-0.184, -0.069, -0.554], [0.184, 0.065, -0.020]),
        axis_bl=(0, -1, 0), travel=0.57),
    'Escrivaninha_Gaveta_2': dict(
        interior=([-0.184, -0.069, -0.554], [0.184, 0.065, -0.020]),
        axis_bl=(0, -1, 0), travel=0.57),
    'Escrivaninha_Gaveta_3': dict(
        interior=([-0.184, -0.069, -0.554], [0.184, 0.065, -0.020]),
        axis_bl=(0, -1, 0), travel=0.57),
    'Guarda_Roupa_Gaveta': dict(
        interior=([-0.544, -0.039, 0.020], [0.544, 0.035, 0.504]),
        axis_bl=(0, 1, 0), travel=0.52),
}

# ---------------------------------------------------------------------------
# Proposed content placements, drawer-local glTF coords (closed pose).
# Vertical-order mapping: old desk 1 lower=stamp -> new _3 (bottom);
# old desk 2 = teeth -> _2; old desk 3 top = 20 balls -> _1 (top);
# old low-cabinet 1 lower = 3 outfits -> Comoda_Gaveta_2 (bottom);
# old low-cabinet 2 upper = frog -> Comoda_Gaveta_1 (top).
# ---------------------------------------------------------------------------
FLOOR_SOCK = -0.054 + 0.03071 / 2      # -0.038645
FLOOR_BALL = -0.069 + 0.0516 / 2       # -0.0432
FLOOR_FLAT_BOX = -0.069 + 0.037 / 2    # -0.0505
# frog box collider is offset y=-0.01 in scene.json (shape position), so the
# body origin sits at floor + half(0.106) - (-0.01) = -0.051
FLOOR_FROG = -0.114 + 0.106 / 2 - (-0.01)  # -0.051
FLOOR_OUTFIT = -0.114 + 0.0332 / 2     # -0.0974

DRAWER_ITEMS = {
    'Criado_Mudo_Gaveta': [
        dict(id='wde_47', label='sock core', pos=(0.0, round(FLOOR_SOCK, 4), 0.16)),
        dict(id='wde_48', label='sock border L', pos=(0.0394, round(FLOOR_SOCK, 4), 0.16)),
        dict(id='wde_49', label='sock border R', pos=(-0.0394, round(FLOOR_SOCK, 4), 0.16)),
    ],
    'Escrivaninha_Gaveta_1': [
        dict(id=f'wde_{57 + i}', label='rubber ball', pos=(
            round(0.12 - 0.06 * (i // 4), 4),
            round(FLOOR_BALL, 4),
            round(-0.377 + 0.06 * (i % 4), 4)))
        for i in range(20)
    ],
    'Escrivaninha_Gaveta_2': [
        dict(id='wde_55', label='false teeth box', pos=(0.0, round(FLOOR_FLAT_BOX, 4), -0.287)),
    ],
    'Escrivaninha_Gaveta_3': [
        dict(id='wde_53', label='stamp', pos=(0.0, round(FLOOR_FLAT_BOX, 4), -0.287)),
    ],
    'Comoda_Gaveta_1': [
        dict(id='wde_150', label='spring frog', pos=(0.0, round(FLOOR_FROG, 4), -0.227)),
    ],
    'Comoda_Gaveta_2': [
        dict(id='wde_140', label='outfit 0 core', pos=(0.21, round(FLOOR_OUTFIT, 4), -0.227)),
        dict(id='wde_141', label='outfit 0 end L', pos=(0.21 + 0.0656, round(FLOOR_OUTFIT, 4), -0.227)),
        dict(id='wde_142', label='outfit 0 end R', pos=(0.21 - 0.0656, round(FLOOR_OUTFIT, 4), -0.227)),
        dict(id='wde_143', label='outfit 1 core', pos=(0.0, round(FLOOR_OUTFIT, 4), -0.227)),
        dict(id='wde_144', label='outfit 1 end L', pos=(0.0656, round(FLOOR_OUTFIT, 4), -0.227)),
        dict(id='wde_145', label='outfit 1 end R', pos=(-0.0656, round(FLOOR_OUTFIT, 4), -0.227)),
        dict(id='wde_146', label='outfit 2 core', pos=(-0.21, round(FLOOR_OUTFIT, 4), -0.227)),
        dict(id='wde_147', label='outfit 2 end L', pos=(-0.21 + 0.0656, round(FLOOR_OUTFIT, 4), -0.227)),
        dict(id='wde_148', label='outfit 2 end R', pos=(-0.21 - 0.0656, round(FLOOR_OUTFIT, 4), -0.227)),
    ],
    'Guarda_Roupa_Gaveta': [],
}

# Wardrobe contents in world glTF coords, sizes from src/bedroom-wardrobe.js
# (same old dimensions; see MAPPING.md §6.2)
WARDROBE_ITEMS = [
    dict(id='wardrobe-storage-box-1', kind='box', pos=(-1.140, 0.310, 2.320), size=(0.30, 0.20, 0.30), color='plum'),
    dict(id='wardrobe-storage-box-2', kind='box', pos=(-1.140, 0.510, 2.320), size=(0.30, 0.20, 0.30), color='cream'),
    dict(id='wardrobe-shoe-box', kind='box', pos=(-0.560, 0.280, 2.310), size=(0.34, 0.14, 0.24), color='brown'),
    dict(id='wardrobe-hanging-shirt-1', kind='hanging', pos=(-1.140, 1.430, 2.200), color='rose'),
    dict(id='wardrobe-hanging-shirt-2', kind='hanging', pos=(-0.700, 1.700, 2.200), color='teal'),
    dict(id='wardrobe-hanging-shirt-3', kind='hanging', pos=(-0.420, 1.700, 2.200), color='honey'),
    dict(id='wardrobe-shirt-1', kind='box', pos=(-1.290, 1.595, 2.375), size=(0.24, 0.07, 0.18), color='plum'),
    dict(id='wardrobe-shirt-2', kind='box', pos=(-0.990, 1.595, 2.375), size=(0.24, 0.07, 0.18), color='cream'),
    dict(id='wardrobe-shirt-3', kind='box', pos=(-1.290, 1.595, 2.100), size=(0.24, 0.07, 0.18), color='rose'),
    dict(id='wardrobe-hat', kind='box', pos=(-1.005, 1.615, 2.100), size=(0.28, 0.11, 0.28), color='hat'),
    dict(id='wardrobe-scarf', kind='box', pos=(-1.005, 1.700, 2.100), size=(0.28, 0.06, 0.10), color='scarf'),
]

# ---------------------------------------------------------------------------
# Colour palette for proxies (linear RGB, distinct per content type)
# ---------------------------------------------------------------------------
COLORS = {
    'sock': (0.85, 0.25, 0.45),
    'sock_edge': (0.55, 0.12, 0.28),
    'ball_a': (0.95, 0.25, 0.12),
    'ball_b': (0.98, 0.72, 0.05),
    'ball_c': (0.10, 0.55, 0.95),
    'ball_d': (0.25, 0.80, 0.25),
    'stamp': (0.45, 0.22, 0.08),
    'stamp_knob': (0.95, 0.78, 0.10),
    'teeth': (0.85, 0.90, 0.95),
    'frog': (0.15, 0.75, 0.25),
    'outfit_0': (0.90, 0.30, 0.35),
    'outfit_1': (0.25, 0.55, 0.92),
    'outfit_2': (0.62, 0.32, 0.85),
    'plum': (0.35, 0.16, 0.42),
    'cream': (0.88, 0.80, 0.62),
    'rose': (0.85, 0.35, 0.52),
    'teal': (0.10, 0.55, 0.55),
    'honey': (0.85, 0.58, 0.15),
    'brown': (0.42, 0.27, 0.14),
    'hat': (0.20, 0.12, 0.28),
    'scarf': (0.58, 0.28, 0.16),
    'brass': (0.75, 0.55, 0.15),
}

_mat_cache = {}


def mat_for(color_key):
    if color_key in _mat_cache:
        return _mat_cache[color_key]
    m = bpy.data.materials.new('proxy_' + color_key)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*COLORS[color_key], 1.0)
    bsdf.inputs['Roughness'].default_value = 0.55
    _mat_cache[color_key] = m
    return m


def add_box(name, center_bl, size_bl, color_key, parent=None):
    sx, sy, sz = size_bl[0] / 2, size_bl[1] / 2, size_bl[2] / 2
    verts = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
             (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
             (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    ob.data.materials.append(mat_for(color_key))
    if parent is not None:
        ob.parent = parent
        ob.matrix_parent_inverse = Matrix.Identity(4)
    ob.location = center_bl
    ob.display_type = 'SOLID'
    return ob


def add_sphere(name, center_bl, radius, color_key, parent=None):
    bm_verts = []
    bm_faces = []
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=radius)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    ob.data.materials.append(mat_for(color_key))
    for p in me.polygons:
        p.use_smooth = True
    if parent is not None:
        ob.parent = parent
        ob.matrix_parent_inverse = Matrix.Identity(4)
    ob.location = center_bl
    return ob


def gltf_to_bl(p):
    return Vector((p[0], -p[2], p[1]))


def gltf_size_to_bl(s):
    return (s[0], s[2], s[1])


def shape_bbox(shape, origin):
    """Axis-aligned bbox of one scene.json collider in glTF coords."""
    half = [v / 2.0 for v in shape['size']]
    if shape.get('sphere'):
        half = [max(half)] * 3
    pos = shape.get('position', [0, 0, 0])
    c = [origin[i] + pos[i] for i in range(3)]
    return ([c[i] - half[i] for i in range(3)],
            [c[i] + half[i] for i in range(3)])


def item_bbox(item):
    """Bbox of one placed content item (all its colliders), glTF coords."""
    shapes = PROPS[item['id']]['shapes']
    mn = [1e9, 1e9, 1e9]
    mx = [-1e9, -1e9, -1e9]
    for sh in shapes:
        a, b = shape_bbox(sh, item['pos'])
        for i in range(3):
            mn[i] = min(mn[i], a[i])
            mx[i] = max(mx[i], b[i])
    return mn, mx


def verify_drawers():
    report = {}
    for name, spec in DRAWERS.items():
        mn, mx = spec['interior']
        items = DRAWER_ITEMS[name]
        rows = []
        for item in items:
            bmn, bmx = item_bbox(item)
            clear = {
                'x_min': round(bmn[0] - mn[0], 4), 'x_max': round(mx[0] - bmx[0], 4),
                'z_min': round(bmn[2] - mn[2], 4), 'z_max': round(mx[2] - bmx[2], 4),
                'bottom': round(bmn[1] - mn[1], 4),
                'top': round(mx[1] - bmx[1], 4),
            }
            for k in ('x_min', 'x_max', 'z_min', 'z_max', 'bottom'):
                assert clear[k] >= -1e-3, f'{name} {item["id"]} hits wall/bottom: {k} {clear[k]}'
            assert clear['top'] >= 0.005, f'{name} {item["id"]} top clearance < 5 mm: {clear["top"]}'
            rows.append(dict(id=item['id'], label=item['label'], pos_gltf_local=item['pos'],
                             bbox_min=[round(v, 4) for v in bmn],
                             bbox_max=[round(v, 4) for v in bmx],
                             clearance_m=clear))
        # pairwise non-overlap between distinct content assemblies (soft
        # garment cores and their border ends overlap by design as one cloth)
        def assembly(iid):
            n = int(iid.split('_')[1])
            if n in (47, 48, 49):
                return 'sock'
            if 140 <= n <= 148:
                return f'outfit{(n - 140) // 3}'
            return iid
        for i in range(len(items)):
            for j in range(i + 1, len(items)):
                if assembly(items[i]['id']) == assembly(items[j]['id']):
                    continue
                a0, a1 = item_bbox(items[i])
                b0, b1 = item_bbox(items[j])
                overlap = all(min(a1[k], b1[k]) - max(a0[k], b0[k]) > 1e-4 for k in range(3))
                assert not overlap, f'{name}: {items[i]["id"]} overlaps {items[j]["id"]}'
        top_clear = min((r['clearance_m']['top'] for r in rows), default=mx[1] - mn[1])
        side_clear = min((min(r['clearance_m']['x_min'], r['clearance_m']['x_max'],
                              r['clearance_m']['z_min'], r['clearance_m']['z_max'])
                          for r in rows), default=min(mx[0] - mn[0], mx[2] - mn[2]))
        report[name] = dict(
            interior_min_gltf_local=mn, interior_max_gltf_local=mx,
            interior_size=[round(mx[i] - mn[i], 4) for i in range(3)],
            contents=rows,
            min_top_clearance_m=round(top_clear, 4),
            min_wall_clearance_m=round(side_clear, 4),
        )
    return report


def verify_wardrobe():
    cavity = ([-1.42, 0.21, 1.90], [-0.28, 2.03, 2.48])
    solids = {
        'divider': ([-0.86, 0.205, 1.925], [-0.84, 2.025, 2.475]),
        'left_shelf': ([-1.419, 1.54, 1.925], [-0.861, 1.56, 2.475]),
    }
    rows = []
    boxes = {}
    for item in WARDROBE_ITEMS:
        if item['kind'] == 'box':
            c, s = item['pos'], item['size']
            mn = [c[i] - s[i] / 2 for i in range(3)]
            mx = [c[i] + s[i] / 2 for i in range(3)]
            bbox = (mn, mx)
        else:
            # hanging shirt: cloth + hanger hook boxes (bedroom-wardrobe.js)
            c = item['pos']
            shapes = [
                ([0.28, 0.62, 0.05], [0.0, -0.36, 0.0]),
                ([0.012, 0.009, 0.054], [0.0, 0.067, 0.0]),
                ([0.012, 0.026, 0.008], [0.0, 0.053, 0.030]),
                ([0.012, 0.026, 0.008], [0.0, 0.053, -0.030]),
            ]
            mn = [1e9] * 3
            mx = [-1e9] * 3
            for s, off in shapes:
                for i in range(3):
                    mn[i] = min(mn[i], c[i] + off[i] - s[i] / 2)
                    mx[i] = max(mx[i], c[i] + off[i] + s[i] / 2)
            bbox = (mn, mx)
        boxes[item['id']] = bbox
        mn, mx = bbox
        # inside cavity
        for i in range(3):
            assert mn[i] >= cavity[0][i] - 1e-4, f"{item['id']} outside cavity min axis {i}: {mn[i]}"
            assert mx[i] <= cavity[1][i] + 1e-4, f"{item['id']} outside cavity max axis {i}: {mx[i]}"
        # penetration against furniture solids (contact allowed)
        for sname, (smn, smx) in solids.items():
            pen = all(min(mx[i], smx[i]) - max(mn[i], smn[i]) > 1e-4 for i in range(3))
            assert not pen, f"{item['id']} penetrates {sname}"
        rows.append(dict(
            id=item['id'],
            pos_gltf=item['pos'] if item['kind'] == 'box' else list(item['pos']),
            size=list(item['size']) if item['kind'] == 'box' else [0.28, 0.62, 0.05],
            bbox_min=[round(v, 4) for v in mn], bbox_max=[round(v, 4) for v in mx],
        ))
    # pairwise non-overlap (contact allowed)
    ids = list(boxes)
    for i in range(len(ids)):
        for j in range(i + 1, len(ids)):
            a0, a1 = boxes[ids[i]]
            b0, b1 = boxes[ids[j]]
            pen = all(min(a1[k], b1[k]) - max(a0[k], b0[k]) > 1e-4 for k in range(3))
            assert not pen, f'wardrobe: {ids[i]} overlaps {ids[j]}'
    return dict(
        cavity_min_gltf=cavity[0], cavity_max_gltf=cavity[1],
        solids_gltf={k: [list(v[0]), list(v[1])] for k, v in solids.items()},
        rails_gltf={'left': {'y': 1.48, 'z': 2.20, 'r': 0.012},
                    'right': {'y': 1.75, 'z': 2.20, 'r': 0.012}},
        contents=rows,
    )


drawer_report = verify_drawers()
wardrobe_report = verify_wardrobe()

# ---------------------------------------------------------------------------
# Build proxies in the scene
# ---------------------------------------------------------------------------
proxy_objects = []

for name, spec in DRAWERS.items():
    drawer = bpy.data.objects[name]
    for item in DRAWER_ITEMS[name]:
        shapes = PROPS[item['id']]['shapes']
        for si, sh in enumerate(shapes):
            pos_local_gltf = [item['pos'][k] + sh.get('position', [0, 0, 0])[k] for k in range(3)]
            if sh.get('sphere'):
                r = max(sh['size']) / 2
                ob = add_sphere(f'{item["id"]}_{si}', gltf_to_bl(pos_local_gltf), r,
                                'stamp_knob' if item['id'] == 'wde_53' else 'ball_a', parent=drawer)
            else:
                if item['id'] == 'wde_47':
                    ck = 'sock'
                elif item['id'] in ('wde_48', 'wde_49'):
                    ck = 'sock_edge'
                elif item['id'].startswith('wde_5') and 57 <= int(item['id'].split('_')[1]) <= 76:
                    ck = ('ball_a', 'ball_b', 'ball_c', 'ball_d')[(int(item['id'].split('_')[1]) - 57) % 4]
                elif item['id'] == 'wde_55':
                    ck = 'teeth'
                elif item['id'] == 'wde_53':
                    ck = 'stamp'
                elif item['id'] == 'wde_150':
                    ck = 'frog'
                elif 140 <= int(item['id'].split('_')[1]) <= 148:
                    idx = (int(item['id'].split('_')[1]) - 140) // 3
                    ck = f'outfit_{idx}'
                else:
                    ck = 'stamp'
                ob = add_box(f'{item["id"]}_{si}', gltf_to_bl(pos_local_gltf),
                             gltf_size_to_bl(sh['size']), ck, parent=drawer)
            proxy_objects.append(ob)

for item in WARDROBE_ITEMS:
    color = item['color']
    if item['kind'] == 'box':
        ob = add_box(item['id'], gltf_to_bl(item['pos']),
                     gltf_size_to_bl(item['size']), color)
        proxy_objects.append(ob)
    else:
        c = item['pos']
        cloth_c = (c[0], c[1] - 0.36, c[2])
        proxy_objects.append(add_box(item['id'] + '_cloth', gltf_to_bl(cloth_c),
                                     gltf_size_to_bl([0.28, 0.62, 0.05]), color))
        hook_shapes = [
            ([0.012, 0.009, 0.054], [0.0, 0.067, 0.0]),
            ([0.012, 0.026, 0.008], [0.0, 0.053, 0.030]),
            ([0.012, 0.026, 0.008], [0.0, 0.053, -0.030]),
        ]
        for k, (s, off) in enumerate(hook_shapes):
            p = [c[i] + off[i] for i in range(3)]
            proxy_objects.append(add_box(f'{item["id"]}_hook{k}', gltf_to_bl(p),
                                         gltf_size_to_bl(s), 'brass'))

# ---------------------------------------------------------------------------
# Render setup (same Eevee / world / lights as render_evidence.py)
# ---------------------------------------------------------------------------
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 960
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.film_transparent = False

cam_data = bpy.data.cameras.new('ContentsCam')
cam = bpy.data.objects.new('ContentsCam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.clip_start = 0.03
cam_data.clip_end = 100.0


def look_at(loc, target, lens=24.0, ortho_scale=None):
    cam.location = loc
    direction = Vector(target) - Vector(loc)
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    if ortho_scale is not None:
        cam_data.type = 'ORTHO'
        cam_data.ortho_scale = ortho_scale
    else:
        cam_data.type = 'PERSP'
        cam_data.lens = lens


def render(name):
    scene.render.filepath = str(OUT / name)
    bpy.ops.render.render(write_still=True)
    print('RENDERED_CONTENTS', name)


# drawer cameras: (camera_xyz_bl, target_xyz_bl, lens) — aimed at open tray
DRAWER_CAMS = {
    'Criado_Mudo_Gaveta': ((0.82, -1.25, 1.38), (0.30, -1.90, 0.46), 32),
    'Comoda_Gaveta_1': ((0.55, 1.02, 1.72), (0.55, 1.82, 0.58), 30),
    'Comoda_Gaveta_2': ((0.78, 1.00, 1.42), (0.55, 1.82, 0.27), 30),
    'Escrivaninha_Gaveta_1': ((-0.88, 0.58, 1.22), (-1.51, 1.33, 0.57), 32),
    'Escrivaninha_Gaveta_2': ((-0.88, 0.58, 1.06), (-1.51, 1.33, 0.35), 32),
    'Escrivaninha_Gaveta_3': ((-0.88, 0.58, 0.92), (-1.51, 1.33, 0.12), 32),
    'Guarda_Roupa_Gaveta': ((-0.55, 0.35, 1.15), (-0.85, -1.48, 0.10), 30),
}

for name, (loc, target, lens) in DRAWER_CAMS.items():
    drawer = bpy.data.objects[name]
    spec = DRAWERS[name]
    drawer.location = drawer.location + Vector(spec['axis_bl']) * spec['travel']
    view_layer.update()
    look_at(loc, target, lens=lens)
    render(f'drawer_{name}_open.png')
    drawer.location = drawer.location - Vector(spec['axis_bl']) * spec['travel']
    view_layer.update()

# wardrobe: open both doors ±95° (same pose as render_evidence.py)
esq = bpy.data.objects['Guarda_Roupa_Porta_Esq']
dr = bpy.data.objects['Guarda_Roupa_Porta_Dir']
esq.rotation_euler = (0, 0, math.radians(95))
dr.rotation_euler = (0, 0, math.radians(-95))
view_layer.update()
look_at((-0.85, 0.10, 1.50), (-0.85, -2.19, 1.10), lens=21)
render('wardrobe_doors_open.png')
look_at((-1.65, 0.35, 1.70), (-0.95, -2.19, 1.05), lens=22)
render('wardrobe_doors_open_angle.png')
esq.rotation_euler = (0, 0, 0)
dr.rotation_euler = (0, 0, 0)
view_layer.update()

report = dict(
    drawer_vertical_order={
        'Escrivaninha_Gaveta_1 (top)': 'wde_57-wde_76 (20 rubber balls; old desk drawer 3 top)',
        'Escrivaninha_Gaveta_2 (middle)': 'wde_55 (false teeth box; old desk drawer 2)',
        'Escrivaninha_Gaveta_3 (bottom)': 'wde_53 (stamp; old desk drawer 1 lower)',
        'Comoda_Gaveta_1 (top)': 'wde_150 (spring frog; old low-cabinet drawer 2 upper)',
        'Comoda_Gaveta_2 (bottom)': 'wde_140-148 (3 outfits; old low-cabinet drawer 1 lower)',
        'Criado_Mudo_Gaveta (only)': 'wde_47-49 (sock; unchanged)',
        'Guarda_Roupa_Gaveta (plinth)': 'empty',
    },
    drawers=drawer_report,
    wardrobe=wardrobe_report,
)
(OUT / 'contents-fit.json').write_text(json.dumps(report, indent=1))
print('WROTE', OUT / 'contents-fit.json')
for name, r in drawer_report.items():
    print('FIT', name, 'items', len(r['contents']),
          'min_top_clearance_m', r['min_top_clearance_m'],
          'min_wall_clearance_m', r['min_wall_clearance_m'])
print('FIT wardrobe items', len(wardrobe_report['contents']))
print('DONE')
