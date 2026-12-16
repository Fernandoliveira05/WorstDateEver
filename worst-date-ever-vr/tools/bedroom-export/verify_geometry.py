"""Measure and validate the prepared Pietra bedroom blend.

Run with:
  blender -b assets/source/scenarios/bedroom.blend --python tools/bedroom-export/verify_geometry.py

Prints a JSON report to stdout (between markers) and a human summary.
Checks:
  * every mesh: world bbox, dims, tris, material list
  * closed-pose drawer vs carcass triangle intersection (BVH overlap)
  * drawer fully-open pose (translated along its axis by travel) vs every
    other object (BVH overlap)
  * door open pose (rotated about hinge) vs every other object
  * drawer interior boxes
"""
import bpy
import bmesh
import json
import math
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

view_layer = bpy.context.view_layer
view_layer.update()

OPENABLES = {
    'Criado_Mudo_Gaveta': dict(kind='drawer', axis=(0, 1, 0), travel=0.34, parent='Criado_Mudo'),
    'Comoda_Gaveta_1': dict(kind='drawer', axis=(0, -1, 0), travel=0.41, parent='Comoda'),
    'Comoda_Gaveta_2': dict(kind='drawer', axis=(0, -1, 0), travel=0.41, parent='Comoda'),
    'Escrivaninha_Gaveta_1': dict(kind='drawer', axis=(0, -1, 0), travel=0.57, parent='Escrivaninha'),
    'Escrivaninha_Gaveta_2': dict(kind='drawer', axis=(0, -1, 0), travel=0.57, parent='Escrivaninha'),
    'Escrivaninha_Gaveta_3': dict(kind='drawer', axis=(0, -1, 0), travel=0.57, parent='Escrivaninha'),
    'Guarda_Roupa_Gaveta': dict(kind='drawer', axis=(0, 1, 0), travel=0.52, parent='Guarda_Roupa'),
    'Guarda_Roupa_Porta_Esq': dict(kind='door', axis=(0, 0, 1), open_angle=math.radians(95), parent='Guarda_Roupa'),
    'Guarda_Roupa_Porta_Dir': dict(kind='door', axis=(0, 0, 1), open_angle=math.radians(-95), parent='Guarda_Roupa'),
}


def world_verts(o):
    mw = o.matrix_world
    return [mw @ v.co for v in o.data.vertices]


def bbox(o):
    pts = world_verts(o)
    mn = [round(min(p[i] for p in pts), 4) for i in range(3)]
    mx = [round(max(p[i] for p in pts), 4) for i in range(3)]
    return mn, mx


def bvh_of(o):
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(o.matrix_world)
    bm.normal_update()
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    return tree


def translated_bvh(o, delta):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.transform(Matrix.Translation(Vector(delta)) @ o.matrix_world)
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    return tree


def rotated_bvh(o, pivot, axis, angle):
    rot = Matrix.Translation(Vector(pivot)) @ Matrix.Rotation(angle, 4, Vector(axis)) @ Matrix.Translation(-Vector(pivot))
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.transform(rot @ o.matrix_world)
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    return tree


