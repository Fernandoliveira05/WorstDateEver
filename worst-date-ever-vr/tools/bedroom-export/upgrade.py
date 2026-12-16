"""Upgrade the prepared bedroom working copy with richer geometry/materials.

Reads : tools/bedroom-export/bedroom_pre_upgrade.blend  (checkpoint of the
        prepared room produced by prepare.py; quarto_v1.blend is never read)
Writes: assets/source/scenarios/bedroom.blend

Run with:
  blender -b --python tools/bedroom-export/upgrade.py

Changes (all node names preserved; see docs/pietra-bedroom/ASSETS.md):
  * Quadro_Gato / Quadro_Lua / Quadro_Paisagem / Quadro_Paisagem_Grande /
    Quadro_Por_do_Sol: bevelled moulding frame + passe-partout mat with bevel +
    framed public-domain artwork plane + subtle glossy glass pane.
  * Espelho: bevelled wood frame + brass inner fillet + reflective pane.
  * Fabrics: Colchao (piped rounded mattress), Edredom (folded/draped duvet with
    skirt), Manta_Rosa (draped fringed throw), Travesseiro_Branco/Verde (puffy
    piped pillows), Cortina_Esq/Dir (pleated drape, <=3k tris each), Tapete
    (woven rug with border + diamond medallion + fringe), Cadeira_Escritorio
    seat/back cushions and the Cama headboard cushion.
  * Ventilador_Pas origin moved onto the fan rotation axis; Ventilador_Cordinha
    origin moved to its top attachment point.
"""
import bpy
import bmesh
import json
import math
import sys
from pathlib import Path
from mathutils import Vector, Euler

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
ROOT = HERE.parents[1]
SRC = HERE / 'bedroom_pre_upgrade.blend'
DST = ROOT / 'assets/source/scenarios/bedroom.blend'
ART_DIR = ROOT / 'assets/source/props/bedroom/artwork'
MANIFEST = json.loads((ART_DIR / 'artwork_manifest.json').read_text())

if not SRC.exists():
    # first run: checkpoint the current prepared working copy
    import shutil
    shutil.copy2(DST, SRC)

bpy.ops.wm.open_mainfile(filepath=str(SRC))
scene = bpy.context.scene
view_layer = bpy.context.view_layer


def deselect_all():
    for o in bpy.context.selected_objects:
        o.select_set(False)


# ---------------------------------------------------------------------------
# Generic helpers
# ---------------------------------------------------------------------------
class Builder:
    """Simple indexed mesh builder with per-face material and optional UVs."""

    def __init__(self):
        self.verts = []
        self.faces = []
        self.mats = []
        self.uvs = []  # per face: list of (u,v) or None

    def v(self, p):
        self.verts.append((float(p[0]), float(p[1]), float(p[2])))
        return len(self.verts) - 1

    def face(self, idxs, mat, uv=None):
        self.faces.append(tuple(idxs))
        self.mats.append(mat)
        self.uvs.append(uv)

    def quad_facing(self, pts, mat, expected):
        """Add quad with normal oriented along `expected` (world dir)."""
        p0, p1, p2, p3 = [Vector(p) for p in pts]
        n = (p1 - p0).cross(p2 - p0)
        order = [p0, p1, p2, p3]
        if n.dot(Vector(expected)) < 0:
            order = [p0, p3, p2, p1]
        ids = [self.v(p) for p in order]
        self.face(ids, mat)

    def tri_facing(self, pts, mat, expected):
        p0, p1, p2 = [Vector(p) for p in pts]
        n = (p1 - p0).cross(p2 - p0)
        order = [p0, p1, p2]
        if n.dot(Vector(expected)) < 0:
            order = [p0, p2, p1]
        ids = [self.v(p) for p in order]
        self.face(ids, mat)


def new_material_flat(name, srgb, rough=0.8, metallic=0.0, alpha=1.0,
                      emission=None, em_strength=0.0, double_sided=False):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

    def lin(c):
        return [((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c]

    m['qt_srgb'] = [float(x) for x in srgb]
    m['qt_linear'] = lin(srgb)
    m['qt_roughness'] = float(rough)
    m['qt_metallic'] = float(metallic)
    m['qt_alpha'] = float(alpha)
    m['qt_emission'] = list(emission or [0.0, 0.0, 0.0])
    m['qt_em_strength'] = float(em_strength)
    bsdf.inputs['Base Color'].default_value = lin(srgb) + [1.0]
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Alpha'].default_value = alpha
    if emission:
        bsdf.inputs['Emission Color'].default_value = lin(emission) + [1.0]
        bsdf.inputs['Emission Strength'].default_value = em_strength
    m.use_backface_culling = not double_sided
    if alpha < 1.0:
        for attr, val in (('surface_render_method', 'BLENDED'), ('blend_method', 'BLEND')):
            if hasattr(m, attr):
                try:
                    setattr(m, attr, val)
                except Exception:
                    pass
    return m


def new_material_art(key, manifest_entry):
    name = f'QT_Arte_{key}'
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    img = bpy.data.images.load(str(ART_DIR / manifest_entry['file']), check_existing=True)
    img.colorspace_settings.name = 'sRGB'
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.extension = 'EXTEND'
    tex.interpolation = 'Linear'
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.86
    bsdf.inputs['Metallic'].default_value = 0.0
    m['qt_keep_uv'] = 1
    m['qt_direct_image'] = 1
    m['qt_srgb'] = [0.5, 0.5, 0.5]
    m['qt_linear'] = [0.21, 0.21, 0.21]
    m['qt_roughness'] = 0.86
    m['qt_metallic'] = 0.0
    m['qt_alpha'] = 1.0
    m['qt_emission'] = [0.0, 0.0, 0.0]
    m['qt_em_strength'] = 0.0
    m.use_backface_culling = True
    return m


def replace_mesh(obj, b, mat_names, pivot=None, recalc=False, smooth=True,
                 merge_dist=1e-5):
    """Replace obj.data with builder geometry. Vertices are world coords;
    the object origin becomes `pivot` (default: AABB centre)."""
    me = bpy.data.meshes.new(obj.name + '_up')
    me.from_pydata(b.verts, [], b.faces)
    me.update()
    # materials
    mats = []
    for mn in mat_names:
        m = bpy.data.materials.get(mn)
        assert m is not None, f'missing material {mn}'
        mats.append(m)
        me.materials.append(m)
    for poly, mi in zip(me.polygons, b.mats):
        poly.material_index = mi
    # per-loop UVs (only needed by keep-uv materials; export.py fills the rest)
    has_uv = any(uv is not None for uv in b.uvs)
    if has_uv or any(m.get('qt_keep_uv') for m in mats):
        uv_layer = me.uv_layers.new(name='UVMap')
        li = 0
        for poly, uvs in zip(me.polygons, b.uvs):
            if uvs is None:
                for _ in range(poly.loop_total):
                    uv_layer.data[li].uv = (0.0, 0.0)
                    li += 1
            else:
                for k in range(poly.loop_total):
                    uv_layer.data[li].uv = uvs[k]
                    li += 1
    # cleanup + normals
    bm = bmesh.new()
    bm.from_mesh(me)
    if merge_dist:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge_dist)
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.update()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    old = obj.data
    obj.data = me
    obj.parent = None
    obj.matrix_world.identity()
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)
    if old and old.users == 0:
        bpy.data.meshes.remove(old)
    # pivot
    if pivot is None:
        xs = [v.co.x for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        zs = [v.co.z for v in me.vertices]
        pivot = ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2)
    for v in me.vertices:
        v.co.x -= pivot[0]
        v.co.y -= pivot[1]
        v.co.z -= pivot[2]
    me.update()
    obj.location = pivot
    return me


def mesh_bbox(obj):
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    return ([min(p[k] for p in pts) for k in range(3)],
            [max(p[k] for p in pts) for k in range(3)])


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


# ---------------------------------------------------------------------------
# Geometry primitives
# ---------------------------------------------------------------------------
def rounded_box_mesh(sx, sy, sz, radius, nx, ny, nz):
    """Rounded box as a subdivided cube projected onto an inner box + radius.
    Returns (verts list of Vector, quads list of 4-index tuples)."""
    a, b, c = sx / 2, sy / 2, sz / 2
    r = min(radius, a - 1e-4, b - 1e-4, c - 1e-4)
    ia, ib, ic = a - r, b - r, c - r
    verts = []
    quads = []
    cache = {}

    def vid(p):
        key = (round(p[0], 6), round(p[1], 6), round(p[2], 6))
        if key not in cache:
            q = Vector((min(max(p[0], -ia), ia), min(max(p[1], -ib), ib), min(max(p[2], -ic), ic)))
            d = Vector(p) - q
            if d.length > 1e-9:
                d.normalize()
            pt = q + d * r
            cache[key] = len(verts)
            verts.append(pt)
        return cache[key]

    def face_grid(axis, sign, nu, nv):
        # param axes (u,v) are the two other axes in cyclic order
        for i in range(nu):
            for j in range(nv):
                u0, u1 = -1 + 2 * i / nu, -1 + 2 * (i + 1) / nu
                v0, v1 = -1 + 2 * j / nv, -1 + 2 * (j + 1) / nv
                corners = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
                pts = []
                for (uu, vv) in corners:
                    p = [0, 0, 0]
                    if axis == 2:
                        p = [uu * a, vv * b, sign * c]
                    elif axis == 0:
                        p = [sign * a, uu * b, vv * c]
                    else:
                        p = [uu * a, sign * b, vv * c]
                    pts.append(vid(p))
                # orient outward
                if axis == 2:
                    order = pts if sign > 0 else pts[::-1]
                elif axis == 0:
                    order = pts if sign > 0 else pts[::-1]
                else:
                    order = pts if sign < 0 else pts[::-1]
                quads.append(tuple(order))

    # +Z / -Z faces: u=x, v=y
    face_grid(2, 1, nx, ny)
    face_grid(2, -1, nx, ny)
    # +X / -X faces: u=y, v=z
    face_grid(0, 1, ny, nz)
    face_grid(0, -1, ny, nz)
    # +Y / -Y faces: u=x, v=z
    face_grid(1, 1, nx, nz)
    face_grid(1, -1, nx, nz)
    return verts, quads


