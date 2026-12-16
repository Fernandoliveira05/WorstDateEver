#!/usr/bin/env python3
"""Round-3 numeric measurements (no eyeballing).

Sub-commands:

  chair   world-space armrest measurements read straight from the exported
          bedroom GLB (node transforms applied, i.e. what the game loads),
          split into connected components, reporting pad/post/bracket top Z
          per side and the per-component vertical stack.

  props   prop-level numbers that need a BVH: hanger-vs-shirt intersection
          (wood penetrating cloth), storage-box strap-to-wall gap.
          Runs inside Blender (`blender -b --python`), see
          measure_round3_props.py.

Usage:
  python3 tools/bedroom-export/measure_round3.py chair [--json out.json]
"""
import json
import sys
from pathlib import Path

if sys.path and Path(sys.path[0]).name == 'bedroom-export':
    sys.path.pop(0)  # tools/bedroom-export/inspect.py shadows stdlib inspect
import numpy as np  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
GLB = ROOT / 'assets/source/scenarios/bedroom.glb'

COMPONENT_DTYPES = {
    5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16,
    5125: np.uint32, 5126: np.float32,
}
TYPE_COUNTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load_glb(path):
    import struct
    data = Path(path).read_bytes()
    magic, version, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF' and version == 2, 'not a glTF 2.0 binary'
    off = 12
    jchunk = bchunk = None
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
        rows = [np.frombuffer(binary, dtype=dtype, count=ncomp,
                              offset=start + i * stride) for i in range(count)]
        arr = np.concatenate(rows)
    return arr.reshape(count, ncomp)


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


def node_triangles(gltf, binary, node_index, parent=np.eye(4)):
    node = gltf['nodes'][node_index]
    M = parent @ node_matrix(node)
    tris, mats = [], []
    if 'mesh' in node:
        for prim in gltf['meshes'][node['mesh']]['primitives']:
            pos = accessor_array(gltf, binary, prim['attributes']['POSITION']).astype(np.float64)
            hom = np.hstack([pos, np.ones((len(pos), 1))])
            world = (M @ hom.T).T[:, :3]
            if 'indices' in prim:
                idx = accessor_array(gltf, binary, prim['indices']).reshape(-1).astype(np.int64)
            else:
                idx = np.arange(len(pos), dtype=np.int64)
            t = world[idx.reshape(-1, 3)]
            tris.append(t)
            mname = gltf['materials'][prim['material']].get('name', '?') if 'material' in prim else '?'
            mats.extend([mname] * len(t))
    for child in node.get('children', []):
        ct, cm = node_triangles(gltf, binary, child, M)
        tris.append(ct)
        mats.extend(cm)
    if not tris:
        return np.zeros((0, 3, 3)), []
    return np.concatenate(tris), mats


def connected_components(tris, eps=1e-5):
    """Union-find over shared (quantised) vertex positions."""
    key = np.round(tris.reshape(-1, 3) / eps).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    n_v = len(inv)
    parent = np.arange(n_v)

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    tri_v = inv.reshape(-1, 3)
    for a, b, c in tri_v:
        ra, rb, rc = find(a), find(b), find(c)
        if rb != ra:
            parent[rb] = ra
        rc = find(c)
        ra = find(a)
        if rc != ra:
            parent[rc] = ra
    roots = np.array([find(v) for v in tri_v[:, 0]])
    uniq, comp_id = np.unique(roots, return_inverse=True)
    return comp_id, len(uniq)


