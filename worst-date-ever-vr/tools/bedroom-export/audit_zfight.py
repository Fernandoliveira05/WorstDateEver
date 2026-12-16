#!/usr/bin/env python3
"""Coplanar-overlap (z-fighting) audit for the exported bedroom GLB.

Reads the glTF 2.0 binary (world-space triangles + normals, any node
transforms), groups triangles that lie on the same plane within 0.5 mm and
computes 2D triangle-triangle overlap area for every pair:

  * zfight  : coplanar overlapping faces with the SAME facing direction
              (both normals pointing the same way -> visible flicker).
  * contact : coplanar overlapping faces with OPPOSITE facing directions
              (face-to-face mating/resting contact, hidden from view; not a
              z-fight, reported for information).

Usage:
  python3 tools/bedroom-export/audit_zfight.py [glb] [--json out.json]

Exit code 0 when there are zero same-facing coplanar overlaps.
"""
import json
import math
import struct
import sys
from collections import defaultdict
from pathlib import Path

if sys.path and Path(sys.path[0]).name == 'bedroom-export':
    sys.path.pop(0)  # tools/bedroom-export/inspect.py shadows stdlib inspect (numpy)
import numpy as np  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_GLB = ROOT / 'assets/source/scenarios/bedroom.glb'
DIST_TOL = 0.0005          # 0.5 mm coplanarity tolerance
AREA_EPS = 1e-6            # ignore overlaps smaller than 1 mm^2

COMPONENT_DTYPES = {
    5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16,
    5125: np.uint32, 5126: np.float32,
}
TYPE_COUNTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load_glb(path):
    data = Path(path).read_bytes()
    magic, version, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF' and version == 2, 'not a glTF 2.0 binary'
    off = 12
    jchunk = None
    bchunk = None
    while off < length:
        clen, ctype = struct.unpack_from('<I4s', data, off)
        payload = data[off + 8: off + 8 + clen]
        if ctype == b'JSON':
            jchunk = json.loads(payload.decode('utf-8'))
        elif ctype == b'BIN\x00':
            bchunk = payload
        off += 8 + clen
    return jchunk, bchunk


def accessor_array(gltf, binary, idx):
    acc = gltf['accessors'][idx]
    bv = gltf['bufferViews'][acc['bufferView']]
    dtype = np.dtype(COMPONENT_DTYPES[acc['componentType']])
    ncomp = TYPE_COUNTS[acc['type']]
    count = acc['count']
    start = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    stride = bv.get('byteStride', dtype.itemsize * ncomp)
    if stride == dtype.itemsize * ncomp:
        arr = np.frombuffer(binary, dtype=dtype, count=count * ncomp, offset=start)
    else:
        rows = []
        for i in range(count):
            rows.append(np.frombuffer(binary, dtype=dtype, count=ncomp, offset=start + i * stride))
        arr = np.concatenate(rows)
    arr = arr.reshape(count, ncomp)
    if acc.get('normalized'):
        info = np.iinfo(dtype)
        arr = arr.astype(np.float64) / info.max
    return arr


def node_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], dtype=np.float64).reshape(4, 4).T
    t = np.array(node.get('translation', [0, 0, 0]), dtype=np.float64)
    r = np.array(node.get('rotation', [0, 0, 0, 1]), dtype=np.float64)
    s = np.array(node.get('scale', [1, 1, 1]), dtype=np.float64)
    x, y, z, w = r
    R = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])
    M = np.eye(4)
    M[:3, :3] = R * s[None, :]
    M[:3, 3] = t
    return M


def clip_polygon(subject, clip):
    """Sutherland-Hodgman: clip `subject` polygon by convex CCW `clip`."""
    out = list(subject)
    n = len(clip)
    for i in range(n):
        a = clip[i]
        b = clip[(i + 1) % n]
        ex, ey = b[0] - a[0], b[1] - a[1]

        def inside(p):
            return ex * (p[1] - a[1]) - ey * (p[0] - a[0]) >= -1e-12

        inp = out
        out = []
        if not inp:
            break
        prev = inp[-1]
        prev_inside = inside(prev)
        for cur in inp:
            cur_inside = inside(cur)
            if cur_inside:
                if not prev_inside:
                    out.append(intersect(prev, cur, a, b))
                out.append(cur)
            elif prev_inside:
                out.append(intersect(prev, cur, a, b))
            prev, prev_inside = cur, cur_inside
    return out