def mesh_islands(o):
    me = o.data
    parent = list(range(len(me.vertices)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for e in me.edges:
        ra, rb = find(e.vertices[0]), find(e.vertices[1])
        if ra != rb:
            parent[rb] = ra
    groups = {}
    for i in range(len(me.vertices)):
        groups.setdefault(find(i), []).append(i)
    polys_by_root = {}
    vroot = {i: find(i) for i in range(len(me.vertices))}
    for p in me.polygons:
        r = vroot[p.vertices[0]]
        polys_by_root.setdefault(r, []).append(p)
    out = []
    mw = o.matrix_world
    for r, idxs in groups.items():
        pts = [mw @ me.vertices[i].co for i in idxs]
        mn = [min(p[k] for p in pts) for k in range(3)]
        mx = [max(p[k] for p in pts) for k in range(3)]
        mats = sorted({me.materials[p.material_index].name for p in polys_by_root.get(r, [])
                       if p.material_index < len(me.materials) and me.materials[p.material_index]})
        out.append(dict(mn=mn, mx=mx, mats=mats, nverts=len(idxs)))
    return out


def drawer_interior(o):
    """Derive the usable interior box from the tray parts (world coords)."""
    parts = mesh_islands(o)
    front = None
    bottoms, sides, backs = [], [], []
    total = bbox(o)
    for p in parts:
        mn, mx, mats = p['mn'], p['mx'], p['mats']
        dims = [mx[i] - mn[i] for i in range(3)]
        if 'QT_Latao' in mats:
            continue
        if dims[0] > 0.5 * (total[1][0] - total[0][0]) and 0.015 <= dims[1] <= 0.03:
            front = p
        elif dims[2] <= 0.016 and dims[0] > 0.25 and dims[1] > 0.15:
            bottoms.append(p)
        elif dims[0] <= 0.016 and dims[2] > 0.04:
            sides.append(p)
        elif dims[1] <= 0.016 and dims[2] > 0.04:
            backs.append(p)
    if not (front and bottoms and sides and backs):
        return {'parts': len(parts), 'error': 'could not classify parts',
                'part_boxes': [[round(v, 4) for v in p['mn']] + [round(v, 4) for v in p['mx']] for p in parts]}
    bottom = min(bottoms, key=lambda p: p['mn'][2])
    # two side walls -> interior x between the inner faces
    sx_sorted = sorted(sides, key=lambda p: p['mn'][0])
    x0 = sx_sorted[0]['mx'][0]
    x1 = sx_sorted[-1]['mn'][0]
    z0 = bottom['mx'][2]
    z1 = min(p['mx'][2] for p in sides)
    # back wall inner face: the face towards the front panel
    back = backs[0]
    if front['mx'][1] > back['mx'][1]:
        # front panel at high Y, drawer opens toward -Y
        opens = '-Y'
        y_in_back = back['mx'][1]
        y_in_front = front['mn'][1]
    else:
        opens = '+Y'
        y_in_back = back['mn'][1]
        y_in_front = front['mx'][1]
    y0, y1 = min(y_in_front, y_in_back), max(y_in_front, y_in_back)
    org = o.matrix_world.translation
    # interior bounds in world, ordered min/max
    return dict(
        opens_toward_y=opens,
        world_mn=[round(x0, 4), round(y0, 4), round(z0, 4)],
        world_mx=[round(x1, 4), round(y1, 4), round(z1, 4)],
        size=[round(x1 - x0, 4), round(y1 - y0, 4), round(z1 - z0, 4)],
        local_mn=[round(x0 - org.x, 4), round(y0 - org.y, 4), round(z0 - org.z, 4)],
        local_mx=[round(x1 - org.x, 4), round(y1 - org.y, 4), round(z1 - org.z, 4)],
        origin=[round(org.x, 4), round(org.y, 4), round(org.z, 4)],
        tray_depth_along_axis=round(abs((front['mx'][1] if opens == '-Y' else front['mn'][1]) - (back['mn'][1] if opens == '-Y' else back['mx'][1])), 4),
    )


meshes = [o for o in bpy.data.objects if o.type == 'MESH']
trees = {o.name: bvh_of(o) for o in meshes}

report = {}
tris_total = 0
for o in sorted(meshes, key=lambda o: (o.users_collection[0].name if o.users_collection else '', o.name)):
    mn, mx = bbox(o)
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    tris_total += tris
    mats = [m.name for m in o.data.materials if m]
    report[o.name] = dict(
        collection=o.users_collection[0].name if o.users_collection else '',
        origin=[round(v, 4) for v in o.location],
        mn=mn, mx=mx,
        dims=[round(mx[i] - mn[i], 4) for i in range(3)],
        center=[round((mn[i] + mx[i]) / 2, 4) for i in range(3)],
        tris=tris, verts=len(o.data.vertices), mats=mats,
    )

# openable checks
checks = {}
for name, spec in OPENABLES.items():
    o = bpy.data.objects[name]
    res = {}
    if spec['kind'] == 'drawer':
        res['interior'] = drawer_interior(o)
        delta = tuple(Vector(spec['axis']) * spec['travel'])
        t = translated_bvh(o, delta)
        hits = []
        for other in meshes:
            if other.name == name:
                continue
            if trees[other.name].overlap(t):
                hits.append(other.name)
        res['open_hits'] = hits
        # closed hits against parent only
        res['closed_hits_parent'] = bool(trees[spec['parent']].overlap(trees[name]))
    else:
        t = rotated_bvh(o, o.matrix_world.translation, spec['axis'], spec['open_angle'])
        hits = []
        for other in meshes:
            if other.name == name:
                continue
            if trees[other.name].overlap(t):
                hits.append(other.name)
        res['open_hits'] = hits
    checks[name] = res

# pairwise triangle intersections among all static meshes (excluding openables
# vs own carcass and known architectural joins)
openable_names = set(OPENABLES)
OPEN_HIT_EXPECTED = set()
pairs = []
for i, a in enumerate(meshes):
    for b in meshes[i + 1:]:
        if trees[a.name].overlap(trees[b.name]):
            pairs.append((a.name, b.name))

print('@@JSON_START@@')
print(json.dumps(dict(objects=report, checks=checks, pairs=pairs, tris_total=tris_total), ensure_ascii=False))
print('@@JSON_END@@')

print('=== CHECKS ===')
for name, res in checks.items():
    print(name, json.dumps(res, ensure_ascii=False)[:400])
print('=== PAIR OVERLAPS (triangle intersections) ===')
for a, b in pairs:
    print(' ', a, '<->', b)
print('TRIS_TOTAL', tris_total)