def rounded_box_mesh_fine(sx, sy, sz, radius, flat_divs, edge_divs=3):
    """Rounded box with edge-clustered grid samples so the bevel arcs have
    multiple smooth stations (flat_divs = (nx, ny, nz) across the inner flat
    span; edge_divs samples per rounded edge quarter, per face)."""
    a, b, c = sx / 2, sy / 2, sz / 2
    r = min(radius, a - 1e-4, b - 1e-4, c - 1e-4)
    ia, ib, ic = a - r, b - r, c - r
    verts = []
    quads = []
    cache = {}

    def vid(p):
        key = (round(p[0], 7), round(p[1], 7), round(p[2], 7))
        if key not in cache:
            q = Vector((min(max(p[0], -ia), ia), min(max(p[1], -ib), ib), min(max(p[2], -ic), ic)))
            d = Vector(p) - q
            if d.length > 1e-9:
                d.normalize()
            pt = q + d * r
            cache[key] = len(verts)
            verts.append(pt)
        return cache[key]

    def axis_coords(half, flat_n):
        fa = half - r
        flat = [-fa + 2 * fa * i / flat_n for i in range(flat_n + 1)]
        edge = []
        for k in range(1, edge_divs + 1):
            if k == edge_divs:
                edge.append(half)
            else:
                # samples with s = tan(phi), phi in (0, 45 deg): the face
                # perpendicular to this axis maps them to arc angles phi, the
                # adjacent face maps the same coordinates to 90-phi deg, so
                # the 7 stations 0/15/30/45/60/75/90 deg are covered exactly.
                ph = (math.pi / 4) * k / edge_divs
                edge.append(fa + r * math.tan(ph))
        vals = [-e for e in reversed(edge)] + flat + edge
        return sorted(set(round(v, 9) for v in vals))

    X = axis_coords(a, max(1, flat_divs[0]))
    Y = axis_coords(b, max(1, flat_divs[1]))
    Z = axis_coords(c, max(1, flat_divs[2]))

    def face_grid(axis, sign, U, V):
        for i in range(len(U) - 1):
            for j in range(len(V) - 1):
                u0, u1 = U[i], U[i + 1]
                v0, v1 = V[j], V[j + 1]
                corners = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
                pts = []
                for (uu, vv) in corners:
                    if axis == 2:
                        p = [uu, vv, sign * c]
                    elif axis == 0:
                        p = [sign * a, uu, vv]
                    else:
                        p = [uu, sign * b, vv]
                    pts.append(vid(p))
                if axis == 2:
                    order = pts if sign > 0 else pts[::-1]
                elif axis == 0:
                    order = pts if sign > 0 else pts[::-1]
                else:
                    order = pts if sign < 0 else pts[::-1]
                quads.append(tuple(order))

    face_grid(2, 1, X, Y)
    face_grid(2, -1, X, Y)
    face_grid(0, 1, Y, Z)
    face_grid(0, -1, Y, Z)
    face_grid(1, 1, X, Z)
    face_grid(1, -1, X, Z)
    return verts, quads


def rounded_rect_loop(hw, hh, r, z, seg=5, plane='xy', centre=(0, 0, 0)):
    """Closed rounded-rectangle polyline of Vectors."""
    r = min(r, hw - 1e-5, hh - 1e-5)
    pts = []
    corners = [(hw - r, hh - r, 0), (-(hw - r), hh - r, 90),
               (-(hw - r), -(hh - r), 180), (hw - r, -(hh - r), 270)]
    for (cx, cy, a0) in corners:
        for k in range(seg + 1):
            a = math.radians(a0 + 90 * k / seg)
            x = cx + r * math.cos(a)
            y = cy + r * math.sin(a)
            if plane == 'xy':
                p = (centre[0] + x, centre[1] + y, centre[2] + z)
            elif plane == 'xz':
                p = (centre[0] + x, centre[1] + z, centre[2] + y)
            else:
                p = (centre[0] + x, centre[1] + z, centre[2] + y)
            pts.append(Vector(p))
    return pts


def add_tube_loop(b, pts, radius, sides, mat, ref_axis=(0, 0, 1), caps=False):
    """Sweep a small tube along a closed polyline."""
    n = len(pts)
    ref = Vector(ref_axis)
    rings = []
    for i in range(n):
        p = pts[i]
        t = (pts[(i + 1) % n] - pts[(i - 1) % n])
        if t.length < 1e-9:
            t = Vector((1, 0, 0))
        t.normalize()
        u = t.cross(ref)
        if u.length < 1e-5:
            u = t.cross(Vector((0, 1, 0)))
        u.normalize()
        v = t.cross(u).normalized()
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            ring.append(p + (u * math.cos(a) + v * math.sin(a)) * radius)
        rings.append(ring)
    for i in range(n):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for k in range(sides):
            k2 = (k + 1) % sides
            ids = [b.v(r0[k]), b.v(r0[k2]), b.v(r1[k2]), b.v(r1[k])]
            b.face(ids, mat)


# ---------------------------------------------------------------------------
# 1. Wall art frames
# ---------------------------------------------------------------------------
WALL_FRAMES = {
    # key: centre (x,y,z), outer (w,h), depth D, wall normal/inward dir, frame material
    'Gato':            dict(centre=(1.21, -2.475, 1.50), outer=(0.26, 0.32), D=0.050,
                            axis='south', frame='QT_Moldura_Escura'),
    'Lua':             dict(centre=(0.845, -2.485, 1.55), outer=(0.43, 0.55), D=0.030,
                            axis='south', frame='QT_Moldura_Clara'),
    'Paisagem':        dict(centre=(-2.235, -0.40, 1.55), outer=(0.40, 0.50), D=0.030,
                            axis='west', frame='QT_Moldura_Escura'),
    'Paisagem_Grande': dict(centre=(2.235, -1.35, 1.60), outer=(0.68, 0.50), D=0.030,
                            axis='east', frame='QT_Moldura_Escura'),
    'Por_do_Sol':      dict(centre=(1.60, -2.485, 1.58), outer=(0.36, 0.26), D=0.030,
                            axis='south', frame='QT_Moldura_Escura'),
}

new_material_flat('QT_Passepartout', (0.945, 0.925, 0.875), rough=0.92)
new_material_flat('QT_Quadro_Vidro', (0.42, 0.52, 0.62), rough=0.03, alpha=0.055, double_sided=True)
for key, entry in MANIFEST.items():
    new_material_art(key, entry)


def make_world_xform(axis, centre):
    cx, cy, cz = centre

    def xf(u, v, d):
        if axis == 'south':
            return Vector((cx - u, cy + d, cz + v))
        if axis == 'west':
            return Vector((cx + d, cy + u, cz + v))
        if axis == 'east':
            return Vector((cx - d, cy - u, cz + v))
        raise ValueError(axis)

    def inward(axis):
        return Vector((0, 1, 0)) if axis == 'south' else (Vector((1, 0, 0)) if axis == 'west' else Vector((-1, 0, 0)))

    return xf, inward(axis)


def add_ring(b, xf, outer_w, outer_h, profile, mat, d_sign=1.0):
    """Closed moulding ring from a (inset, depth) profile."""
    hw, hh = outer_w / 2, outer_h / 2
    rings = []
    for inset, depth in profile:
        a = -hw + inset
        bb = hw - inset
        c = -hh + inset
        dd = hh - inset
        # CCW in (u,v): BL, BR, TR, TL
        rings.append([b.v(xf(a, c, depth)), b.v(xf(bb, c, depth)),
                      b.v(xf(bb, dd, depth)), b.v(xf(a, dd, depth))])
    n = len(rings)
    for i in range(n):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for k in range(4):
            k2 = (k + 1) % 4
            b.face([r0[k], r0[k2], r1[k2], r1[k]], mat)


