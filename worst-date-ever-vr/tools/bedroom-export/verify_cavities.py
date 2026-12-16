"""Verify drawer carcass cavities and export compound-box colliders.

Run with:
  blender -b --python tools/bedroom-export/verify_cavities.py

Reads : assets/source/scenarios/bedroom.blend
Writes: tools/bedroom-export/bedroom-colliders.json

For every drawer carcass (Criado_Mudo, Comoda, Escrivaninha, Guarda_Roupa)
the script:
  * verifies the carved cavity is hollow (3x3x3 sample points inside are all
    outside the solid mesh),
  * raycasts the six cavity directions from its centre to measure the 5 solid
    walls and confirm the front side is open,
  * measures the real clearance between the cavity walls and the drawer tray
    outer box (tray + front panel + handle excluded),
  * subtracts the open cavities from the carcass body box to produce a
    compound-box collider list that leaves every cavity open toward the room.
"""
import bpy
import json
import sys
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BLEND = ROOT / 'assets/source/scenarios/bedroom.blend'
OUT = HERE / 'bedroom-colliders.json'

bpy.ops.wm.open_mainfile(filepath=str(BLEND))
view_layer = bpy.context.view_layer
view_layer.update()

# All boxes are world-space Blender coordinates (x, y, z) metres.
# cavity box = carved void clipped to the carcass body (front side open).
CARCASSES = {
    'Criado_Mudo': {
        'outer': (0.08, 0.52, -2.479, -2.099, 0.42, 0.62),
        'cavities': [
            dict(drawer='Criado_Mudo_Gaveta', box=(0.110, 0.490, -2.425, -2.099, 0.446, 0.574),
                 open_blender=+1),  # open toward +Y Blender
        ],
    },
    'Comoda': {
        'outer': (0.15, 0.95, 2.03, 2.48, 0.08, 0.82),
        'cavities': [
            dict(drawer='Comoda_Gaveta_1', box=(0.190, 0.910, 2.03, 2.445, 0.486, 0.734),
                 open_blender=-1),
            dict(drawer='Comoda_Gaveta_2', box=(0.190, 0.910, 2.03, 2.445, 0.166, 0.414),
                 open_blender=-1),
        ],
    },
    'Escrivaninha': {
        'outer': (-1.74, -1.28, 1.85, 2.46, 0.01, 0.72),
        'cavities': [
            dict(drawer='Escrivaninha_Gaveta_1', box=(-1.710, -1.310, 1.85, 2.402, 0.511, 0.669),
                 open_blender=-1),
            dict(drawer='Escrivaninha_Gaveta_2', box=(-1.710, -1.310, 1.85, 2.402, 0.291, 0.449),
                 open_blender=-1),
            dict(drawer='Escrivaninha_Gaveta_3', box=(-1.710, -1.310, 1.85, 2.402, 0.061, 0.219),
                 open_blender=-1),
        ],
    },
    'Guarda_Roupa': {
        'outer': (-1.45, -0.25, -2.499, -1.909, 0.0, 0.18),
        'cavities': [
            dict(drawer='Guarda_Roupa_Gaveta', box=(-1.410, -0.290, -2.415, -1.909, 0.031, 0.129),
                 open_blender=+1),
        ],
    },
}


def bl_box_to_gltf(b):
    x0, x1, y0, y1, z0, z1 = b
    mn = [x0, z0, -y1]
    mx = [x1, z1, -y0]
    return {
        'min': [round(v, 4) for v in mn],
        'max': [round(v, 4) for v in mx],
        'center': [round((mn[i] + mx[i]) / 2, 4) for i in range(3)],
        'size': [round(mx[i] - mn[i], 4) for i in range(3)],
    }


def bl_point_to_gltf(p):
    return [round(p[0], 4), round(p[2], 4), round(-p[1], 4)]


def boxes_overlap(a, b, eps=1e-9):
    return (a[0] < b[1] - eps and a[1] > b[0] + eps and
            a[2] < b[3] - eps and a[3] > b[2] + eps and
            a[4] < b[5] - eps and a[5] > b[4] + eps)


def subtract_box(p, c):
    """Return p minus c as a list of disjoint boxes."""
    if not boxes_overlap(p, c):
        return [p]
    ix0, ix1 = max(p[0], c[0]), min(p[1], c[1])
    iy0, iy1 = max(p[2], c[2]), min(p[3], c[3])
    iz0, iz1 = max(p[4], c[4]), min(p[5], c[5])
    out = []

    def add(x0, x1, y0, y1, z0, z1):
        if x1 - x0 > 1e-7 and y1 - y0 > 1e-7 and z1 - z0 > 1e-7:
            out.append((x0, x1, y0, y1, z0, z1))

    # slabs left/right of the cut in x
    add(p[0], ix0, p[2], p[3], p[4], p[5])
    add(ix1, p[1], p[2], p[3], p[4], p[5])
    # within the cut x-range, slabs front/back in y
    add(ix0, ix1, p[2], iy0, p[4], p[5])
    add(ix0, ix1, iy1, p[3], p[4], p[5])
    # within the cut x/y footprint, slabs below/above in z
    add(ix0, ix1, iy0, iy1, p[4], iz0)
    add(ix0, ix1, iy0, iy1, iz1, p[5])
    return out