def chair(args):
    gltf, binary = load_glb(GLB)
    names = [n.get('name', '') for n in gltf['nodes']]
    idx = names.index('Cadeira_Escritorio')
    tris, mats = node_triangles(gltf, binary, idx)
    comp, n_comp = connected_components(tris)
    print(f'Cadeira_Escritorio: {len(tris)} tris, {n_comp} connected components')
    rows = []
    for c in range(n_comp):
        m = comp == c
        pts = tris[m].reshape(-1, 3)
        mn, mx = pts.min(axis=0), pts.max(axis=0)
        mat = max(set(mats[i] for i in np.nonzero(m)[0]), key=lambda k: sum(
            1 for i in np.nonzero(m)[0] if mats[i] == k))
        rows.append(dict(
            comp=c, tris=int(m.sum()), material=mat,
            min=[round(v, 4) for v in mn], max=[round(v, 4) for v in mx],
            size=[round(v, 4) for v in (mx - mn)],
            centre=[round(v, 4) for v in (mn + mx) / 2],
        ))
    rows.sort(key=lambda r: (-r['centre'][1], r['centre'][0]))
    for r in rows:
        print(f"  c{r['comp']:2d} {r['material']:18s} tris={r['tris']:5d} "
              f"x[{r['min'][0]:7.4f},{r['max'][0]:7.4f}] "
              f"y[{r['min'][1]:7.4f},{r['max'][1]:7.4f}] "
              f"z[{r['min'][2]:7.4f},{r['max'][2]:7.4f}]")
    # armrest pads: thin-ish horizontal slabs above the seat, one per side
    # (glTF world axes: x = left/right, y = up, z = front/back)
    def is_metal(r):
        return 'Metal' in r['material']

    pads = [r for r in rows if is_metal(r) and 0.65 < r['min'][1] < 0.70
            and 0.70 < r['max'][1] < 0.74 and r['size'][0] < 0.08 and r['size'][2] > 0.25]
    pads.sort(key=lambda r: r['centre'][0])
    posts = [r for r in rows if is_metal(r) and r['size'][1] > 0.20
             and r['max'][1] < 0.72 and r['size'][0] < 0.05
             and any(abs(r['centre'][0] - p['centre'][0]) < 0.02 for p in pads)]
    posts.sort(key=lambda r: r['centre'][0])
    print('\nWORLD-SPACE ARMREST PAD / POST MEASUREMENTS (exported bedroom.glb):')
    measured = {}
    for label, group in (('PAD', pads), ('POST', posts)):
        for r in group:
            side = 'left' if r['centre'][0] < -0.75 else 'right'
            print(f"  {label:4s} {side:5s} x-centre {r['centre'][0]:8.4f}  topY {r['max'][1]:.5f}  "
                  f"botY {r['min'][1]:.5f}  x[{r['min'][0]:.4f},{r['max'][0]:.4f}] "
                  f"z[{r['min'][2]:.4f},{r['max'][2]:.4f}] material={r['material']} tris={r['tris']}")
            measured.setdefault(label.lower(), {})[side] = r
    delta = {}
    for label in ('pad', 'post'):
        d = measured.get(label, {})
        if 'left' in d and 'right' in d:
            dt = abs(d['left']['max'][1] - d['right']['max'][1])
            db = abs(d['left']['min'][1] - d['right']['min'][1])
            delta[f'{label}_top_mm'] = round(dt * 1000, 3)
            delta[f'{label}_bottom_mm'] = round(db * 1000, 3)
            print(f"  {label:4s} topY delta L-R = {dt * 1000:.3f} mm, "
                  f"botY delta L-R = {db * 1000:.3f} mm")
    # rear backrest-spine mounting bracket components (metal, centred behind
    # the backrest bottom edge around the spine x=-0.75)
    brackets = [r for r in rows if is_metal(r) and abs(r['centre'][0] + 0.75) < 0.09
                and r['min'][1] < 0.62 and r['max'][1] > 0.55 and r['max'][2] < -1.20]
    brackets.sort(key=lambda r: (r['min'][1], r['size'][0]))
    print(f'\nREAR BACKREST-POST BRACKET components: {len(brackets)}')
    for r in brackets:
        print(f"  c{r['comp']:2d} x[{r['min'][0]:.4f},{r['max'][0]:.4f}] "
              f"y[{r['min'][1]:.4f},{r['max'][1]:.4f}] z[{r['min'][2]:.4f},{r['max'][2]:.4f}] "
              f"tris={r['tris']}")
    seat = [r for r in rows if 'Metal' not in r['material'] and r['centre'][1] < 0.55
            and r['size'][0] > 0.4]
    cushion = [r for r in rows if 'Metal' not in r['material'] and r['centre'][1] > 0.70]
    print('\nSEAT / BACKREST CUSHION components:')
    for r in seat + cushion:
        print(f"  c{r['comp']:2d} {r['material']} tris={r['tris']} x[{r['min'][0]:.4f},{r['max'][0]:.4f}] "
              f"y[{r['min'][1]:.4f},{r['max'][1]:.4f}] z[{r['min'][2]:.4f},{r['max'][2]:.4f}]")
    out = dict(node='Cadeira_Escritorio', tris=int(len(tris)), components=rows,
               armrest_pads=measured.get('pad', {}), armrest_posts=measured.get('post', {}),
               armrest_deltas_mm=delta,
               rear_bracket_components=[dict(comp=r['comp'], tris=r['tris'],
                                            min=r['min'], max=r['max'], material=r['material'])
                                        for r in brackets],
               seat_cushions=[dict(comp=r['comp'], tris=r['tris'], min=r['min'], max=r['max'])
                              for r in seat],
               backrest_cushions=[dict(comp=r['comp'], tris=r['tris'], min=r['min'], max=r['max'])
                                  for r in cushion])
    if args.get('json'):
        Path(args['json']).write_text(json.dumps(out, indent=2))
        print('WROTE', args['json'])
    return out


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 1
    cmd = argv[1]
    args = {}
    if '--json' in argv:
        args['json'] = argv[argv.index('--json') + 1]
    if cmd == 'chair':
        chair(args)
    else:
        print(__doc__)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