def intersect(p, q, a, b):
    # line segment p-q with infinite line a-b
    d1 = (q[0] - p[0], q[1] - p[1])
    d2 = (b[0] - a[0], b[1] - a[1])
    den = d1[0] * d2[1] - d1[1] * d2[0]
    if abs(den) < 1e-15:
        return q
    t = ((a[0] - p[0]) * d2[1] - (a[1] - p[1]) * d2[0]) / den
    return (p[0] + t * d1[0], p[1] + t * d1[1])


def signed_area(poly):
    if len(poly) < 3:
        return 0.0
    s = 0.0
    for i in range(len(poly)):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % len(poly)]
        s += x1 * y2 - x2 * y1
    return s * 0.5


def polygon_area(poly):
    return abs(signed_area(poly))


def tri_overlap_area(t1, t2):
    """Both triangles given as 3x2 2D arrays (any winding)."""
    # make both triangles CCW so Sutherland-Hodgman clipping is valid
    if signed_area(t1) < 0:
        t1 = t1[::-1]
    if signed_area(t2) < 0:
        t2 = t2[::-1]
    if abs(signed_area(t1)) < 1e-12 or abs(signed_area(t2)) < 1e-12:
        return 0.0
    poly = clip_polygon([tuple(p) for p in t1], [tuple(p) for p in t2])
    return polygon_area(poly)