def subtract_boxes(outer, cuts):
    pieces = [outer]
    for c in cuts:
        ci = (max(outer[0], c[0]), min(outer[1], c[1]), max(outer[2], c[2]),
              min(outer[3], c[3]), max(outer[4], c[4]), min(outer[5], c[5]))
        if ci[1] <= ci[0] or ci[3] <= ci[2] or ci[5] <= ci[4]:
            continue
        new = []
        for p in pieces:
            new += subtract_box(p, ci)
        pieces = new
    return pieces


def mesh_world_bbox(obj):
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    return ([min(p[k] for p in pts) for k in range(3)],
            [max(p[k] for p in pts) for k in range(3)])


def tray_outer_bbox(drawer_obj, mat_name='QT_Madeira_Clara'):
    """World bbox of the tray boards (islands using the tray wood material)."""
    me = drawer_obj.data
    mw = drawer_obj.matrix_world
    mats = [m.name for m in me.materials]
    parent = list(range(len(me.vertices)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for e in me.edges:
        a, b = find(e.vertices[0]), find(e.vertices[1])
        if a != b:
            parent[b] = a
    comps = {}
    for i in range(len(me.vertices)):
        comps.setdefault(find(i), []).append(i)
    pts = []
    for idxs in comps.values():
        vset = set(idxs)
        ms = {mats[p.material_index] for p in me.polygons if p.vertices[0] in vset}
        if mat_name in ms and ms == {mat_name}:
            pts += [mw @ me.vertices[i].co for i in idxs]
    assert pts, f'no tray islands found in {drawer_obj.name}'
    return ([min(p[k] for p in pts) for k in range(3)],
            [max(p[k] for p in pts) for k in range(3)])


def make_bvh(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    obj_eval = obj.evaluated_get(depsgraph)
    me = obj_eval.to_mesh()
    tree = BVHTree.FromPolygons([obj.matrix_world @ v.co for v in me.vertices],
                                [tuple(p.vertices) for p in me.polygons])
    obj_eval.to_mesh_clear()
    return tree


def ray_hit(tree, origin, direction, max_dist=5.0):
    loc, nrm, idx, dist = tree.ray_cast(Vector(origin), Vector(direction).normalized(), max_dist)
    return loc, dist if loc is not None else None


def is_inside(tree, pt, direction=(1.0, 0.0, 0.0)):
    d = Vector(direction).normalized()
    o = Vector(pt)
    count = 0
    for _ in range(64):
        loc, nrm, idx, dist = tree.ray_cast(o, d, 10.0)
        if loc is None:
            break
        count += 1
        o = loc + d * 1e-5
    return (count % 2) == 1, count


report = {
    'schema': 'wde-bedroom-colliders/1',
    'generated_by': 'tools/bedroom-export/verify_cavities.py',
    'source': 'assets/source/scenarios/bedroom.blend',
    'coordinates': 'world glTF Y-up metres (x, y=up, z=-Blender y); '
                   'drawers slide horizontally out of the open cavity face (+z or -z)',
    'notes': [
        'compound_solid_boxes leave every carved cavity open toward the room; '
        'use them as static box colliders for the carcass body instead of one solid bbox',
        'cavity boxes are the carved voids clipped to the carcass body (front open)',
        'clearances are measured between each cavity wall and the drawer tray outer box '
        '(front panel and handle excluded); positive = no clipping',
        'Comoda cavities were extended to y_Blender=2.445 (glTF z=-2.445) so the tray back '
        'board (z=-2.436) clears the back wall by 9 mm',
    ],
    'carcasses': {},
}

all_ok = True
for carc_name, spec in CARCASSES.items():
    carc = bpy.data.objects[carc_name]
    tree = make_bvh(carc)
    outer = spec['outer']
    cuts = [c['box'] for c in spec['cavities']]
    solid_boxes = subtract_boxes(outer, cuts)
    entry = {
        'node': carc_name,
        'body_outer_box': bl_box_to_gltf(outer),
        'compound_solid_boxes': [bl_box_to_gltf(b) for b in sorted(solid_boxes)],
        'cavities': [],
    }
    for cav in spec['cavities']:
        x0, x1, y0, y1, z0, z1 = cav['box']
        cx, cy, cz = (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2
        centre_bl = Vector((cx, cy, cz))
        # --- hollow test: 3x3x3 grid strictly inside the cavity box
        inside_hits = 0
        samples = 0
        for fx in (0.15, 0.5, 0.85):
            for fy in (0.15, 0.5, 0.85):
                for fz in (0.15, 0.5, 0.85):
                    p = Vector((x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy, z0 + (z1 - z0) * fz))
                    ins, _ = is_inside(tree, p)
                    samples += 1
                    if ins:
                        inside_hits += 1
        hollow_ok = inside_hits == 0
        # --- raycast the 6 directions from the cavity centre
        open_sign = cav['open_blender']  # +1 => open toward +Y blender, -1 => open toward -Y
        dirs = {
            '+x': Vector((1, 0, 0)), '-x': Vector((-1, 0, 0)),
            '+y_up': Vector((0, 0, 1)), '-y_down': Vector((0, 0, -1)),
            'front(+y_bl)' if open_sign > 0 else 'front(-y_bl)': Vector((0, open_sign, 0)),
            'back(-y_bl)' if open_sign > 0 else 'back(+y_bl)': Vector((0, -open_sign, 0)),
        }
        boundaries = {}
        walls_ok = True
        for key, d in dirs.items():
            loc, dist = ray_hit(tree, centre_bl, d, 5.0)
            if key.startswith('front'):
                # open side: no carcass surface within the cavity depth (+2 cm margin)
                depth = abs((y1 - y0) if open_sign > 0 else (y1 - y0))
                ok = (dist is None) or (dist > (y1 - y0) / 2 + 0.002)
                boundaries[key] = {'hit': dist is not None, 'distance_m': round(dist, 4) if dist is not None else None,
                                   'open_ok': bool(ok)}
                walls_ok = walls_ok and ok
            else:
                expected = abs(d.x) * (x1 - x0) / 2 + abs(d.y) * (y1 - y0) / 2 + abs(d.z) * (z1 - z0) / 2
                ok = dist is not None and abs(dist - expected) < 0.003
                boundaries[key] = {'hit': dist is not None, 'distance_m': round(dist, 4) if dist is not None else None,
                                   'expected_m': round(expected, 4),
                                   'location_gltf': bl_point_to_gltf(loc) if loc is not None else None,
                                   'ok': bool(ok)}
                walls_ok = walls_ok and ok
        # --- tray outer box & clearances (in glTF axes)
        drawer = bpy.data.objects[cav['drawer']]
        tmn, tmx = tray_outer_bbox(drawer)
        tray_gltf = bl_box_to_gltf((tmn[0], tmx[0], tmn[1], tmx[1], tmn[2], tmx[2]))
        cav_gltf = bl_box_to_gltf(cav['box'])
        cmin, cmax = cav_gltf['min'], cav_gltf['max']
        pmin, pmax = tray_gltf['min'], tray_gltf['max']
        clr = {
            'x_min_mm': round((pmin[0] - cmin[0]) * 1000, 2),
            'x_max_mm': round((cmax[0] - pmax[0]) * 1000, 2),
            'y_bottom_mm': round((pmin[1] - cmin[1]) * 1000, 2),
            'y_top_mm': round((cmax[1] - pmax[1]) * 1000, 2),
        }
        open_face_gltf = '-z' if open_sign > 0 else '+z'
        if open_face_gltf == '-z':
            # open toward -Z: back wall at +Z side of cavity
            clr['back_mm'] = round((cmax[2] - pmax[2]) * 1000, 2)
            clr['front_recess_mm'] = round((pmin[2] - cmin[2]) * 1000, 2)
        else:
            clr['back_mm'] = round((pmin[2] - cmin[2]) * 1000, 2)
            clr['front_recess_mm'] = round((cmax[2] - pmax[2]) * 1000, 2)
        min_clr = min(clr['x_min_mm'], clr['x_max_mm'], clr['y_bottom_mm'], clr['y_top_mm'], clr['back_mm'])
        clr_ok = min_clr > 0.9
        ok = hollow_ok and walls_ok and clr_ok
        all_ok = all_ok and ok
        cav_entry = {
            'drawer_node': cav['drawer'],
            'cavity_box_gltf': cav_gltf,
            'open_face_gltf': open_face_gltf,
            'tray_outer_box_gltf': tray_gltf,
            'clearances_mm': clr,
            'min_clearance_mm': round(min_clr, 2),
            'hollow_samples': samples,
            'hollow_inside_samples': inside_hits,
            'hollow_ok': hollow_ok,
            'raycast_boundaries': boundaries,
            'walls_ok': walls_ok,
            'ok': ok,
        }
        entry['cavities'].append(cav_entry)
        print(f"CAVITY {carc_name:14s} {cav['drawer']:24s} hollow={hollow_ok} "
              f"({samples - inside_hits}/{samples} empty samples) walls={walls_ok} "
              f"clearances={clr} min={min_clr:.1f}mm ok={ok}")
    report['carcasses'][carc_name] = entry

report['all_ok'] = all_ok
OUT.write_text(json.dumps(report, indent=2))
print('WROTE', OUT, 'all_ok=', all_ok)
if not all_ok:
    sys.exit(1)