def add_rect_band(b, xf, hw0, hh0, hw1, hh1, d, mat, expected, uv_rect=None):
    """Flat rectangular ring between two half-size rects at depth d."""
    outer = [(-hw0, -hh0), (hw0, -hh0), (hw0, hh0), (-hw0, hh0)]
    inner = [(-hw1, -hh1), (hw1, -hh1), (hw1, hh1), (-hw1, hh1)]
    for k in range(4):
        k2 = (k + 1) % 4
        pts = [xf(*outer[k], d), xf(*outer[k2], d), xf(*inner[k2], d), xf(*inner[k], d)]
        b.quad_facing(pts, mat, expected)


WALL_GAP = 0.0008  # 0.8 mm air gap between wall-mounted pieces and the wall


def build_art_frame(key, spec, entry):
    ow, oh = spec['outer']
    f = entry['frame_w']
    D = spec['D']
    aw, ah = entry['art_size']
    mh, mv = entry['mat_size']
    frame_mat = spec['frame']
    # spec['centre'] is the AABB centre; the frame back (d = WALL_GAP) sits
    # WALL_GAP in front of the wall plane, so the wall-plane centre is shifted
    # half the depth opposite to the inward direction.
    cx, cy, cz = spec['centre']
    if spec['axis'] == 'south':
        wall_centre = (cx, cy - D / 2, cz)
    elif spec['axis'] == 'west':
        wall_centre = (cx - D / 2, cy, cz)
    else:  # east
        wall_centre = (cx + D / 2, cy, cz)
    xf, inward = make_world_xform(spec['axis'], wall_centre)
    # shift the depth coordinate by WALL_GAP
    _xf0 = xf

    def xf(u, v, d):
        return _xf0(u, v, d + WALL_GAP)

    b = Builder()
    # bevelled ogee moulding profile (inset, depth from wall)
    profile = [
        (0.0, 0.0), (0.0, D * 0.34), (f * 0.05, D * 0.48), (f * 0.14, D * 0.62),
        (f * 0.28, D * 0.78), (f * 0.44, D * 0.95), (f * 0.60, D),
        (f * 0.80, D), (f * 0.90, D - 0.0025), (f * 0.96, D - 0.007),
        (f, D - 0.014), (f, 0.0),
    ]
    add_ring(b, xf, ow, oh, profile, 0)

    # passe-partout mat with bevel opening
    d_mf = D - 0.0145
    d_mb = D - 0.0130
    d_art = D - 0.0168
    d_glass = D - 0.0085
    hw_m = ow / 2 - (f - 0.002)
    hh_m = oh / 2 - (f - 0.002)
    fw_hw, fw_hh = aw / 2 - 0.0025, ah / 2 - 0.0025   # front window (smaller)
    bw_hw, bw_hh = aw / 2, ah / 2                      # back opening
    # mat front face
    add_rect_band(b, xf, hw_m, hh_m, fw_hw, fw_hh, d_mf, 1, inward)
    # bevel strips (front window -> back window)
    fo = [(-fw_hw, -fw_hh), (fw_hw, -fw_hh), (fw_hw, fw_hh), (-fw_hw, fw_hh)]
    bo = [(-bw_hw, -bw_hh), (bw_hw, -bw_hh), (bw_hw, bw_hh), (-bw_hw, bw_hh)]
    for k in range(4):
        k2 = (k + 1) % 4
        pts = [xf(*fo[k], d_mf), xf(*fo[k2], d_mf), xf(*bo[k2], d_mb), xf(*bo[k], d_mb)]
        b.quad_facing(pts, 1, inward)
    # mat outer edge + inner return
    add_rect_band(b, xf, hw_m, hh_m, bw_hw, bw_hh, d_mb, 1, -inward)  # back face (hidden)
    outer = [(-hw_m, -hh_m), (hw_m, -hh_m), (hw_m, hh_m), (-hw_m, hh_m)]
    for k in range(4):
        k2 = (k + 1) % 4
        pts = [xf(*outer[k], d_mf), xf(*outer[k2], d_mf), xf(*outer[k2], d_mb), xf(*outer[k], d_mb)]
        b.quad_facing(pts, 1, Vector((-(outer[k][0] + outer[k2][0]), -(outer[k][1] + outer[k2][1]), 0)))
    # inner return from back opening to art depth
    for k in range(4):
        k2 = (k + 1) % 4
        pts = [xf(*bo[k], d_mb), xf(*bo[k2], d_mb), xf(*bo[k2], d_art), xf(*bo[k], d_art)]
        b.quad_facing(pts, 1, Vector((-(bo[k][0] + bo[k2][0]), -(bo[k][1] + bo[k2][1]), 0)))

    # artwork plane (slightly larger than window, tucked behind mat)
    ahw, ahh = aw / 2 + 0.005, ah / 2 + 0.005
    u0, u1 = entry['art_u']
    v0, v1 = entry['art_v']
    art_pts = [(-ahw, -ahh), (ahw, -ahh), (ahw, ahh), (-ahw, ahh)]
    art_uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    # orient facing room
    p = [xf(*art_pts[i], d_art) for i in range(4)]
    n = (p[1] - p[0]).cross(p[2] - p[0])
    if n.dot(inward) < 0:
        p = [p[0], p[3], p[2], p[1]]
        art_uvs = [art_uvs[0], art_uvs[3], art_uvs[2], art_uvs[1]]
    ids = [b.v(q) for q in p]
    b.face(ids, 3, uv=art_uvs)

    # glass pane
    ghw, ghh = ow / 2 - (f - 0.003), oh / 2 - (f - 0.003)
    g = [(-ghw, -ghh), (ghw, -ghh), (ghw, ghh), (-ghw, ghh)]
    b.quad_facing([xf(*g[i], d_glass) for i in range(4)], 2, inward)

    # backing board closing the rear of the frame (facing away from the room)
    bhw, bhh = ow / 2 - (f - 0.002), oh / 2 - (f - 0.002)
    bp = [(-bhw, -bhh), (bhw, -bhh), (bhw, bhh), (-bhw, bhh)]
    b.quad_facing([xf(*bp[i], 0.0025) for i in range(4)], 4, -inward)

    obj = bpy.data.objects['Quadro_' + key]
    mat_names = [frame_mat, 'QT_Passepartout', 'QT_Quadro_Vidro', f'QT_Arte_{key}', 'QT_Papel']
    replace_mesh(obj, b, mat_names, recalc=False, smooth=False, merge_dist=0)
    print('FRAME', key, 'tris', tri_count(obj), 'mats', mat_names)


for key, spec in WALL_FRAMES.items():
    build_art_frame(key, spec, MANIFEST[key])


# ---------------------------------------------------------------------------
# 2. Mirror (Espelho) - bevelled frame + brass fillet + reflective pane
# ---------------------------------------------------------------------------
def build_mirror():
    # outer 0.66 (along y) x 1.72 (along z), depth 0.043, wall at x = 2.25
    cx, cy, cz = 2.25, 0.35, 0.90
    D = 0.043
    f = 0.045
    xf, inward = make_world_xform('east', (cx, cy, cz))

    _xfm = xf

    def xf(u, v, d):
        return _xfm(u, v, d + WALL_GAP)

    b = Builder()
    profile = [
        (0.0, 0.0), (0.0, D * 0.35), (f * 0.06, D * 0.50), (f * 0.16, D * 0.64),
        (f * 0.30, D * 0.80), (f * 0.46, D * 0.96), (f * 0.62, D),
        (f * 0.82, D), (f * 0.91, D - 0.003), (f * 0.96, D - 0.008),
        (f, D - 0.015), (f, 0.0),
    ]
    add_ring(b, xf, 0.66, 1.72, profile, 0)
    # brass inner fillet ring around glass (sits inside the frame opening)
    hole_w, hole_h = 0.66 - 2 * f, 1.72 - 2 * f     # 0.57 x 1.63
    fil_w, fil_h = hole_w + 0.004, hole_h + 0.004   # outer size of bead ring
    bead = 0.009
    bprof = [(0.0, D - 0.022), (0.0, D - 0.016), (bead * 0.4, D - 0.013),
             (bead, D - 0.015), (bead, D - 0.022)]
    # ring builder expects closed profile loop along depth (first/last at back)
    add_ring(b, xf, fil_w, fil_h, bprof, 1)
    # mirror pane at depth 0.017
    hw, hh = hole_w / 2 + 0.010, hole_h / 2 + 0.010
    pts = [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]
    b.quad_facing([xf(*pts[i], 0.017) for i in range(4)], 2, inward)
    # backing board closing the rear of the mirror frame (facing the wall)
    bhw, bhh = hole_w / 2 + 0.002, hole_h / 2 + 0.002
    bp = [(-bhw, -bhh), (bhw, -bhh), (bhw, bhh), (-bhw, bhh)]
    b.quad_facing([xf(*bp[i], 0.0025) for i in range(4)], 3, -inward)
    obj = bpy.data.objects['Espelho']
    replace_mesh(obj, b, ['QT_Moldura_Clara', 'QT_Latao', 'QT_Espelho', 'QT_Papel'],
                 recalc=False, smooth=False, merge_dist=0)
    print('MIRROR tris', tri_count(obj))