def audit(glb_path):
    gltf, binary = load_glb(glb_path)
    materials = gltf.get('materials', [])
    mat_double = [bool(m.get('doubleSided', False)) for m in materials]

    # nodes: world matrices (handle hierarchy)
    nodes = gltf.get('nodes', [])
    world = {}

    def compute_world(i, parent=np.eye(4)):
        n = nodes[i]
        M = parent @ node_matrix(n)
        world[i] = M
        for c in n.get('children', []):
            compute_world(c, M)

    for s in gltf.get('scenes', []):
        for r in s.get('nodes', []):
            compute_world(r)

    nodes_tris = []  # dicts per triangle
    entries = []
    for ni, n in enumerate(nodes):
        if 'mesh' not in n:
            continue
        M = world.get(ni, np.eye(4))
        R = M[:3, :3]
        det = np.linalg.det(R)
        name = n.get('name', f'node{ni}')
        mesh = gltf['meshes'][n['mesh']]
        for prim in mesh['primitives']:
            pos = accessor_array(gltf, binary, prim['attributes']['POSITION']).astype(np.float64)
            idx = accessor_array(gltf, binary, prim['indices']).reshape(-1).astype(np.int64) \
                if 'indices' in prim else np.arange(len(pos))
            mat_i = prim.get('material', 0)
            wp = (pos @ R.T) + M[:3, 3]
            tris = wp[idx.reshape(-1, 3)]
            e1 = tris[:, 1] - tris[:, 0]
            e2 = tris[:, 2] - tris[:, 0]
            nrm = np.cross(e1, e2)
            ln = np.linalg.norm(nrm, axis=1)
            good = ln > 1e-12
            tris = tris[good]
            nrm = nrm[good] / ln[good][:, None]
            if det < 0:
                nrm = -nrm
            entries.append(dict(node=name, mat=mat_i, tris=tris, normals=nrm))

    # group triangles by CANONICAL quantized normal (n and -n share a bucket
    # so that same-facing overlaps and opposite-facing contacts are both found)
    buckets = defaultdict(list)
    for ei, e in enumerate(entries):
        nq = np.round(e['normals'] / 0.004).astype(np.int64)
        for ti in range(len(e['tris'])):
            q = nq[ti]
            # canonical sign: make first non-zero component positive
            if q[0] < 0 or (q[0] == 0 and (q[1] < 0 or (q[1] == 0 and q[2] < 0))):
                key = (-int(q[0]), -int(q[1]), -int(q[2]))
            else:
                key = (int(q[0]), int(q[1]), int(q[2]))
            buckets[key].append((ei, ti))

    # Build records with plane d, bbox (3D), 2D coords lazily
    zfight_pairs = defaultdict(lambda: dict(area=0.0, count=0, nodes=None, mats=None))
    contact_pairs = defaultdict(lambda: dict(area=0.0, count=0, nodes=None, mats=None))
    checked = 0

    def plane_basis(n):
        # returns two orthonormal in-plane axes
        if abs(n[2]) < 0.9:
            u = np.cross(n, np.array([0.0, 0.0, 1.0]))
        else:
            u = np.cross(n, np.array([0.0, 1.0, 0.0]))
        u /= np.linalg.norm(u)
        v = np.cross(n, u)
        return u, v

    for key, items in buckets.items():
        if len(items) < 2:
            continue
        # Build triangle records grouped by plane offset d within 0.5 mm
        recs = []
        for (ei, ti) in items:
            e = entries[ei]
            tri = e['tris'][ti]
            n = e['normals'][ti]
            # canonical plane normal for offset computation
            nc = n
            for comp in n:
                if abs(comp) > 1e-9:
                    if comp < 0:
                        nc = -n
                    break
            d = float(np.dot(nc, tri[0]))
            recs.append((d, ei, ti, tri, n, nc))
        recs.sort(key=lambda r: r[0])
        # sliding window over d (window 0.5 mm); compare only pairs whose
        # normals are actually parallel (dot > 0.998 or < -0.998) and bboxes overlap
        for i in range(len(recs)):
            d1, ei1, ti1, tri1, n1, nc1 = recs[i]
            j = i + 1
            while j < len(recs) and recs[j][0] - d1 < DIST_TOL:
                d2, ei2, ti2, tri2, n2, nc2 = recs[j]
                j += 1
                if ei1 == ei2 and ti1 == ti2:
                    continue
                dotn = float(np.dot(n1, n2))
                same = dotn > 0.998
                opp = dotn < -0.998
                if not (same or opp):
                    continue
                # quick bbox overlap in 3D
                if (tri1.max(axis=0) < tri2.min(axis=0) - 1e-9).any() or \
                   (tri2.max(axis=0) < tri1.min(axis=0) - 1e-9).any():
                    continue
                # plane distance check (use n1 for both since parallel)
                dd1 = float(np.dot(nc1, tri2[0]))
                if abs(dd1 - d1) >= DIST_TOL:
                    continue
                checked += 1
                u, v = plane_basis(n1)
                t1 = np.stack([tri1 @ u, tri1 @ v], axis=1)
                t2 = np.stack([tri2 @ u, tri2 @ v], axis=1)
                # 2D bbox reject
                if (t1.max(axis=0) < t2.min(axis=0) - 1e-9).any() or \
                   (t2.max(axis=0) < t1.min(axis=0) - 1e-9).any():
                    continue
                area = tri_overlap_area(t1, t2)
                if area < AREA_EPS:
                    continue
                e1, e2 = entries[ei1], entries[ei2]
                names = tuple(sorted((e1['node'], e2['node'])))
                if e1['node'] == e2['node']:
                    names = (e1['node'], e1['node'])
                matn = tuple(sorted((materials[e1['mat']].get('name', '?') if materials else '?',
                                     materials[e2['mat']].get('name', '?') if materials else '?')))
                pkey = (names, matn)
                target = zfight_pairs if same else contact_pairs
                rec = target[pkey]
                rec['area'] += area
                rec['count'] += 1
                rec['nodes'] = names
                rec['mats'] = matn
                cen = (tri1.mean(axis=0) + tri2.mean(axis=0)) / 2 * area
                rec['_csum'] = rec.get('_csum', np.zeros(3)) + cen
                if len(rec.setdefault('_samples', [])) < 6:
                    rec['_samples'].append(dict(
                        normal=[round(float(x), 3) for x in n1],
                        c1=[round(float(x), 3) for x in tri1.mean(axis=0)],
                        c2=[round(float(x), 3) for x in tri2.mean(axis=0)],
                        area_cm2=round(area * 1e4, 4)))
    return zfight_pairs, contact_pairs, checked, len(entries)