build_mirror()


# ---------------------------------------------------------------------------
# 3. Fabrics
# ---------------------------------------------------------------------------
def add_tube_loop_recalc(b, pts, radius, sides, mat, ref_axis=(0, 0, 1)):
    add_tube_loop(b, pts, radius, sides, mat, ref_axis=ref_axis)


# ---------------------------------------------------------------------------
# 3. Fabrics
# ---------------------------------------------------------------------------
import cloth_lib as cl  # noqa: E402


def append_builders(obj, items):
    """Append world-space Builder geometry (one or more materials) to obj."""
    me = obj.data
    mat_names = [m.name for m in me.materials]
    mw = obj.matrix_world.copy()
    inv = mw.inverted()
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    for b, mat_name, smooth in items:
        mat = bpy.data.materials.get(mat_name)
        if mat is None:
            continue
        if mat_name not in mat_names:
            me.materials.append(mat)
            mat_names.append(mat_name)
        mat_idx = mat_names.index(mat_name)
        vmap = {}
        for i, p in enumerate(b.verts):
            vmap[i] = bm.verts.new(inv @ Vector(p))
        for face in b.faces:
            try:
                f = bm.faces.new([vmap[i] for i in face])
            except ValueError:
                continue
            f.material_index = mat_idx
            f.smooth = smooth
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.update()


def add_rounded_box_builder(b, centre, size, radius, divs, mat, deform=None,
                            rot=(0, 0, 0), smooth=True):
    divs = tuple(max(2, int(d)) for d in divs)
    verts, quads = rounded_box_mesh(size[0], size[1], size[2], radius, *divs)
    if deform is not None:
        verts = [Vector(deform(p)) for p in verts]
    R = Euler(rot, 'XYZ').to_matrix()
    C = Vector(centre)
    ids = [b.v(R @ p + C) for p in verts]
    for q in quads:
        pts = [Vector(b.verts[ids[i]]) for i in q]
        n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        fc = sum(pts, Vector()) / 4
        if n.dot(fc - C) < 0:
            q = q[::-1]
        b.face([ids[i] for i in q], mat, uv=None)
    return ids


def add_rounded_box_fine_builder(b, centre, size, radius, flat_divs, edge_divs, mat,
                                 deform=None, smooth=True):
    verts, quads = rounded_box_mesh_fine(size[0], size[1], size[2], radius,
                                         flat_divs, edge_divs)
    if deform is not None:
        verts = [Vector(deform(p)) for p in verts]
    C = Vector(centre)
    ids = [b.v(Vector(p) + C) for p in verts]
    for q in quads:
        pts = [Vector(b.verts[ids[i]]) for i in q]
        n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        fc = sum(pts, Vector()) / 4
        qq = q[::-1] if n.dot(fc - C) < 0 else q
        b.face([ids[i] for i in qq], mat, uv=None)
    return ids


def add_pipe_loop_b(b, pts, radius, sides, mat, ref_axis=(0, 0, 1)):
    """Closed tube loop with shared ring vertices (smooth welded normals)."""
    n = len(pts)
    ref = Vector(ref_axis)
    rings = []
    for i in range(n):
        p = pts[i]
        t = (pts[(i + 1) % n] - pts[(i - 1) % n])
        if t.length < 1e-9:
            t = Vector((1, 0, 0))
        t.normalize()
        u = t.cross(ref)
        if u.length < 1e-5:
            u = t.cross(Vector((1, 0, 0)))
        u.normalize()
        v = t.cross(u).normalized()
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            ring.append(b.v(p + (u * math.cos(a) + v * math.sin(a)) * radius))
        rings.append(ring)
    for i in range(n):
        j = (i + 1) % n
        for k in range(sides):
            k2 = (k + 1) % sides
            pts4 = [Vector(b.verts[rings[i][k]]), Vector(b.verts[rings[i][k2]]),
                    Vector(b.verts[rings[j][k2]]), Vector(b.verts[rings[j][k]])]
            mid = (pts[i] + pts[j]) / 2
            fc = sum(pts4, Vector()) / 4
            nrm = (pts4[1] - pts4[0]).cross(pts4[2] - pts4[0])
            ids = [rings[i][k], rings[i][k2], rings[j][k2], rings[j][k]]
            if nrm.dot(fc - mid) < 0:
                ids = ids[::-1]
            b.face(ids, mat, uv=None)


def add_tube_open_b(b, pts, radius, sides, mat, ref_axis=(0, 1, 0), caps=True):
    P = [Vector(p) for p in pts]
    n = len(P)
    ref = Vector(ref_axis)
    rings = []
    for i in range(n):
        if i == 0:
            t = P[1] - P[0]
        elif i == n - 1:
            t = P[-1] - P[-2]
        else:
            t = P[i + 1] - P[i - 1]
        if t.length < 1e-9:
            t = Vector((1, 0, 0))
        t.normalize()
        u = t.cross(ref)
        if u.length < 1e-5:
            u = t.cross(Vector((1, 0, 0)))
        u.normalize()
        v = t.cross(u).normalized()
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            ring.append(b.v(P[i] + (u * math.cos(a) + v * math.sin(a)) * radius))
        rings.append(ring)
    for i in range(n - 1):
        for k in range(sides):
            k2 = (k + 1) % sides
            pts4 = [Vector(b.verts[rings[i][k]]), Vector(b.verts[rings[i][k2]]),
                    Vector(b.verts[rings[i + 1][k2]]), Vector(b.verts[rings[i + 1][k]])]
            mid = (P[i] + P[i + 1]) / 2
            fc = sum(pts4, Vector()) / 4
            nrm = (pts4[1] - pts4[0]).cross(pts4[2] - pts4[0])
            ids = [rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]]
            if nrm.dot(fc - mid) < 0:
                ids = ids[::-1]
            b.face(ids, mat, uv=None)
    if caps:
        for ring, cen, outdir in ((rings[0], P[0], P[0] - P[1]), (rings[-1], P[-1], P[-1] - P[-2])):
            for k in range(sides):
                k2 = (k + 1) % sides
                b.tri_facing([Vector(b.verts[ring[k]]), Vector(b.verts[ring[k2]]), cen],
                             mat, outdir)


# ---------------------------------------------------------------------------
# Pillows: smooth puffy superellipse shells with pinched corners + centre loft
# ---------------------------------------------------------------------------
def build_pillow(name, cx, cy, cz, sx, sy, sz, mat_name):
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    mat = bpy.data.materials.get(mat_name)
    if mat is not None:
        mat['qt_keep_uv'] = 1
    A, R = 40, 14
    P_EXP = 3.5
    base_h = hz - 0.0025

    def planform(theta, rho):
        ct, sn = math.cos(theta), math.sin(theta)
        bx = hx * math.copysign(abs(ct) ** (2.0 / P_EXP), ct)
        by = hy * math.copysign(abs(sn) ** (2.0 / P_EXP), sn)
        stretch = 1.0 + 0.045 * (rho ** 4) * (abs(math.sin(2 * theta)) ** 2)
        return bx * rho * stretch, by * rho * stretch

    def height(theta, rho, u, v):
        z = base_h * ((1.0 - rho ** 3.6) ** 0.48)
        z += 0.0040 * math.exp(-((u / 0.10) ** 2 + (v / 0.085) ** 2)) * (1.0 - rho * rho)
        corner = abs(math.sin(2 * theta)) ** 4
        z *= (1.0 - 0.14 * corner * (rho * rho))
        return min(z, hz)

    b = Builder()
    C = Vector((cx, cy, cz))
    UVT = 0.5

    def uv_of(p):
        return ((p.x - cx) / UVT + 0.5, (p.y - cy) / UVT + 0.5)

    def fquad(ids, expected, mat_i=0):
        pts = [Vector(b.verts[i]) for i in ids]
        nrm = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        if nrm.dot(expected) < 0:
            ids = ids[::-1]
            pts = pts[::-1]
        b.face(list(ids), mat_i, uv=[uv_of(p) for p in pts])

    def ftri(ids, expected, mat_i=0):
        pts = [Vector(b.verts[i]) for i in ids]
        nrm = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        if nrm.dot(expected) < 0:
            ids = ids[::-1]
            pts = pts[::-1]
        b.face(list(ids), mat_i, uv=[uv_of(p) for p in pts])

    for top in (True, False):
        # rings 1..R
        rings = []
        for ri in range(1, R + 1):
            rho = ri / R
            ring = []
            for k in range(A):
                th = 2 * math.pi * k / A
                u, v = planform(th, rho)
                z = height(th, rho, u, v)
                ring.append(b.v((cx + u, cy + v, cz + (z if top else -z))))
            rings.append(ring)
        zc = height(0.0, 0.0, 0.0, 0.0)
        pole = b.v((cx, cy, cz + (zc if top else -zc)))
        exp_up = Vector((0, 0, 1)) if top else Vector((0, 0, -1))
        for k in range(A):
            k2 = (k + 1) % A
            ctr = Vector(b.verts[rings[0][k]])
            ftri([pole, rings[0][k], rings[0][k2]], exp_up)
        for ri in range(R - 1):
            r0, r1 = rings[ri], rings[ri + 1]
            for k in range(A):
                k2 = (k + 1) % A
                pts = [Vector(b.verts[r0[k]]), Vector(b.verts[r0[k2]]),
                       Vector(b.verts[r1[k2]]), Vector(b.verts[r1[k]])]
                ctr = sum(pts, Vector()) / 4
                fquad([r0[k], r0[k2], r1[k2], r1[k]], ctr - C)
    # perimeter piping seam
    loop_pts = []
    rho_p = 0.998
    for k in range(A):
        th = 2 * math.pi * k / A
        u, v = planform(th, rho_p)
        yv = height(th, rho_p, u, v)
        # centre the piping tube on the mid-plane seam at the boundary
        loop_pts.append(Vector((cx + u, cy + v, cz)))
    # tube with UVs: custom loop builder (planar UV)
    n = len(loop_pts)
    sides = 5
    rad = 0.0040
    rings = []
    for i in range(n):
        p = loop_pts[i]
        t = loop_pts[(i + 1) % n] - loop_pts[(i - 1) % n]
        t.normalize()
        uax = t.cross(Vector((0, 0, 1)))
        if uax.length < 1e-5:
            uax = Vector((1, 0, 0))
        uax.normalize()
        vax = t.cross(uax).normalized()
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            ring.append(b.v(p + (uax * math.cos(a) + vax * math.sin(a)) * rad))
        rings.append(ring)
    for i in range(n):
        j = (i + 1) % n
        for k in range(sides):
            k2 = (k + 1) % sides
            ids = [rings[i][k], rings[i][k2], rings[j][k2], rings[j][k]]
            pts = [Vector(b.verts[x]) for x in ids]
            mid = (loop_pts[i] + loop_pts[j]) / 2
            fc = sum(pts, Vector()) / 4
            nrm = (pts[1] - pts[0]).cross(pts[2] - pts[0])
            if nrm.dot(fc - mid) < 0:
                ids = ids[::-1]
                pts = pts[::-1]
            b.face(ids, 0, uv=[uv_of(p) for p in pts])
    obj = bpy.data.objects[name]
    replace_mesh(obj, b, [mat_name], recalc=False, smooth=True, merge_dist=1e-5)
    print('PILLOW', name, 'tris', tri_count(obj))