def main():
    args = sys.argv[1:]
    json_out = None
    if '--json' in args:
        i = args.index('--json')
        json_out = args[i + 1]
        args = args[:i] + args[i + 2:]
    glb = Path(args[0]) if args else DEFAULT_GLB
    zf, ct, checked, nprims = audit(glb)
    total_zf_area = sum(v['area'] for v in zf.values())
    total_ct_area = sum(v['area'] for v in ct.values())
    print(f'Z-FIGHT AUDIT {glb}')
    print(f'  primitives checked: {nprims}; candidate coplanar pairs tested: {checked}')
    print(f'  same-facing coplanar overlaps (z-fighting): {sum(v["count"] for v in zf.values())} pairs, '
          f'{total_zf_area * 1e4:.2f} cm^2, {len(zf)} node/material groups')
    for (names, mats), v in sorted(zf.items(), key=lambda kv: -kv[1]['area'])[:60]:
        cen = v.get('_csum', np.zeros(3)) / max(v['area'], 1e-12)
        print(f'    ZFIGHT {v["area"] * 1e4:8.2f} cm^2  {v["count"]:4d} tris  {names[0]} <-> {names[1]}  '
              f'[{mats[0]} | {mats[1]}]  @({cen[0]:.2f},{cen[1]:.2f},{cen[2]:.2f})')
    print(f'  opposite-facing coplanar contacts (mating, hidden): '
          f'{sum(v["count"] for v in ct.values())} pairs, {total_ct_area * 1e4:.2f} cm^2, '
          f'{len(ct)} node/material groups')
    for (names, mats), v in sorted(ct.items(), key=lambda kv: -kv[1]['area'])[:80]:
        print(f'    CONTACT {v["area"] * 1e4:8.2f} cm^2  {v["count"]:4d} tris  {names[0]} <-> {names[1]}  '
              f'[{mats[0]} | {mats[1]}]')
    report = {
        'glb': str(glb),
        'tolerance_m': DIST_TOL,
        'area_epsilon_m2': AREA_EPS,
        'primitives_checked': nprims,
        'candidate_pairs_tested': checked,
        'same_facing_coplanar_overlaps': {
            'pairs': sum(v['count'] for v in zf.values()),
            'area_cm2': round(total_zf_area * 1e4, 4),
            'groups': [dict(nodes=list(k[0]), materials=list(k[1]), area_cm2=round(v['area'] * 1e4, 4),
                            triangles=v['count'],
                            centroid=[round(float(c), 3) for c in (v.get('_csum', np.zeros(3)) / max(v['area'], 1e-12))],
                            samples=v.get('_samples', [])) for k, v in
                       sorted(zf.items(), key=lambda kv: -kv[1]['area'])],
        },
        'opposite_facing_contacts': {
            'pairs': sum(v['count'] for v in ct.values()),
            'area_cm2': round(total_ct_area * 1e4, 4),
            'groups': [dict(nodes=list(k[0]), materials=list(k[1]), area_cm2=round(v['area'] * 1e4, 4),
                            triangles=v['count'],
                            centroid=[round(float(c), 3) for c in (v.get('_csum', np.zeros(3)) / max(v['area'], 1e-12))],
                            samples=v.get('_samples', [])) for k, v in
                       sorted(ct.items(), key=lambda kv: -kv[1]['area'])],
        },
    }
    if json_out:
        Path(json_out).write_text(json.dumps(report, indent=2))
        print('WROTE', json_out)
    print('RESULT', 'PASS (0 z-fighting overlaps)' if not zf else 'FAIL')
    return 0 if not zf else 1


if __name__ == '__main__':
    sys.exit(main())