build_pillow('Travesseiro_Branco', 0.91, -2.19, 0.615, 0.44, 0.32, 0.13, 'QT_Travesseiro_Branco')
build_pillow('Travesseiro_Verde', 1.39, -2.19, 0.615, 0.44, 0.32, 0.13, 'QT_Travesseiro_Verde')


def build_mattress():
    cx, cy = 1.15, -1.4175
    sx, sy, sz = 1.00, 1.905, 0.20
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    zc = 0.45
    # base slightly below top, puff lifts the top to exactly 0.55
    base_top = hz - 0.004
    base_bot = -hz
    base_h = (base_top - base_bot) / 2
    zc_base = (base_top + base_bot) / 2
    verts, quads = rounded_box_mesh(sx, sy, base_h * 2, 0.036, 10, 16, 4)
    b = Builder()
    vids = []
    for p in verts:
        xn, yn = p.x / hx, p.y / hy
        z = p.z + zc_base
        if p.z > 0.02:
            puff = 0.004 * max(0.0, 1 - xn * xn) * max(0.0, 1 - yn * yn)
            # very subtle quilting channels (recessed lines)
            quilt = -0.0012 * (0.5 - 0.5 * math.cos(2 * math.pi * (p.y / 0.19))) * max(0.0, 1 - xn * xn)
            z += puff + quilt
        vids.append(b.v((cx + p.x, cy + p.y, zc + z)))
    for q in quads:
        b.face([vids[i] for i in q], 0)
    # top and bottom piping loops
    for zz in (zc + hz - 0.021, zc - hz + 0.022):
        loop = rounded_rect_loop(hx - 0.016, hy - 0.016, 0.040, 0.0, seg=5, plane='xy', centre=(cx, cy, zz))
        add_tube_loop(b, loop, 0.0055, 5, 0)
    obj = bpy.data.objects['Colchao']
    replace_mesh(obj, b, ['QT_Colchao'], recalc=True, smooth=True, merge_dist=1e-5)
    print('MATTRESS tris', tri_count(obj), 'bbox', mesh_bbox(obj))


build_mattress()


def _interp(t, T, V):
    if t <= T[0]:
        return V[0]
    if t >= T[-1]:
        return V[-1]
    for i in range(len(T) - 1):
        if T[i] <= t <= T[i + 1]:
            k = (t - T[i]) / (T[i + 1] - T[i])
            return V[i] + (V[i + 1] - V[i]) * k
    return V[-1]




# ---------------------------------------------------------------------------
# Duvet (Edredom): cloth-simulated loft with folded-back top cuff
# ---------------------------------------------------------------------------
def append_duvet_cuff(obj):
    b = Builder()
    # soft turned-back top cuff cross-section (y, z) near the pillows
    prof = [
        (-1.898, 0.592), (-1.902, 0.600), (-1.896, 0.609), (-1.878, 0.614),
        (-1.828, 0.615), (-1.775, 0.614), (-1.742, 0.610), (-1.723, 0.601),
        (-1.729, 0.592), (-1.760, 0.589), (-1.835, 0.590), (-1.888, 0.590),
    ]
    # x stations with rounded tucked ends
    XS = [0.690, 0.699, 0.720, 0.780, 0.850, 0.920, 0.990, 1.060, 1.130,
          1.200, 1.270, 1.340, 1.410, 1.480, 1.550, 1.590, 1.610]
    SC = [0.55, 0.80, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
          1.0, 1.0, 1.0, 0.80, 0.55]
    yc, zc = -1.812, 0.603
    rings = []
    for idx, (x, sc) in enumerate(zip(XS, SC)):
        dy = (0.0075 * math.sin(2 * math.pi * (x - 0.69) / 0.24 + 0.4)
              + 0.0025 * math.sin(2 * math.pi * x / 0.115 + 1.1)) * sc
        dz = (0.0042 * math.sin(2 * math.pi * (x - 0.69) / 0.20 + 1.3)
              + 0.0018 * math.cos(2 * math.pi * x / 0.14)) * sc
        ring = []
        for (y, z) in prof:
            yy = yc + (y - yc) * sc + dy
            zz = zc + (z - zc) * sc + dz
            ring.append(b.v((x, yy, zz)))
        rings.append(ring)
    n = len(prof)
    for i in range(len(rings) - 1):
        for k in range(n):
            k2 = (k + 1) % n
            ids = [rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]]
            pts = [Vector(b.verts[q]) for q in ids]
            nrm = (pts[1] - pts[0]).cross(pts[2] - pts[0])
            my = sum(p.y for p in pts) / 4
            mz = sum(p.z for p in pts) / 4
            exp = Vector((0, my - yc, mz - zc))
            if nrm.dot(exp) < 0:
                ids = ids[::-1]
            b.face(ids, 0, uv=None)
    for ring, x_out in ((rings[0], -1.0), (rings[-1], 1.0)):
        c = sum((Vector(b.verts[q]) for q in ring), Vector((0, 0, 0))) / n
        cid = b.v(c)
        for k in range(n):
            k2 = (k + 1) % n
            ids = [ring[k], ring[k2], cid]
            pts = [Vector(b.verts[q]) for q in ids]
            nrm = (pts[1] - pts[0]).cross(pts[2] - pts[0])
            if nrm.dot(Vector((x_out, 0, 0))) < 0:
                ids = ids[::-1]
            b.face(ids, 0, uv=None)
    append_builders(obj, [(b, 'QT_Edredom_Verde', True)])


def build_duvet():
    scene = bpy.context.scene
    GAP = 0.021
    proxies = []
    proxies.append(cl.add_box_proxy(scene, '_coll_mattress', (1.15, -1.4175, 0.45),
                                    (1.00, 1.905, 0.20), GAP, radius=0.036, friction=7.0))
    proxies.append(cl.add_box_proxy(scene, '_coll_railL', (0.625, -1.441, 0.30),
                                    (0.05, 2.0, 0.20), GAP, radius=0.004, friction=6.0))
    proxies.append(cl.add_box_proxy(scene, '_coll_railR', (1.675, -1.441, 0.30),
                                    (0.05, 2.0, 0.20), GAP, radius=0.004, friction=6.0))
    proxies.append(cl.add_box_proxy(scene, '_coll_foot', (1.15, -0.440, 0.30),
                                    (1.10, 0.05, 0.25), GAP, radius=0.004, friction=2.0))
    # low, wide, hidden fold formers -> organic soft diagonal folds
    proxies.append(cl.add_box_proxy(scene, '_coll_bump1', (1.03, -1.48, 0.5535),
                                    (0.72, 0.15, 0.030), GAP, rot_z=math.radians(34),
                                    radius=0.07, friction=7.0))
    proxies.append(cl.add_box_proxy(scene, '_coll_bump2', (1.27, -1.10, 0.5535),
                                    (0.78, 0.13, 0.033), GAP, rot_z=math.radians(-28),
                                    radius=0.06, friction=7.0))
    proxies.append(cl.add_box_proxy(scene, '_coll_bump3', (1.02, -0.80, 0.5525),
                                    (0.55, 0.11, 0.025), GAP, rot_z=math.radians(14),
                                    radius=0.05, friction=7.0))
    xs = [i / 44 for i in range(45)]
    ys = [i / 48 for i in range(49)]
    # top edge at y=-1.895 near pillows, foot drape to -0.375
    xy = cl.rounded_rect_param(1.15, -1.115, 1.25, 1.56, 0.24)

    def zf(x, y, c, r):
        return 0.612 + 0.003 * math.sin(2 * math.pi * (x - 0.5) / 0.5 + 0.3) * math.sin(2 * math.pi * (y + 1.9) / 0.7 + 0.7)

    baked, nx, ny = cl.simulate_sheet(scene, '_sim_duvet', xs, ys, zf, frames=42,
                                      quality=8, xy_fn=xy)
    obj = bpy.data.objects['Edredom']
    mid_loops, mid_me = cl.finalize_cloth(
        obj, baked, decimate_ratio=0.345, thickness=0.042,
        mat_name='QT_Edredom_Verde', bevel_width=0.009, bevel_angle=70, smooth_iters=2)
    bpy.data.meshes.remove(mid_me)
    append_duvet_cuff(obj)
    for o in proxies:
        bpy.data.objects.remove(o, do_unlink=True)
    print('DUVET tris', tri_count(obj), 'bbox', mesh_bbox(obj))


build_duvet()


# ---------------------------------------------------------------------------
# Blanket (Manta_Rosa): cloth-simulated throw draped over the duvet + yarn fringe
# ---------------------------------------------------------------------------
def build_blanket():
    scene = bpy.context.scene
    duvet = bpy.data.objects['Edredom']
    cm = duvet.modifiers.new('Collision', 'COLLISION')
    st = cm.settings
    st.use = True
    st.thickness_outer = 0.007
    st.thickness_inner = 0.007
    try:
        st.cloth_friction = 8.0
    except Exception:
        pass
    GAP = 0.007
    proxies = []
    proxies.append(cl.add_box_proxy(scene, '_coll_mb1', (1.02, -0.93, 0.618),
                                    (0.48, 0.085, 0.025), GAP, rot_z=math.radians(22),
                                    radius=0.04, friction=8.0))
    proxies.append(cl.add_box_proxy(scene, '_coll_mb2', (1.30, -0.66, 0.618),
                                    (0.50, 0.08, 0.022), GAP, rot_z=math.radians(-25),
                                    radius=0.04, friction=8.0))
    xs = [i / 42 for i in range(43)]
    ys = [i / 18 for i in range(19)]
    xy = cl.rounded_rect_param(1.15, -0.75, 1.30, 0.50, 0.08)

    def zf(x, y, c, r):
        return 0.665 + 0.006 * math.sin(2 * math.pi * (x - 0.5) / 0.35 + 0.4) * math.sin(2 * math.pi * (y + 1.0) / 0.35 + 0.5)

    baked, nx, ny = cl.simulate_sheet(scene, '_sim_manta', xs, ys, zf, frames=34,
                                      quality=8, xy_fn=xy)
    obj = bpy.data.objects['Manta_Rosa']
    mid_loops, mid_me = cl.finalize_cloth(
        obj, baked, decimate_ratio=0.60, thickness=0.013,
        mat_name='QT_Manta_Rosa', bevel_width=0.007, bevel_angle=70, smooth_iters=1)
    bpy.data.meshes.remove(mid_me)
    # soft rounded yarn fringe along both side hems
    pts_mid = [v.co for v in obj.data.vertices]
    cx_m = (min(p.x for p in pts_mid) + max(p.x for p in pts_mid)) / 2
    half_m = (max(p.x for p in pts_mid) - min(p.x for p in pts_mid)) / 2
    arcs = cl.side_hem_arcs(mid_loops, cx_m, half_m, frac=0.35)
    cl.append_yarn_cords(obj, arcs, count=14, radius=0.0032, length=0.031)
    bpy.data.objects.remove(cm) if False else duvet.modifiers.remove(cm)
    for o in proxies:
        bpy.data.objects.remove(o, do_unlink=True)
    print('BLANKET tris', tri_count(obj), 'bbox', mesh_bbox(obj))


build_blanket()


# ---------------------------------------------------------------------------
# Curtains (Cortina_Esq / Cortina_Dir): thick gathered drape with clips
# ---------------------------------------------------------------------------
RING_X = [-1.90, -1.825, -1.75, -1.675, -1.60, -1.525,
          -0.475, -0.40, -0.325, -0.25, -0.175, -0.10]


def build_curtain(name, x0, x1, seed, flip=False):
    C, R = 44, 18
    z_top, z_hem = 2.303, 1.005
    thick = 0.0052
    rings_x = [rx for rx in RING_X if x0 - 0.002 <= rx <= x1 + 0.002]
    ring_u = [(rx - x0) / (x1 - x0) for rx in rings_x]
    spacing = 0.075 / (x1 - x0)

    P = [[None] * C for _ in range(R)]
    for r in range(R):
        v = r / (R - 1)
        for c in range(C):
            u = c / (C - 1)
            if ring_u:
                dmin = min(abs(u - ur) for ur in ring_u)
                gate = min(1.0, dmin / max(1e-5, 0.5 * spacing))
            else:
                gate = 1.0
            gate_s = gate * gate * (3 - 2 * gate)
            uu = (1.0 - u) if flip else u
            primary = math.cos(2 * math.pi * (5.55 * uu + 0.11 * math.sin(2 * math.pi * 1.25 * uu + seed) + 0.05 * v) + seed * 1.7)
            secondary = math.cos(2 * math.pi * (2.90 * uu + 0.22 * v) + seed * 2.3 + 1.1 * v)
            tertiary = math.cos(2 * math.pi * (8.70 * uu - 0.30 * v) + seed * 0.9 + 0.7 * math.sin(2 * math.pi * v))
            amp = 0.0125 + 0.0195 * (v ** 0.85) + 0.0025 * math.sin(2 * math.pi * 1.3 * uu + seed) * v
            if v < 0.35:
                gfac = gate_s * (1 - v / 0.35) + (v / 0.35)
            else:
                gfac = 1.0
            y = 2.374 + amp * (0.62 * primary + 0.28 * secondary + 0.10 * tertiary) * gfac
            if v < 0.13:
                w = ((1 - v / 0.13) ** 2) * (1 - gate_s)
                y = y * (1 - w) + 2.362 * w
            z = z_top - (z_top - z_hem) * v
            # soft hem wave (upward only)
            z += 0.0075 * (v ** 4) * (0.5 + 0.5 * math.sin(2 * math.pi * 2.4 * uu + seed * 1.3))
            # top gather: compress width slightly towards the heading
            xcenter = (x0 + x1) / 2
            x = xcenter + (u - 0.5) * (x1 - x0) * (0.955 + 0.045 * v)
            P[r][c] = Vector((x, y, z))
    # smooth normals
    def normal_at(r, c):
        du = P[r][min(c + 1, C - 1)] - P[r][max(c - 1, 0)]
        dv = P[min(r + 1, R - 1)][c] - P[max(r - 1, 0)][c]
        n = du.cross(dv)
        if n.length < 1e-9:
            n = Vector((0, 1, 0))
        return n.normalized()  # +Y toward wall
    b = Builder()
    out_ids = [[None] * C for _ in range(R)]
    in_ids = [[None] * C for _ in range(R)]
    for r in range(R):
        for c in range(C):
            n = normal_at(r, c)
            # slightly thicker folded heading at the top 2 rows, soft hem at bottom
            t = thick
            if r <= 1:
                t = thick * 1.35
            p = P[r][c]
            out_ids[r][c] = b.v(p - n * (t / 2))
            in_ids[r][c] = b.v(p + n * (t / 2))
    for r in range(R - 1):
        for c in range(C - 1):
            n = (normal_at(r, c) + normal_at(r + 1, c) + normal_at(r, c + 1) + normal_at(r + 1, c + 1))
            if n.length < 1e-9:
                n = Vector((0, 1, 0))
            n.normalize()
            b.quad_facing([b.verts[out_ids[r][c]], b.verts[out_ids[r][c + 1]],
                           b.verts[out_ids[r + 1][c + 1]], b.verts[out_ids[r + 1][c]]],
                          0, -n)
            b.quad_facing([b.verts[in_ids[r][c]], b.verts[in_ids[r][c + 1]],
                           b.verts[in_ids[r + 1][c + 1]], b.verts[in_ids[r + 1][c]]],
                          0, n)
    # top rim
    for c in range(C - 1):
        b.quad_facing([b.verts[out_ids[0][c]], b.verts[out_ids[0][c + 1]],
                       b.verts[in_ids[0][c + 1]], b.verts[in_ids[0][c]]],
                      0, (0, 0, 1))
    # bottom rim
    for c in range(C - 1):
        b.quad_facing([b.verts[out_ids[R - 1][c]], b.verts[in_ids[R - 1][c]],
                       b.verts[in_ids[R - 1][c + 1]], b.verts[out_ids[R - 1][c + 1]]],
                      0, (0, 0, -1))
    # side rims
    for r in range(R - 1):
        b.quad_facing([b.verts[out_ids[r][0]], b.verts[in_ids[r][0]],
                       b.verts[in_ids[r + 1][0]], b.verts[out_ids[r + 1][0]]],
                      0, (-1, 0, 0))
        b.quad_facing([b.verts[out_ids[r][C - 1]], b.verts[out_ids[r + 1][C - 1]],
                       b.verts[in_ids[r + 1][C - 1]], b.verts[in_ids[r][C - 1]]],
                      0, (1, 0, 0))
    # brass clips/rings linking the gathered heading to the existing rod rings
    for rx in rings_x:
        # small loop around existing ring bottom in the XZ plane
        loop = []
        for k in range(12):
            a = 2 * math.pi * k / 12
            loop.append(Vector((rx + 0.0072 * math.cos(a), 2.380, 2.305 + 0.0072 * math.sin(a))))
        add_pipe_loop_b(b, loop, 0.0020, 5, 1, ref_axis=(0, 1, 0))
        # connector stem down/forward to the curtain pinch
        # find nearest top-row column
        ur = (rx - x0) / (x1 - x0)
        cpin = min(C - 1, max(0, int(round(ur * (C - 1)))))
        ptop = P[0][cpin]
        stem = [
            Vector((rx, 2.380, 2.299)),
            Vector((rx, 2.376, 2.292)),
            Vector((rx, ptop.y + 0.001, 2.296)),
            Vector((rx, ptop.y - 0.001, 2.300)),
        ]
        add_tube_open_b(b, stem, 0.0020, 5, 1, ref_axis=(1, 0, 0), caps=True)
    obj = bpy.data.objects[name]
    replace_mesh(obj, b, ['QT_Cortina', 'QT_Latao'], recalc=False, smooth=True, merge_dist=1e-5)
    print('CURTAIN', name, 'tris', tri_count(obj), 'bbox', mesh_bbox(obj))


build_curtain('Cortina_Esq', -1.950, -1.515, seed=0.35, flip=False)
build_curtain('Cortina_Dir', -0.485, -0.050, seed=2.15, flip=True)


def build_rug():
    cx, cy = 0.30, 0.45
    sx, sy, sz = 0.95, 1.50, 0.018
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    nx, ny = 22, 32
    verts, quads = rounded_box_mesh(sx, sy, sz, 0.008, nx, ny, 1)
    b = Builder()
    vids = []
    for p in verts:
        z = p.z + hz
        xn, yn = p.x / hx, p.y / hy
        if p.z > 0:
            z = 2 * hz - 0.0012 * (0.5 + 0.5 * math.sin(2 * math.pi * xn * 7 + 0.4) * math.cos(2 * math.pi * yn * 3 + 0.2) * 0.5 + 0.25)
        vids.append(b.v((cx + p.x, cy + p.y, z)))
    # material per face cell: border cream, field green, central diamond cream
    for q in quads:
        pts = [verts[i] for i in q]
        cz = sum(p.z for p in pts) / 4
        mx = sum(p.x for p in pts) / 4
        my = sum(p.y for p in pts) / 4
        if cz > 0.005:
            on_border = abs(mx) > (hx - 0.095) or abs(my) > (hy - 0.095)
            in_diamond = (abs(mx) / 0.20 + abs(my) / 0.42) <= 1.0
            mat = 0 if (on_border or in_diamond) else 1
        else:
            mat = 0
        b.face([vids[i] for i in q], mat)
    # fringe tassels on both short ends (outside y = +/-0.75, total fringe 65 mm)
    for end in (-1, 1):
        for j in range(26):
            x = -hx + 0.02 + j * (sx - 0.04) / 25
            y0 = cy + end * (hy - 0.002)
            y1 = cy + end * (hy + 0.062 + 0.003 * math.sin(j * 1.7))
            x1 = cx + x + 0.004 * math.sin(j * 2.3 + end)
            w0, w1 = 0.006, 0.0045
            a = (cx + x - w0, y0, 0.005)
            bb = (cx + x + w0, y0, 0.005)
            c2 = (x1 + w1, y1, 0.003)
            d2 = (x1 - w1, y1, 0.003)
            b.quad_facing([a, bb, c2, d2], 0, (0, 0, 1))
            b.quad_facing([a, bb, c2, d2], 0, (0, 0, -1))
    obj = bpy.data.objects['Tapete']
    replace_mesh(obj, b, ['QT_Tapete_Creme', 'QT_Tapete_Verde'], recalc=False, smooth=False, merge_dist=1e-5)
    print('RUG tris', tri_count(obj), 'bbox', mesh_bbox(obj))


build_rug()


def replace_islands_with_geometry(obj, island_pred, builder, mat_name, keep_smooth=False):
    """Delete matching connected-vertex islands from obj and append new builder
    geometry (world coords) using mat_name. Keeps object origin/other islands."""
    me = obj.data
    # find connected components
    parent = list(range(len(me.vertices)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for e in me.edges:
        a, b_ = find(e.vertices[0]), find(e.vertices[1])
        if a != b_:
            parent[b_] = a
    comps = {}
    for i in range(len(me.vertices)):
        comps.setdefault(find(i), []).append(i)
    remove_v = set()
    mat_names = [m.name for m in me.materials]
    for idxs, pts in [(idxs, [me.vertices[i].co for i in idxs]) for idxs in comps.values()]:
        mn = [min(p[k] for p in pts) for k in range(3)]
        mx = [max(p[k] for p in pts) for k in range(3)]
        iset = set(idxs)
        mats = set()
        for p in me.polygons:
            if p.vertices[0] in iset and p.material_index < len(mat_names):
                mats.add(mat_names[p.material_index])
        if island_pred(mn, mx, mats):
            remove_v |= iset
    mw = obj.matrix_world.copy()
    inv = mw.inverted()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    dele = [f for f in bm.faces if all(v.index in remove_v for v in f.verts)]
    bmesh.ops.delete(bm, geom=dele, context='FACES')
    bm.to_mesh(me)
    bm.free()
    me.update()

    # append builder geometry, converting world -> obj local
    mat_idx = mat_names.index(mat_name)
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    new_verts = {}
    for i, p in enumerate(builder.verts):
        co = inv @ Vector(p)
        new_verts[i] = bm.verts.new(co)
    bm.verts.ensure_lookup_table()
    for face, mi in zip(builder.faces, builder.mats):
        try:
            f = bm.faces.new([new_verts[i] for i in face])
        except ValueError:
            continue
        f.material_index = mat_idx
        f.smooth = True
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f.material_index == mat_idx])
    bm.to_mesh(me)
    bm.free()
    me.update()




def build_chair_fabric():
    obj = bpy.data.objects['Cadeira_Escritorio']
    me = obj.data
    mw = obj.matrix_world.copy()
    inv = mw.inverted()
    # connected components of old mesh
    n_v = len(me.vertices)
    parent = list(range(n_v))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for e in me.edges:
        a, b_ = find(e.vertices[0]), find(e.vertices[1])
        if a != b_:
            parent[b_] = a
    comps = {}
    for i in range(n_v):
        comps.setdefault(find(i), []).append(i)
    mats_name = [m.name for m in me.materials]
    remove_v = set()
    for idxs in comps.values():
        pts = [mw @ me.vertices[i].co for i in idxs]
        mn = [min(p[k] for p in pts) for k in range(3)]
        mx = [max(p[k] for p in pts) for k in range(3)]
        cx_i = 0.5 * (mn[0] + mx[0])
        iset = set(idxs)
        mats_set = {mats_name[p.material_index] for p in me.polygons if p.vertices[0] in iset}
        if 'QT_Cadeira_Tecido' in mats_set:
            remove_v |= iset
        elif 'QT_Metal_Lilas' in mats_set and mx[2] > 0.60 and (cx_i < -0.99 or cx_i > -0.51):
            remove_v |= iset
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    dele = [f for f in bm.faces if all(v.index in remove_v for v in f.verts)]
    bmesh.ops.delete(bm, geom=dele, context='FACES')
    bm.to_mesh(me)
    bm.free()
    me.update()

    # --- seat cushion ---
    cx, cy, cz = -0.75, 1.55, 0.480
    sx, sy, sz = 0.50, 0.48, 0.080
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    b_seat = Builder()

    def seat_def(p):
        xn, yn = p.x / hx, p.y / hy
        z = p.z * (1.0 + 0.12 * (1.0 - xn * xn) * (1.0 - yn * yn))
        return Vector((p.x, p.y, z))
    # edge-clustered grid: 7 arc stations per rounded edge, smooth corners
    add_rounded_box_fine_builder(b_seat, (cx, cy, cz), (sx, sy, sz), 0.034,
                                 (10, 10, 2), 3, 'Cloth', deform=seat_def)
    # piping follows the exact equator rounded-rectangle, uniformly inset
    # 2.5 mm so the 4.5 mm tube protrudes a constant 2.0 mm all round (incl. corners)
    pipe_r = 0.0045
    pipe_off = pipe_r - 0.0020
    loop = rounded_rect_loop(hx - pipe_off, hy - pipe_off, 0.034 - pipe_off, 0.0,
                             seg=6, plane='xy', centre=(cx, cy, cz))
    add_pipe_loop_b(b_seat, loop, pipe_r, 6, 'Cloth', ref_axis=(0, 0, 1))

    # --- backrest cushion ---
    bx, by, bz = -0.75, 1.3015, 0.82025
    bsx, bsy, bsz = 0.46, 0.110, 0.4965
    bhx, bhz = bsx / 2, bsz / 2
    b_back = Builder()

    def back_def(p):
        xn, zn = p.x / bhx, p.z / bhz
        puff = 1.0 + 0.18 * (1.0 - xn * xn) * (1.0 - zn * zn)
        y = p.y * puff
        if p.y > 0:
            y += 0.0016 * (1.0 - xn * xn) * (1.0 - zn * zn)
            y -= 0.0018 * (0.5 + 0.5 * math.cos(2 * math.pi * p.x / 0.115)) * (1.0 - zn * zn)
        return Vector((p.x, y, p.z))
    add_rounded_box_fine_builder(b_back, (bx, by, bz), (bsx, bsy, bsz), 0.040,
                                 (20, 2, 12), 3, 'Cloth', deform=back_def)
    loop_b = rounded_rect_loop(bhx - pipe_off, bhz - pipe_off, 0.040 - pipe_off, 0.0,
                               seg=6, plane='xz', centre=(bx, by, bz))
    add_pipe_loop_b(b_back, loop_b, pipe_r, 6, 'Cloth', ref_axis=(0, 1, 0))

    # --- leveled armrests with under-seat brackets ---
    b_arm = Builder()
    pad_z = 0.700
    for side_x in (-1.030, -0.470):
        # vertical post (extends into the bracket below and pad above)
        add_rounded_box_builder(b_arm, (side_x, 1.510, 0.570), (0.030, 0.030, 0.262),
                                0.006, (2, 2, 4), 'Metal', smooth=True)
        # padded armrest pad (identical height both sides)
        add_rounded_box_builder(b_arm, (side_x, 1.570, pad_z), (0.060, 0.320, 0.035),
                                0.012, (3, 8, 2), 'Metal', smooth=True)
        # under-seat mounting bracket (continuous L with the post)
        if side_x < -0.75:
            x0b, x1b = -1.047, -0.890
        else:
            x0b, x1b = -0.610, -0.453
        add_rounded_box_builder(b_arm, ((x0b + x1b) / 2, 1.510, 0.444),
                                (x1b - x0b, 0.042, 0.018), 0.006, (5, 2, 1),
                                'Metal', smooth=True)
    # rear backrest-spine mounting bracket: wide rounded plate hugging the
    # backrest bottom edge + clamp block around the spine post + 2 bolt heads
    add_rounded_box_fine_builder(b_arm, (-0.75, 1.248, 0.588), (0.170, 0.050, 0.036),
                                 0.006, (6, 2, 2), 2, 'Metal')
    add_rounded_box_fine_builder(b_arm, (-0.75, 1.268, 0.588), (0.100, 0.040, 0.050),
                                 0.005, (4, 2, 2), 2, 'Metal')
    for bx_bolt in (-0.808, -0.692):
        add_rounded_box_fine_builder(b_arm, (bx_bolt, 1.2225, 0.588),
                                     (0.014, 0.006, 0.014), 0.003, (2, 1, 2), 2, 'Metal')
    # append both fabric cushions (material "Cloth" -> QT_Cadeira_Tecido) and metal
    items = [(b_seat, 'QT_Cadeira_Tecido', True),
             (b_back, 'QT_Cadeira_Tecido', True),
             (b_arm, 'QT_Metal_Lilas', True)]
    me = obj.data
    mat_names = [m.name for m in me.materials]
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    for b, mat_name, smooth in items:
        mat = bpy.data.materials.get(mat_name)
        if mat_name not in mat_names:
            me.materials.append(mat)
            mat_names.append(mat_name)
        mat_idx = mat_names.index(mat_name)
        vmap = {i: bm.verts.new(inv @ Vector(p)) for i, p in enumerate(b.verts)}
        for face in b.faces:
            try:
                f = bm.faces.new([vmap[i] for i in face])
            except ValueError:
                continue
            f.material_index = mat_idx
            f.smooth = smooth
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.update()
    print('CHAIR tris', tri_count(obj), 'bbox', mesh_bbox(obj))


build_chair_fabric()


def build_headboard_cushion():
    # Cama island QT_Estofado_Creme: world x 0.645..1.655, y -2.45..-2.37, z 0.50..0.98
    cx, cy, cz = 1.15, -2.41, 0.74
    sx, sy, sz = 1.01, 0.08, 0.48
    hx, hz = sx / 2, sz / 2
    base_hy = 0.0352
    verts, quads = rounded_box_mesh(sx, base_hy * 2, sz, 0.026, 12, 3, 6)
    b = Builder()
    vids = []
    for p in verts:
        xn, zn = p.x / hx, p.z / hz
        puff = 1.0 + 0.12 * (1 - xn * xn) * (1 - zn * zn)
        y = max(-0.0398, min(0.0398, p.y * puff))
        # tufting depressions (2 rows x 4)
        for zc in (-0.105, 0.105):
            for k in range(4):
                xc = -0.33 + k * 0.22
                d2 = ((p.x - xc) / 0.055) ** 2 + ((p.z - zc) / 0.055) ** 2
                if d2 < 9:
                    y -= math.copysign(0.0035, p.y) * math.exp(-d2)
        vids.append(b.v((cx + p.x, cy + y, cz + p.z)))
    for q in quads:
        b.face([vids[i] for i in q], 0)
    # piping around front face perimeter (xz plane at front)
    loop = rounded_rect_loop(hx - 0.018, hz - 0.018, 0.030, 0.0, seg=4, plane='xz', centre=(cx, cy + 0.033, cz))
    add_tube_loop(b, loop, 0.0045, 4, 0, ref_axis=(0, 1, 0))
    # tufting buttons (small domes on the front face)
    for zc in (-0.105, 0.105):
        for k in range(4):
            xc = -0.33 + k * 0.22
            cxb, czb = cx + xc, cz + zc
            yb = cy + 0.0350
            for a in range(6):
                a2 = (a + 1) % 6
                ang, ang2 = 2 * math.pi * a / 6, 2 * math.pi * (a + 1) / 6
                p1_ = (cxb + 0.008 * math.cos(ang), yb, czb + 0.008 * math.sin(ang))
                p2_ = (cxb + 0.008 * math.cos(ang2), yb, czb + 0.008 * math.sin(ang2))
                b.tri_facing([p1_, p2_, (cxb, yb + 0.0045, czb)], 0, (0, 1, 0))
    obj = bpy.data.objects['Cama']
    replace_islands_with_geometry(obj, lambda mn, mx, m: 'QT_Estofado_Creme' in m, b, 'QT_Estofado_Creme')
    print('CAMA tris', tri_count(obj), 'bbox', mesh_bbox(obj))


build_headboard_cushion()


# ---------------------------------------------------------------------------
# 4. Ceiling fan pivots
# ---------------------------------------------------------------------------
def set_pivot(obj, pivot):
    # current mesh vertices are in world coords when obj.matrix_world is applied;
    # convert to world, then re-centre at pivot
    mw = obj.matrix_world.copy()
    for v in obj.data.vertices:
        w = mw @ v.co
        v.co = (w.x - pivot[0], w.y - pivot[1], w.z - pivot[2])
    obj.matrix_world.identity()
    obj.location = pivot
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)
    obj.data.update()


blades = bpy.data.objects['Ventilador_Pas']
mn, mx = mesh_bbox(blades)
axis_pivot = (0.25, -0.10, (mn[2] + mx[2]) / 2)
set_pivot(blades, axis_pivot)
print('FAN BLADES pivot', axis_pivot, 'bbox', mesh_bbox(blades))

cord = bpy.data.objects['Ventilador_Cordinha']
mn, mx = mesh_bbox(cord)
cord_pivot = (0.36, -0.10, mx[2])
set_pivot(cord, cord_pivot)
print('FAN CORD pivot', cord_pivot, 'bbox', mesh_bbox(cord))


# ---------------------------------------------------------------------------
# 5. Save
# ---------------------------------------------------------------------------
for o in bpy.data.objects:
    if o.type == 'MESH':
        o.data.update()
view_layer.update()
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(DST))
print('SAVED', DST)
total = sum(tri_count(o) for o in bpy.data.objects if o.type == 'MESH')
print('TRIS_TOTAL', total)
for o in sorted(bpy.data.objects, key=lambda o: o.name):
    if o.type == 'MESH':
        print(f'  {o.name:26s} {tri_count(o):6d}')
