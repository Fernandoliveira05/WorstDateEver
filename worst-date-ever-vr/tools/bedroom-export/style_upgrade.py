"""Round-4 style upgrade: warm Rio apartment look for the bedroom.

Reads/writes assets/source/scenarios/bedroom.blend (run AFTER fix_coplanar.py,
or on the existing upgraded working copy; the pre-style checkpoint is
tools/bedroom-export/bedroom_pre_style.blend).

  blender -b --python tools/bedroom-export/style_upgrade.py
  blender -b --python tools/bedroom-export/export.py

What it changes (every existing node name / gameplay pivot preserved):
  * Walls: clean warm-ivory painted plaster; west wall muted terracotta accent.
  * Ceiling: warm white plaster (clean, very subtle clouding).
  * Floor: stylised honey-oak planks at believable scale (1.6 m tile, 0.20 m boards).
  * Crown moulding ring (Moldura_Teto) along every ceiling edge.
  * Wide stepped baseboards rebuilt (Rodape_*), proper door/window casings.
  * Entrance door Porta rebuilt as a panelled interior door (2x3 recessed panels,
    applied moulding, brass lever both sides) at the same hinge pivot.
  * Window frame Janela_Moldura rebuilt: painted casing + warm walnut sash/mullions.
  * Mural_Cortica rebuilt as a wooden-framed wire memo board with polaroids/notes.
  * Wall shelves, wall clock, hanging polaroid strip, hook rail with tote bag/cap.
  * Existing wall frames get new Rio poster artwork; fabrics recoloured to fit.
  * Dresser stickers added onto the two drawer fronts (move with the drawers).
"""
import bpy
import bmesh
import json
import math
import sys
from pathlib import Path
from mathutils import Vector, Matrix

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
ROOT = HERE.parents[1]
BLEND = ROOT / 'assets/source/scenarios/bedroom.blend'
STYLE_DIR = ROOT / 'assets/source/props/bedroom/textures/style'
ART_DIR = ROOT / 'assets/source/props/bedroom/artwork'
STYLE_MANIFEST = json.loads((STYLE_DIR / 'style_manifest.json').read_text())
ART_MANIFEST = json.loads((ART_DIR / 'artwork_manifest.json').read_text())
WALL_GAP = 0.0008

bpy.ops.wm.open_mainfile(filepath=str(BLEND))
scene = bpy.context.scene
view_layer = bpy.context.view_layer

# ---------------------------------------------------------------------------
# Builder + helpers
# ---------------------------------------------------------------------------
class Builder:
    def __init__(self):
        self.verts = []
        self.faces = []
        self.mats = []
        self.uvs = []
        self.smooth = []

    def v(self, p):
        self.verts.append((float(p[0]), float(p[1]), float(p[2])))
        return len(self.verts) - 1

    def face(self, idxs, mat, uv=None, smooth=False):
        self.faces.append(tuple(idxs))
        self.mats.append(mat)
        self.uvs.append(uv)
        self.smooth.append(smooth)

    def quad_facing(self, pts, mat, expected, uv=None, smooth=False):
        p0, p1, p2, p3 = [Vector(p) for p in pts]
        n = (p1 - p0).cross(p2 - p0)
        order = list(pts)
        if uv is not None:
            uv = list(uv)
            if n.dot(Vector(expected)) < 0:
                order = [order[0], order[3], order[2], order[1]]
                uv = [uv[0], uv[3], uv[2], uv[1]]
            ids = [self.v(p) for p in order]
            self.face(ids, mat, uv=uv, smooth=smooth)
            return
        if n.dot(Vector(expected)) < 0:
            order = [order[0], order[3], order[2], order[1]]
        ids = [self.v(p) for p in order]
        self.face(ids, mat, smooth=smooth)

    def tri_facing(self, pts, mat, expected, smooth=False):
        p0, p1, p2 = [Vector(p) for p in pts]
        n = (p1 - p0).cross(p2 - p0)
        order = list(pts)
        if n.dot(Vector(expected)) < 0:
            order = [order[0], order[2], order[1]]
        ids = [self.v(p) for p in order]
        self.face(ids, mat, smooth=smooth)


def sbox(b, x0, x1, y0, y1, z0, z1, mat):
    """Closed box with shared verts and explicit outward winding."""
    pts = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
           (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    ids = [b.v(p) for p in pts]
    faces = [
        ([0, 3, 2, 1], (0, 0, -1)), ([4, 5, 6, 7], (0, 0, 1)),
        ([0, 1, 5, 4], (0, -1, 0)), ([2, 3, 7, 6], (0, 1, 0)),
        ([1, 2, 6, 5], (1, 0, 0)), ([3, 0, 4, 7], (-1, 0, 0)),
    ]
    for idx, exp in faces:
        p = [Vector(pts[i]) for i in idx]
        n = (p[1] - p[0]).cross(p[2] - p[0])
        if n.dot(Vector(exp)) < 0:
            idx = idx[::-1]
        b.face([ids[i] for i in idx], mat)


def qbox(b, x0, x1, y0, y1, z0, z1, mat):
    """Box as 6 independent outward-facing quads (for open-card meshes)."""
    b.quad_facing([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], mat, (0, 0, -1))
    b.quad_facing([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], mat, (0, 0, 1))
    b.quad_facing([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], mat, (0, -1, 0))
    b.quad_facing([(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], mat, (0, 1, 0))
    b.quad_facing([(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)], mat, (1, 0, 0))
    b.quad_facing([(x0, y0, z0), (x0, y1, z0), (x0, y1, z1), (x0, y0, z1)], mat, (-1, 0, 0))


def add_tube_path(b, pts, radius, sides, mat, closed=False, ref_axis=(0, 1, 0), smooth=True,
                  caps=True):
    n = len(pts)
    P = [Vector(p) for p in pts]
    ref = Vector(ref_axis)
    rings = []
    for i in range(n):
        if closed:
            t = P[(i + 1) % n] - P[(i - 1) % n]
        elif i == 0:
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
            u = t.cross(Vector((0, 0, 1)))
        u.normalize()
        v = t.cross(u).normalized()
        ring = [P[i] + (u * math.cos(2 * math.pi * k / sides) + v * math.sin(2 * math.pi * k / sides)) * radius
                for k in range(sides)]
        rings.append(ring)
    rng = n if closed else n - 1
    for i in range(rng):
        j = (i + 1) % n
        c0, c1 = P[i], P[j]
        mid = (c0 + c1) / 2
        for k in range(sides):
            k2 = (k + 1) % sides
            quad = [rings[i][k], rings[i][k2], rings[j][k2], rings[j][k]]
            fc = sum(quad, Vector()) / 4
            nrm = (quad[1] - quad[0]).cross(quad[2] - quad[0])
            if nrm.dot(fc - mid) < 0:
                quad = quad[::-1]
            b.face([b.v(p) for p in quad], mat, smooth=smooth)
    if not closed and caps:
        for ring, cen, outdir in ((rings[0], P[0], (P[0] - P[1])), (rings[-1], P[-1], (P[-1] - P[-2]))):
            for k in range(sides):
                k2 = (k + 1) % sides
                b.tri_facing([ring[k], ring[k2], cen], mat, outdir, smooth=False)


def add_cyl(b, centre, radius, height, sides, mat, axis='z', smooth=True, radius_top=None):
    rt = radius if radius_top is None else radius_top
    C = Vector(centre)
    if axis == 'z':
        dvec, uvec, vvec = Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0))
    elif axis == 'y':
        dvec, uvec, vvec = Vector((0, 1, 0)), Vector((1, 0, 0)), Vector((0, 0, 1))
    else:
        dvec, uvec, vvec = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
    c0 = C - dvec * height / 2
    c1 = C + dvec * height / 2
    r0 = [c0 + (uvec * math.cos(2 * math.pi * k / sides) + vvec * math.sin(2 * math.pi * k / sides)) * radius
          for k in range(sides)]
    r1 = [c1 + (uvec * math.cos(2 * math.pi * k / sides) + vvec * math.sin(2 * math.pi * k / sides)) * rt
          for k in range(sides)]
    for k in range(sides):
        k2 = (k + 1) % sides
        quad = [r0[k], r0[k2], r1[k2], r1[k]]
        fc = sum(quad, Vector()) / 4
        nrm = (quad[1] - quad[0]).cross(quad[2] - quad[0])
        if nrm.dot(fc - C) < 0:
            quad = quad[::-1]
        b.face([b.v(p) for p in quad], mat, smooth=smooth)
    for k in range(sides):
        k2 = (k + 1) % sides
        b.tri_facing([r0[k], r0[k2], c0], mat, -dvec)
        b.tri_facing([r1[k], r1[k2], c1], mat, dvec)


def add_sphere(b, centre, radius, seg, rings, mat, scale=(1, 1, 1)):
    C = Vector(centre)
    grid = []
    for i in range(rings + 1):
        phi = math.pi * i / rings
        row = []
        for j in range(seg):
            th = 2 * math.pi * j / seg
            p = Vector((math.sin(phi) * math.cos(th), math.cos(phi), math.sin(phi) * math.sin(th)))
            p = Vector((p.x * scale[0], p.y * scale[1], p.z * scale[2])) * radius
            row.append(b.v(C + p))
        grid.append(row)
    for i in range(rings):
        for j in range(seg):
            j2 = (j + 1) % seg
            a, bb, c, d = grid[i][j], grid[i + 1][j], grid[i + 1][j2], grid[i][j2]
            if i == 0:
                b.tri_facing([Vector(b.verts[a]), Vector(b.verts[bb]), Vector(b.verts[c])], mat,
                             Vector(b.verts[a]) - C, smooth=True)
            elif i == rings - 1:
                b.tri_facing([Vector(b.verts[a]), Vector(b.verts[bb]), Vector(b.verts[d])], mat,
                             Vector(b.verts[a]) - C, smooth=True)
            else:
                quad = [Vector(b.verts[a]), Vector(b.verts[bb]), Vector(b.verts[c]), Vector(b.verts[d])]
                fc = sum(quad, Vector()) / 4
                nrm = (quad[1] - quad[0]).cross(quad[2] - quad[0])
                if nrm.dot(fc - C) < 0:
                    quad = quad[::-1]
                b.face([b.v(p) for p in quad], mat, smooth=True)


def add_prism_dz(b, mat, profile, origin, along, inward, t0, t1, miter_start=False, miter_end=False):
    """Closed prism swept along `along` from t0..t1 using a (d, z) profile."""
    n = len(profile)
    origin, along, inward = Vector(origin), Vector(along), Vector(inward)
    start, end = [], []
    for d, z in profile:
        ts = t0 + (d if miter_start else 0.0)
        te = t1 - (d if miter_end else 0.0)
        ps = origin + along * ts + inward * d
        ps.z = z
        pe = origin + along * te + inward * d
        pe.z = z
        start.append(b.v(ps))
        end.append(b.v(pe))
    for i in range(n):
        j = (i + 1) % n
        b.face([start[i], start[j], end[j], end[i]], mat)
    b.face(start[::-1], mat)
    b.face(end, mat)


def add_prism_xz(b, mat, pts_xz, y0, y1):
    """Closed prism with an x-z cross-section extruded along y."""
    n = len(pts_xz)
    a = [b.v((x, y0, z)) for x, z in pts_xz]
    c = [b.v((x, y1, z)) for x, z in pts_xz]
    for i in range(n):
        j = (i + 1) % n
        b.quad_facing([Vector(b.verts[a[i]]), Vector(b.verts[a[j]]),
                       Vector(b.verts[c[j]]), Vector(b.verts[c[i]])], mat,
                      (0, 1 if False else -1, 0))
    b.face(a, mat)
    b.face(c[::-1], mat)


def add_ring(b, xf, outer_w, outer_h, profile, mat):
    """Closed moulding ring from an (inset, depth) profile (upgrade.py convention)."""
    hw, hh = outer_w / 2, outer_h / 2
    rings = []
    for inset, depth in profile:
        a, bb = -hw + inset, hw - inset
        c, dd = -hh + inset, hh - inset
        rings.append([b.v(xf(a, c, depth)), b.v(xf(bb, c, depth)),
                      b.v(xf(bb, dd, depth)), b.v(xf(a, dd, depth))])
    n = len(rings)
    for i in range(n):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for k in range(4):
            k2 = (k + 1) % 4
            b.face([r0[k], r0[k2], r1[k2], r1[k]], mat)


def replace_mesh(obj, b, mat_names, pivot=None, recalc=False, smooth_default=False,
                 merge_dist=1e-5, uv=True):
    me = bpy.data.meshes.new(obj.name + '_style')
    me.from_pydata(b.verts, [], b.faces)
    me.update()
    mats = []
    for mn in mat_names:
        m = bpy.data.materials.get(mn)
        assert m is not None, f'missing material {mn}'
        mats.append(m)
        me.materials.append(m)
    for poly, mi in zip(me.polygons, b.mats):
        poly.material_index = mi
    has_uv = any(u is not None for u in b.uvs)
    if has_uv or uv:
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
    if merge_dist:
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=merge_dist)
        if recalc:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
    elif recalc:
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
    me.update()
    sm = b.smooth if len(b.smooth) == len(me.polygons) else [smooth_default] * len(me.polygons)
    for p, s in zip(me.polygons, sm):
        p.use_smooth = bool(s)
    old = obj.data
    obj.data = me
    obj.parent = None
    obj.matrix_world.identity()
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)
    if old and old.users == 0:
        bpy.data.meshes.remove(old)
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


def ensure_obj(name):
    o = bpy.data.objects.get(name)
    if o is None:
        me = bpy.data.meshes.new(name)
        o = bpy.data.objects.new(name, me)
        scene.collection.objects.link(o)
    return o


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def lin_srgb(c):
    return [((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c]


def hex_srgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


_IMG_CACHE = {}


def load_img(path, name=None, non_color=False):
    key = (str(path), non_color)
    if key in _IMG_CACHE and _IMG_CACHE[key].name in bpy.data.images:
        return _IMG_CACHE[key]
    img = bpy.data.images.load(str(path), check_existing=False)
    if name:
        img.name = name
    img.colorspace_settings.name = 'Non-Color' if non_color else 'sRGB'
    _IMG_CACHE[key] = img
    return img


def new_material_image(name, filename, rough=0.85, metallic=0.0, keep_uv=False,
                       extension='REPEAT', double_sided=False):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    path = STYLE_DIR / filename
    img = load_img(path, name + '_style', False)
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.interpolation = 'Linear'
    tex.extension = extension
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Alpha'].default_value = 1.0
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = 0.35
    m['qt_direct_image'] = 1
    m['qt_keep_uv'] = 1 if keep_uv else 0
    m['qt_srgb'] = [0.5, 0.5, 0.5]
    m['qt_linear'] = [0.21, 0.21, 0.21]
    m['qt_roughness'] = float(rough)
    m['qt_metallic'] = float(metallic)
    m['qt_alpha'] = 1.0
    m['qt_emission'] = [0.0, 0.0, 0.0]
    m['qt_em_strength'] = 0.0
    m.use_backface_culling = not double_sided
    return m


def new_material_flat(name, srgb, rough=0.8, metallic=0.0, emission=None, em_strength=0.0):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    lin = lin_srgb(srgb)
    bsdf.inputs['Base Color'].default_value = lin + [1.0]
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metallic
    em_lin = lin_srgb(emission) if emission else [0.0, 0.0, 0.0]
    if emission and em_strength > 0:
        bsdf.inputs['Emission Color'].default_value = em_lin + [1.0]
        bsdf.inputs['Emission Strength'].default_value = em_strength
    m['qt_srgb'] = [float(x) for x in srgb]
    m['qt_linear'] = lin
    m['qt_roughness'] = float(rough)
    m['qt_metallic'] = float(metallic)
    m['qt_alpha'] = 1.0
    m['qt_emission'] = em_lin
    m['qt_em_strength'] = float(em_strength if emission else 0.0)
    m.use_backface_culling = True
    return m


def set_ramp(mat_name, colors_srgb):
    m = bpy.data.materials.get(mat_name)
    if not m or not m.node_tree:
        print('WARN ramp material missing', mat_name)
        return
    ramps = [n for n in m.node_tree.nodes if n.type == 'VALTORGB']
    if not ramps:
        print('WARN no ramp on', mat_name)
        return
    ramp = ramps[0].color_ramp
    els = sorted(ramp.elements, key=lambda e: e.position)
    cols = [lin_srgb(hex_srgb(c)) for c in colors_srgb]
    if len(els) == len(cols):
        for e, c in zip(els, cols):
            e.color = (c[0], c[1], c[2], 1.0)
    else:
        # map by position across existing elements
        for idx, e in enumerate(els):
            t = idx / max(1, len(els) - 1)
            i = min(len(cols) - 2, int(t * (len(cols) - 1))) if len(cols) > 1 else 0
            f = (t * (len(cols) - 1) - i) if len(cols) > 1 else 0
            c = [cols[i][k] * (1 - f) + cols[min(i + 1, len(cols) - 1)][k] * f for k in range(3)]
            e.color = (c[0], c[1], c[2], 1.0)
    print('RAMP', mat_name, '->', colors_srgb)


# ---------------------------------------------------------------------------
# 1. Materials
# ---------------------------------------------------------------------------
new_material_image('QT_Parede_Lilas', 'parede_marfim.jpg', rough=0.93)
new_material_image('QT_Parede_Acento', 'parede_terracota.jpg', rough=0.92)
new_material_image('QT_Teto', 'teto.jpg', rough=0.95)
new_material_image('QT_Piso', 'piso_madeira.jpg', rough=0.55)
new_material_image('QT_Rodape', 'pintura_branca.jpg', rough=0.42)
new_material_image('QT_Creme', 'pintura_branca.jpg', rough=0.46)
new_material_image('QT_Porta_Painel', 'porta_painel.jpg', rough=0.43)
new_material_image('QT_Janela_Madeira', 'janela_madeira.jpg', rough=0.5)
new_material_image('QT_Mural_Fotos', 'mural_fotos.jpg', rough=0.72, keep_uv=True, extension='EXTEND')
new_material_image('QT_Polaroides', 'polaroid_strip.jpg', rough=0.72, keep_uv=True, extension='EXTEND')
new_material_image('QT_Relogio_Face', 'relogio_face.jpg', rough=0.78, keep_uv=True, extension='EXTEND')
# wall art (Rio posters) — keep UV rects authored by upgrade.py
for key in ('Lua', 'Paisagem', 'Paisagem_Grande', 'Por_do_Sol'):
    m = bpy.data.materials.get('QT_Arte_' + key)
    if m is None:
        continue
    nt = m.node_tree
    tex = next((n for n in nt.nodes if n.type == 'TEX_IMAGE'), None)
    img = load_img(ART_DIR / (key + '.jpg'), 'QT_Arte_' + key + '_rio', False)
    if tex:
        tex.image = img
        tex.extension = 'EXTEND'
    m['qt_direct_image'] = 1
    m['qt_keep_uv'] = 1

new_material_flat('QT_Mostarda_Escura', hex_srgb('#B47C2A'), rough=0.82)

# Round-2 decor materials (flat, CC0 project-owned): string lights, cable,
# woven rattan basket + cloth, extra shelf foliage.
new_material_flat('QT_Fio_Escuro', hex_srgb('#3B2E27'), rough=0.62)
new_material_flat('QT_Ratan', hex_srgb('#B98A56'), rough=0.80)
new_material_flat('QT_Ratan_Escuro', hex_srgb('#8D633E'), rough=0.84)
new_material_flat('QT_Luzinhas_Bulbo', hex_srgb('#FFE2AC'), rough=0.34,
                  emission=hex_srgb('#FFB45A'), em_strength=2.4)
new_material_flat('QT_Tecido_Argila', hex_srgb('#A65F50'), rough=0.92)
new_material_flat('QT_Tecido_Creme', hex_srgb('#EADCC2'), rough=0.92)
new_material_flat('QT_Folha_Fresca', hex_srgb('#4F8E47'), rough=0.78)
new_material_flat('QT_Folha_Escura', hex_srgb('#356B3F'), rough=0.80)

# Warm coral-orange lava lamp glow (was pink/purple in the old palette).
def set_emission(name, srgb_hex, strength):
    m = bpy.data.materials.get(name)
    if not m or not m.node_tree:
        print('WARN emission material missing', name)
        return
    em = lin_srgb(hex_srgb(srgb_hex))
    m['qt_emission'] = em
    m['qt_em_strength'] = float(strength)
    bsdf = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf:
        bsdf.inputs['Emission Color'].default_value = em + [1.0]
        bsdf.inputs['Emission Strength'].default_value = float(strength)

new_material_flat('QT_Lava_Liquido', hex_srgb('#FF7A45'), rough=0.34,
                  emission=hex_srgb('#FF5E2C'), em_strength=1.5)
# Warm lamp shade glow baked into the shade fabric (runtime keeps the toggle).
set_emission('QT_Abajur_Cupula', '#FFE0AE', 0.55)

# fabric / soft re-colour to harmonise with the warm palette
set_ramp('QT_Cortina', ['#C9B08A', '#E2CDAA'])
set_ramp('QT_Edredom_Verde', ['#2C665C', '#3E8074'])
set_ramp('QT_Manta_Rosa', ['#A2513A', '#BC6A4E'])
set_ramp('QT_Tapete_Verde', ['#A25C4A', '#BC725C'])
set_ramp('QT_Tapete_Creme', ['#E5D3B2', '#F1E3C7'])

# shell material reassignment: terracotta accent on the west (decor) wall
parede_oeste = bpy.data.objects['Parede_Oeste']
parede_oeste.data.materials.clear()
parede_oeste.data.materials.append(bpy.data.materials['QT_Parede_Acento'])

# ---------------------------------------------------------------------------
# 2. Crown moulding ring + wide baseboards
# ---------------------------------------------------------------------------
CEIL_BOTTOM = 2.7008
FLOOR_TOP = -0.0008
GAP = 0.0012

crown_profile = [
    (0.001, 2.6998), (0.112, 2.6998), (0.112, 2.686), (0.092, 2.680),
    (0.086, 2.667), (0.066, 2.663), (0.060, 2.649), (0.042, 2.645),
    (0.036, 2.627), (0.022, 2.622), (0.016, 2.604), (0.001, 2.598),
]
b = Builder()
n = len(crown_profile)
rings = []
for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
    ring = []
    for d, z in crown_profile:
        ring.append(b.v((sx * (2.25 - d), sy * (2.50 - d), z)))
    rings.append(ring)
for c in range(4):
    c2 = (c + 1) % 4
    for i in range(n):
        j = (i + 1) % n
        b.face([rings[c][i], rings[c][j], rings[c2][j], rings[c2][i]], 0)
obj = ensure_obj('Moldura_Teto')
replace_mesh(obj, b, ['QT_Rodape'], recalc=True, smooth_default=False, merge_dist=1e-5)
print('CROWN tris', tri_count(obj))

base_profile = [
    (0.001, 0.0012), (0.027, 0.0012), (0.027, 0.030), (0.019, 0.040),
    (0.019, 0.088), (0.025, 0.098), (0.023, 0.116), (0.015, 0.130), (0.001, 0.130),
]
# wall frames: origin, along (+t), inward
WEST = (Vector((-2.25, -2.50, 0)), Vector((0, 1, 0)), Vector((1, 0, 0)))
NORTH = (Vector((-2.25, 2.50, 0)), Vector((1, 0, 0)), Vector((0, -1, 0)))
SOUTH = (Vector((2.25, -2.50, 0)), Vector((-1, 0, 0)), Vector((0, 1, 0)))
EAST = (Vector((2.25, 2.50, 0)), Vector((0, -1, 0)), Vector((-1, 0, 0)))


def bar_builder(segs):
    b = Builder()
    for frame, t0, t1, ms, me_ in segs:
        origin, along, inward = frame
        add_prism_dz(b, 0, base_profile, origin, along, inward, t0, t1, ms, me_)
    return b


# note: t parametrisation: WEST/NORTH/SOUTH/EAST as defined above; mitered ends trimmed 1.2 mm
rodape_segs = {
    'Rodape_Oeste': [(WEST, 0.0012, 5.0 - 0.0012, True, True)],
    'Rodape_Norte_A': [(NORTH, 0.0012, 1.066 + 2.25 - 0.002, True, False)],
    'Rodape_Norte_B': [(NORTH, 2.134 + 2.25 + 0.002, 4.5 - 0.0012, False, True)],
    'Rodape_Sul': [
        (SOUTH, 2.25 - (-1.485), 4.5 - 0.0012, False, True),   # wardrobe west -> SW corner
        (SOUTH, 2.25 - 0.043, 2.25 - (-0.213), False, False),  # between wardrobe and nightstand
        (SOUTH, 0.0012, 2.25 - 1.752, True, False),             # bed east side -> SE corner
    ],
    'Rodape_Leste': [
        (EAST, 0.0012, 2.5 - 0.687, True, False),               # NE corner down to mirror top
        (EAST, 2.5 - 0.013, 5.0 - 0.0012, False, True),         # below mirror to SE corner
    ],
}
for name, segs in rodape_segs.items():
    b = bar_builder(segs)
    obj = ensure_obj(name)
    replace_mesh(obj, b, ['QT_Rodape'], recalc=True, smooth_default=False, merge_dist=1e-5)
    print('BASEBOARD', name, 'tris', tri_count(obj))


# ---------------------------------------------------------------------------
# 3. Casing builder (U-shaped architrave with stepped profile, mitred top corners)
# ---------------------------------------------------------------------------
CASING_PROFILE = [
    (0.000, 0.001), (0.000, 0.019), (0.006, 0.024), (0.030, 0.024),
    (0.034, 0.018), (0.048, 0.018), (0.052, 0.025), (0.076, 0.025),
    (0.081, 0.018), (0.085, 0.001),
]


def add_u_casing(b, mat, xf, hw, v0, v1, profile):
    """U-shaped casing in a wall plane; xf(u, v, depth-from-wall) -> world."""
    n = len(profile)
    loops = []
    for inset, depth in profile:
        pts = [(xf(-hw + inset, v0, depth), xf(-hw + inset, v1 - inset, depth),
                xf(hw - inset, v1 - inset, depth), xf(hw - inset, v0, depth))]
        loops.append(pts[0])
    # connect consecutive profile points along the 3 segments (left, top, right)
    for i in range(n):
        j = (i + 1) % n
        for seg in range(3):
            a0, a1 = loops[i][seg], loops[i][seg + 1]
            b0, b1 = loops[j][seg], loops[j][seg + 1]
            b.quad_facing([a0, a1, b1, b0], mat, (0, 0, 0))  # orientation fixed by recalc
        # bottom end caps at the two jamb feet
    # end caps (profile cross-section at v0, left and right jambs)
    left = [loops[i][0] for i in range(n)]
    right = [loops[i][3] for i in range(n)]
    b.face([b.v(p) for p in left], mat)
    b.face([b.v(p) for p in right], mat)


def casing_xf_north(cx, wall_y=2.50):
    return lambda u, v, d: Vector((cx + u, wall_y - d, v))


# door casing Porta_Batente
b = Builder()
xf = casing_xf_north(1.60)
add_u_casing(b, 0, xf, 0.534, 0.0005, 2.185, CASING_PROFILE)
obj = ensure_obj('Porta_Batente')
replace_mesh(obj, b, ['QT_Creme'], recalc=True, smooth_default=False, merge_dist=1e-5)
print('DOOR CASING tris', tri_count(obj))

# window casing + sash Janela_Moldura
b = Builder()
xf = casing_xf_north(-1.00)
add_u_casing(b, 0, xf, 0.79, 1.002, 2.292, CASING_PROFILE)
# warm walnut sash frame + mullions inside the opening (x -1.70..-0.30, z 1.00..2.20)
# outer sash bars (1mm clear of wall opening)
sbox(b, -1.699, -1.654, 2.505, 2.542, 1.001, 2.199, 1)   # left stile
sbox(b, -0.346, -0.301, 2.505, 2.542, 1.001, 2.199, 1)   # right stile
sbox(b, -1.653, -0.347, 2.505, 2.542, 2.154, 2.199, 1)   # top rail
sbox(b, -1.653, -0.347, 2.505, 2.542, 1.001, 1.046, 1)   # bottom rail
# mullions (recessed 3mm, 1mm clear of sash)
sbox(b, -1.014, -0.986, 2.512, 2.540, 1.047, 2.153, 1)   # vertical mullion
sbox(b, -1.653, -0.347, 2.5140, 2.5380, 1.735, 1.765, 1)   # horizontal transom (2 mm behind vertical mullion)
obj = ensure_obj('Janela_Moldura')
replace_mesh(obj, b, ['QT_Rodape', 'QT_Janela_Madeira'], recalc=True, smooth_default=False, merge_dist=1e-5)
print('WINDOW FRAME tris', tri_count(obj), 'mats [QT_Rodape, QT_Janela_Madeira]')


# ---------------------------------------------------------------------------
# 4. Entrance door Porta (panelled, same hinge pivot 1.155, 2.47, 1.05)
# ---------------------------------------------------------------------------
HINGE = (1.155, 2.47, 1.05)
LX0, LX1 = 1.155, 2.045           # leaf x span 0.89
LZ0, LZ1 = 0.005, 2.095           # leaf z span 2.09
LEAF_Y0, LEAF_Y1 = 2.454, 2.486   # recessed panel base slab (32 mm thick)
FRONT_Y0, FRONT_Y1 = 2.4412, 2.4532   # 0.8 mm gap to slab
BACK_Y0, BACK_Y1 = 2.4868, 2.4988
b = Builder()
mats = ['QT_Creme', 'QT_Porta_Painel', 'QT_Latao']   # 0 trim, 1 panel base, 2 brass

# base slab (recessed panels, full leaf)
sbox(b, LX0, LX1, LEAF_Y0, LEAF_Y1, LZ0, LZ1, 1)

# frame grid (stiles + rails) on front & back
stile_w = 0.085
rail_top_bot = 0.160
mid_rail = 0.055
# opening z boundaries
z_bot = LZ0 + rail_top_bot           # -0.885 + hinge? work in absolute z: 0.005+0.16=0.165
z_top = LZ1 - rail_top_bot           # 1.935
opening_h = (z_top - z_bot - 2 * mid_rail) / 3.0
rows = []
z = z_bot
for r in range(3):
    rows.append((z, z + opening_h))
    z += opening_h + mid_rail
rail_z = []
rail_z.append((LZ0, z_bot))
rail_z.append((rows[0][1], rows[1][0]))
rail_z.append((rows[1][1], rows[2][0]))
rail_z.append((z_top, LZ1))
stile_x = [(LX0, LX0 + stile_w), (LX1 - stile_w, LX1)]
col_x = [(LX0 + stile_w, LX0 + 0.4425 - 0.0265), (LX0 + 0.4425 + 0.0265, LX1 - stile_w)]
G = 0.0008
for y0, y1 in ((FRONT_Y0, FRONT_Y1), (BACK_Y0, BACK_Y1)):
    for xa, xb in stile_x:
        sbox(b, xa, xb, y0, y1, LZ0, LZ1, 0)
    for za, zb in rail_z:
        sbox(b, LX0 + stile_w + G, LX1 - stile_w - G, y0, y1, za + G, zb - G, 0)

# applied panel moulding rings on each of the 6 panels, front & back
def panel_ring_xf(ybase, sign):
    # vertical plane x-z; ring normal along sign*y
    def xf(u, v, d):
        # u along x, v along z; depth d goes out of the door face
        return Vector((u, ybase + sign * d, v))
    return xf


mould_profile = [(0.0, 0.0008), (0.0, 0.0078), (0.002, 0.0098), (0.012, 0.0098), (0.014, 0.0078), (0.014, 0.0008)]
for (za, zb) in rows:
    for (xa, xb) in col_x:
        pw, ph = (xb - xa), (zb - za)
        cx, cz = (xa + xb) / 2, (za + zb) / 2
        ow, oh = pw - 0.044, ph - 0.044
        # front: out of front face toward -y (base slab front face is LEAF_Y0=2.454, moulding d starts 2.4532? )
        # base plane offset: place ring at y = LEAF_Y0 - 0.0008 going -y? Actually depth measured from LEAF_Y0-0.0008 into -y.
        for yplane, sign in ((LEAF_Y0 - 0.0008, -1), (LEAF_Y1 + 0.0008, 1)):
            def xf(u, v, d, yp=yplane, s=sign):
                return Vector((cx + u, yp + s * d, cz + v))
            add_ring(b, xf, ow, oh, mould_profile, 0)

# brass lever handle both sides (material 2)
HX, HZ = 1.90, 1.00
for side_sign, face_y in ((-1, FRONT_Y0), (1, BACK_Y1)):
    # backplate: 0.8 mm off the door face, 10 mm thick
    sbox(b, HX - 0.032, HX + 0.032, face_y + side_sign * 0.0108, face_y + side_sign * 0.0008, HZ - 0.060, HZ + 0.060, 2)
    # rose (embeds 4 mm into the backplate, proud 5.2 mm past it)
    add_cyl(b, (HX, face_y + side_sign * 0.009, HZ), 0.027, 0.014, 20, 2, axis='y')
    # neck (embeds into rose)
    add_cyl(b, (HX, face_y + side_sign * 0.023, HZ), 0.011, 0.022, 14, 2, axis='y')
    lever_y = face_y + side_sign * 0.0385
    add_tube_path(b, [(HX, lever_y, HZ), (HX - 0.03, lever_y, HZ + 0.002),
                      (HX - 0.075, lever_y, HZ - 0.004), (HX - 0.105, lever_y, HZ - 0.010)],
                  0.0105, 12, 2, ref_axis=(0, 1, 0), smooth=True, caps=True)
    add_sphere(b, (HX - 0.105, lever_y, HZ - 0.010), 0.0115, 12, 6, 2)

obj = ensure_obj('Porta')
replace_mesh(obj, b, mats, pivot=HINGE, recalc=True, smooth_default=False, merge_dist=1e-5)
print('DOOR Porta tris', tri_count(obj))


# ---------------------------------------------------------------------------
# 5. Mural_Cortica -> wire memo / photo board (same node name, west wall)
# ---------------------------------------------------------------------------
def uv_rect_from_atlas(rect):
    # rect = [u0, y1/512, u1, y0/512] (PIL-top-down y); returns (u0, v_bottom, u1, v_top)
    return rect[0], 1.0 - rect[1], rect[2], 1.0 - rect[3]


def add_card_west(b, cy, cz, w, h, rect, x_front, mat_idx=2, expected=(1, 0, 0)):
    u0, v0, u1, v1 = uv_rect_from_atlas(rect)
    # viewer facing west wall (-x): right = -y, up = +z
    bl = Vector((x_front, cy + w / 2, cz - h / 2))
    br = Vector((x_front, cy - w / 2, cz - h / 2))
    tr = Vector((x_front, cy - w / 2, cz + h / 2))
    tl = Vector((x_front, cy + w / 2, cz + h / 2))
    b.quad_facing([bl, br, tr, tl], mat_idx, expected,
                  uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)])


b = Builder()
mats = ['QT_Madeira', 'QT_Latao', 'QT_Mural_Fotos']
MB_Y, MB_Z = 0.90, 1.50
MB_W, MB_H = 0.56, 0.42
X_BACK = -2.249
# wooden frame (4 slim bars with corner gaps 0.8 mm; depth 19 mm)
FW = 0.024
for (ya, yb) in ((MB_Y - MB_W / 2, MB_Y - MB_W / 2 + FW), (MB_Y + MB_W / 2 - FW, MB_Y + MB_W / 2)):
    qbox(b, X_BACK, X_BACK + 0.019, ya, yb, MB_Z - MB_H / 2, MB_Z + MB_H / 2, 0)
for (za, zb) in ((MB_Z - MB_H / 2, MB_Z - MB_H / 2 + FW), (MB_Z + MB_H / 2 - FW, MB_Z + MB_H / 2)):
    qbox(b, X_BACK, X_BACK + 0.019, MB_Y - MB_W / 2 + FW + G, MB_Y + MB_W / 2 - FW - G, za, zb, 0)
# wire grid (brass), inner area y in [MB_Y±(W/2-FW)], z in [MB_Z±(H/2-FW)]
iy0 = MB_Y - MB_W / 2 + FW + 0.004
iy1 = MB_Y + MB_W / 2 - FW - 0.004
iz0 = MB_Z - MB_H / 2 + FW + 0.004
iz1 = MB_Z + MB_H / 2 - FW - 0.004
ROD = 0.0013
ROD_X = X_BACK + 0.009
ROD_X2 = ROD_X + 0.0012   # horizontal wires sit 1.2 mm behind the vertical ones (no coplanar crossing)
n_v, n_h = 12, 8
for i in range(n_v):
    y = iy0 + (iy1 - iy0) * i / (n_v - 1)
    qbox(b, ROD_X - ROD, ROD_X + ROD, y - ROD, y + ROD, MB_Z - MB_H / 2 + FW - 0.003, MB_Z + MB_H / 2 - FW + 0.003, 1)
for j in range(n_h):
    z = iz0 + (iz1 - iz0) * j / (n_h - 1)
    qbox(b, ROD_X2 - ROD, ROD_X2 + ROD, MB_Y - MB_W / 2 + FW - 0.003, MB_Y + MB_W / 2 - FW + 0.003, z - ROD, z + ROD, 1)
# cards on the grid (single-sided quads 2.7 mm in front of rods, behind the frame front)
CARD_X = -2.236
cards = STYLE_MANIFEST['mural_cards']
layout = [
    ('polaroid_sugarloaf', 0.752, 1.566, 0.098, 0.121),
    ('polaroid_beach', 0.864, 1.576, 0.098, 0.121),
    ('polaroid_christ', 0.976, 1.562, 0.098, 0.121),
    ('sticky_yellow', 1.083, 1.596, 0.074, 0.074),
    ('polaroid_city', 0.752, 1.420, 0.098, 0.121),
    ('postcard_rio', 0.940, 1.436, 0.170, 0.094),
    ('sticky_mint', 1.083, 1.504, 0.070, 0.070),
    ('sticky_coral', 1.078, 1.416, 0.070, 0.070),
]
for name, cy, cz, w, h in layout:
    add_card_west(b, cy, cz, w, h, cards[name], CARD_X, mat_idx=2)
obj = ensure_obj('Mural_Cortica')
replace_mesh(obj, b, mats, recalc=False, smooth_default=False, merge_dist=0)
print('MEMO BOARD tris', tri_count(obj))


# ---------------------------------------------------------------------------
# 6. Floating west-wall shelves with a static book row
# ---------------------------------------------------------------------------
def add_deco_leaf(b, base, tip, width, normal_hint, mat, twist=0.0):
    """Closed thin diamond leaf prism (12 tris), recalc-safe."""
    B, T, N = Vector(base), Vector(tip), Vector(normal_hint).normalized()
    d = T - B
    length = d.length
    if length < 1e-6:
        return
    u = d / length
    s = u.cross(N)
    if s.length < 1e-6:
        s = Vector((1, 0, 0))
    s.normalize()
    if twist:
        s = Matrix.Rotation(twist, 3, u) @ s
    plane_n = u.cross(s).normalized()
    side = s * (width / 2)
    mid = B + u * (length * .42)
    outline = [B, mid + side, T, mid - side]
    top = [b.v(p + plane_n * 0.0012) for p in outline]
    bot = [b.v(p - plane_n * 0.0012) for p in outline]
    b.face(top, mat)
    b.face(bot[::-1], mat)
    for i in range(4):
        j = (i + 1) % 4
        b.face([top[i], top[j], bot[j], bot[i]], mat)


def add_deco_trailing_plant(b, base_xy, z_top, mat_pot, mat_soil, mat_leaf, mat_leaf_dark,
                            front_x=-2.02, scale=1.0, drop=0.34):
    """Small potted trailing plant whose vines spill over the shelf front (+x)."""
    cx, cy = base_xy
    s = scale
    h = 0.092 * s
    r_bot, r_top = 0.040 * s, 0.052 * s
    add_cyl(b, (cx, cy, z_top + h / 2 + 0.001), r_bot, h, 18, mat_pot, axis='z', smooth=True, radius_top=r_top)
    add_cyl(b, (cx, cy, z_top + h - 0.008), r_top - 0.005, 0.008, 18, mat_soil, axis='z', smooth=True)
    rim = [(cx + (r_top + 0.002) * math.cos(2 * math.pi * k / 18),
            cy + (r_top + 0.002) * math.sin(2 * math.pi * k / 18), z_top + h - 0.002) for k in range(18)]
    add_tube_path(b, rim, 0.0045 * s, 6, mat_pot, closed=True, ref_axis=(0, 0, 1), smooth=True)
    edge_x = front_x + 0.012 * s
    # four vines spilling over the front edge of the shelf, at different lengths
    for vi, (dy0, dy1, frac) in enumerate([(-0.018, -0.026, 0.95), (0.006, 0.012, 0.78),
                                           (0.024, 0.038, 0.66), (-0.032, -0.052, 0.84)]):
        bpts = []
        # rise out of the soil, run to the front edge, then droop down
        crest_z = z_top + h + 0.022 * s
        edge = max(edge_x, cx + r_top + 0.030 * s)
        bpts.append((cx + 0.008 * s, cy + dy0 * s, z_top + h - 0.004))
        bpts.append((cx + (edge - cx) * 0.55, cy + (dy0 * 0.5 + dy1 * 0.5) * s, crest_z))
        bpts.append((edge, cy + dy1 * s, crest_z - 0.018 * s))
        for k in range(1, 6):
            u = k / 5.0
            zz = crest_z - 0.018 * s - (drop * s * frac) * u
            xx = edge + (0.008 + 0.014 * math.sin(u * 2.6 + vi * 1.3)) * s
            yy = cy + (dy1 + 0.016 * math.sin(u * 3.0 + vi * 1.7)) * s
            bpts.append((xx, yy, zz))
        add_tube_path(b, bpts, 0.0038 * s, 5, mat_soil, closed=False, ref_axis=(0, 1, 0), smooth=True)
        for k in range(1, len(bpts)):
            p0, p1 = Vector(bpts[k - 1]), Vector(bpts[k])
            for mid in (0.35, 0.85):
                base = p0.lerp(p1, mid)
                side = 1 if (vi + k) % 2 == 0 else -1
                tip = base + Vector((0.018 * side * s, 0.034 * s, -0.030 * s))
                add_deco_leaf(b, base, tip, (0.050 + 0.008 * ((vi + k) % 2)) * s,
                              Vector((0.25 * side, 0.8, 0.25)),
                              mat_leaf if (k + vi) % 3 else mat_leaf_dark,
                              twist=0.45 * math.sin(vi * 2.3 + k * 1.1 + mid * 5.0))
    # a few upright leaves peeking out of the pot
    for (bx, by, tx, ty, tz, w, m) in [(-0.02, 0.0, -0.055, 0.01, 0.155, 0.046, mat_leaf),
                                        (0.015, -0.012, 0.038, -0.03, 0.160, 0.048, mat_leaf_dark),
                                        (0.006, 0.018, 0.004, 0.042, 0.145, 0.044, mat_leaf)]:
        add_deco_leaf(b, (cx + bx * s, cy + by * s, z_top + h - 0.006),
                      (cx + tx * s, cy + ty * s, z_top + tz * s), w * s,
                      Vector((0.2, 0.8, 0.4)), m,
                      twist=0.35 * math.sin(bx * 63 + by * 41))


def build_shelf(name, y0, y1, z_top, depth, bracket_ys):
    b = Builder()
    mats = ['QT_Madeira_Clara', 'QT_Madeira', 'QT_Capa_Livro_1', 'QT_Capa_Livro_2',
            'QT_Capa_Livro_3', 'QT_Capa_Livro_4', 'QT_Tela_Bege', 'QT_Verde_Agua',
            'QT_Ceramica_Branca', 'QT_Folha_Fresca', 'QT_Folha_Escura', 'QT_Terracota']
    # board
    sbox(b, -2.249, -2.249 + depth, y0, y1, z_top - 0.036, z_top, 0)
    # triangular brackets (back 1.2 mm off the wall, top 1.2 mm socketed into the board)
    for by in bracket_ys:
        pts = [(-2.249 + 0.0012, z_top - 0.0348), (-2.249 + depth * 0.70, z_top - 0.0348),
               (-2.249 + 0.0012, z_top - 0.0348 - depth * 0.62)]
        add_prism_xz(b, 1, pts, by - 0.014, by + 0.014)
    return b, mats


# -- upper shelf (holds pothos, static book row, storage basket, lucky cat)
b, mats = build_shelf('Prateleira_Oeste_Alta', 0.55, 2.05, 2.035, 0.229, [0.66, 1.30, 1.94])
# static book row on the upper shelf: y 1.42..1.81 (gltf z -1.42..-1.81)
book_cols = [2, 4, 7, 3, 6, 2, 5, 4, 8, 3]
rng = [0.022, 0.032, 0.026, 0.038, 0.024, 0.030, 0.036, 0.022, 0.028, 0.034]
heights = [0.215, 0.235, 0.195, 0.245, 0.205, 0.225, 0.25, 0.185, 0.21, 0.24]
y = 1.43
for i, (mi, th, hh) in enumerate(zip(book_cols, rng, heights)):
    # slight depth variation, back near wall 2mm clear, bottom 1mm above shelf
    xb = -2.246 + 0.004 * (i % 2)
    sbox(b, xb, xb + 0.148 - 0.004 * (i % 3), y, y + th, 2.035 + 0.0010, 2.035 + 0.0010 + hh, mi)
    # cream page block strip on top (tiny recessed box)
    sbox(b, xb + 0.004, xb + 0.144 - 0.004 * (i % 3), y + 0.003, y + th - 0.003,
         2.035 + 0.0010 + hh - 0.003, 2.035 + 0.0010 + hh + 0.004, 8)
    y += th + 0.004
# Round-2 fill: standing books between the row and the basket / pothos,
# a small flat stack, and a trailing plant at the south end of the shelf.
def add_standing_books(b, start_y, specs, z_top, mat_page):
    yy = start_y
    for i, (mi, th, hh, depth) in enumerate(specs):
        xb = -2.246 + 0.003 * (i % 2)
        sbox(b, xb, xb + depth, yy, yy + th, z_top + 0.001, z_top + 0.001 + hh, mi)
        sbox(b, xb + 0.004, xb + depth - 0.004, yy + 0.003, yy + th - 0.003,
             z_top + 0.001 + hh - 0.003, z_top + 0.001 + hh + 0.004, mat_page)
        yy += th + 0.004


add_standing_books(b, 1.238, [(3, 0.026, 0.190, 0.150), (5, 0.032, 0.220, 0.156),
                              (2, 0.024, 0.165, 0.146), (4, 0.030, 0.235, 0.154),
                              (7, 0.028, 0.205, 0.150)], 2.035, 8)
add_standing_books(b, 1.768, [(4, 0.028, 0.180, 0.140), (2, 0.030, 0.205, 0.146),
                              (5, 0.026, 0.160, 0.136)], 2.035, 8)
# flat book stack tucked between lucky cat and storage basket (y 0.89..1.02)
for k, (mi, yc, ln, dx, dz) in enumerate([(2, 0.953, 0.130, 0.000, 0.012),
                                           (4, 0.950, 0.120, 0.006, 0.036),
                                           (6, 0.956, 0.126, -0.004, 0.060)]):
    z0 = 2.035 + dz
    sbox(b, -2.238, -2.066, yc - ln / 2, yc + ln / 2, z0, z0 + 0.022, mi)
    sbox(b, -2.233, -2.071, yc - ln / 2 + 0.004, yc + ln / 2 - 0.004, z0 + 0.019, z0 + 0.025, 8)
# trailing plant at shelf south end (gltf z ≈ -0.64), vines spill over the front edge
add_deco_trailing_plant(b, (-2.125, 0.640), 2.035, 11, 1, 9, 10, scale=0.95, drop=0.36)
obj = ensure_obj('Prateleira_Oeste_Alta')
replace_mesh(obj, b, mats, recalc=True, smooth_default=False, merge_dist=1e-5)
print('SHELF ALTA tris', tri_count(obj))

# -- lower shelf (book stack / notebook / sticky notes props live here)
b, mats = build_shelf('Prateleira_Oeste_Baixa', 1.28, 2.05, 1.22, 0.230, [1.36, 1.97])
# 3 slim standing books filling the south end of the lower shelf
add_standing_books(b, 1.285, [(3, 0.026, 0.180, 0.140), (5, 0.030, 0.205, 0.146),
                              (7, 0.026, 0.165, 0.138)], 1.22, 8)
obj = ensure_obj('Prateleira_Oeste_Baixa')
replace_mesh(obj, b, mats, recalc=True, smooth_default=False, merge_dist=1e-5)
print('SHELF BAIXA tris', tri_count(obj))


# ---------------------------------------------------------------------------
# 7. Wall clock, hanging polaroid strip, hook rail + bag + cap
# ---------------------------------------------------------------------------
# wall clock on west wall (gltf z 1.25 -> Blender y -1.25; height 1.88)
b = Builder()
mats = ['QT_Madeira_Clara', 'QT_Relogio_Face', 'QT_Latao']
CY, CZ = -1.25, 1.88
# wooden round rim (torus tube)
rim_pts = [(-2.232, CY + 0.140 * math.cos(2 * math.pi * k / 40), CZ + 0.140 * math.sin(2 * math.pi * k / 40))
           for k in range(40)]
add_tube_path(b, rim_pts, 0.015, 10, 0, closed=True, ref_axis=(1, 0, 0), smooth=True)
# face disc (n-gon) with planar UV mapped into clock face texture
NSEG = 40
R_FACE = 0.129
XF = -2.2315
face_ids = []
uvs = []
for k in range(NSEG):
    a = 2 * math.pi * k / NSEG
    y = CY + R_FACE * math.cos(a)
    z = CZ + R_FACE * math.sin(a)
    # viewer right = -y, up = +z
    u = 0.5 - (y - CY) / 0.262
    v = 0.5 + (z - CZ) / 0.262
    face_ids.append(b.v((XF, y, z)))
    uvs.append((u, v))
# orient polygon facing +x
pts3 = [Vector(b.verts[i]) for i in face_ids]
nrm = (pts3[1] - pts3[0]).cross(pts3[2] - pts3[0])
if nrm.x < 0:
    face_ids = face_ids[::-1]
    uvs = uvs[::-1]
b.face(face_ids, 1, uv=uvs)
# brass centre cap + 3 tiny hour studs (12,3,6,9) on the rim face? keep cap only
add_cyl(b, (XF + 0.0055, CY, CZ), 0.012, 0.008, 16, 2, axis='x')
obj = ensure_obj('Relogio_Parede')
replace_mesh(obj, b, mats, recalc=False, smooth_default=False, merge_dist=0)
print('CLOCK tris', tri_count(obj))

# hanging polaroid strip on west wall (gltf z 1.80 -> Blender y -1.80, z 1.75)
b = Builder()
mats = ['QT_Madeira', 'QT_Polaroides']
STR_Y0, STR_Y1, STR_Z = -2.14, -1.48, 1.815
# sagging string (tube)
sp = []
for i in range(11):
    t = i / 10.0
    y = STR_Y0 + (STR_Y1 - STR_Y0) * t
    zsag = STR_Z - 0.012 * math.sin(math.pi * t)
    sp.append((-2.236, y, zsag))
add_tube_path(b, sp, 0.0016, 6, 0, caps=True, ref_axis=(1, 0, 0), smooth=True)
pcards = STYLE_MANIFEST['polaroid_cards']
for i, cy in enumerate((-2.03, -1.87, -1.71, -1.55)):
    t = (cy - STR_Y0) / (STR_Y1 - STR_Y0)
    top_z = STR_Z - 0.012 * math.sin(math.pi * t) - 0.006
    w, h = 0.094, 0.115
    cz = top_z - h / 2
    add_card_west(b, cy, cz, w, h, pcards[f'strip_{i}'], -2.2338, mat_idx=1)
    # tiny wooden peg
    qbox(b, -2.241, -2.232, cy - 0.004, cy + 0.004, top_z - 0.012, top_z + 0.006, 0)
obj = ensure_obj('Polaroides')
replace_mesh(obj, b, mats, recalc=False, smooth_default=False, merge_dist=0)
print('POLAROIDS tris', tri_count(obj))

# hook rail + tote bag + cap on north wall above the dresser
b = Builder()
mats = ['QT_Madeira', 'QT_Latao']
PX0, PX1, PZ0, PZ1 = 0.24, 0.70, 2.085, 2.175
qbox(b, PX0, PX1, 2.479, 2.499, PZ0, PZ1, 0)
for hx in (0.33, 0.47, 0.61):
    pts = [(hx, 2.478, 2.135), (hx, 2.448, 2.140), (hx, 2.432, 2.152), (hx, 2.430, 2.166)]
    add_tube_path(b, pts, 0.006, 10, 1, ref_axis=(1, 0, 0), smooth=True, caps=True)
    add_sphere(b, (hx, 2.430, 2.166), 0.0085, 10, 6, 1)
obj = ensure_obj('Cabideiro')
replace_mesh(obj, b, mats, recalc=False, smooth_default=False, merge_dist=0)
print('HOOK RAIL tris', tri_count(obj))

# tote bag hanging on the right hook (x=0.61) -> teal canvas
b = Builder()
mats = ['QT_Verde_Agua', 'QT_Creme', 'QT_Capa_Livro_3']
BX, BZ_TOP, BZ_BOT = 0.61, 2.02, 1.72
BW, BD = 0.26, 0.034
# body
qbox(b, BX - BW / 2, BX + BW / 2, 2.418, 2.418 + BD, BZ_BOT, BZ_TOP, 0)
# front pocket panel (embedded 1.5 mm, proud 3 mm; no shared planes)
qbox(b, BX - 0.075, BX + 0.075, 2.415, 2.4195, 1.80, 1.94, 0)
# top hem band (overlaps the body top by 1.2 mm, wider by 1 mm)
qbox(b, BX - BW / 2 - 0.001, BX + BW / 2 + 0.001, 2.416, 2.454, BZ_TOP - 0.018, BZ_TOP + 0.0012, 1)
# two handles (tubes from bag top up to the hook)
for dx in (-0.072, 0.072):
    pts = [(BX + dx, 2.434, BZ_TOP - 0.005), (BX + dx * 0.75, 2.436, 2.075),
           (BX + dx * 0.25, 2.432, 2.132), (BX, 2.430, 2.160)]
    add_tube_path(b, pts, 0.0065, 8, 1, ref_axis=(1, 0, 0), smooth=True, caps=True)
obj = ensure_obj('Bolsa_Cabideiro')
replace_mesh(obj, b, mats, recalc=False, smooth_default=False, merge_dist=0)
print('BAG tris', tri_count(obj))

# cap hanging on the left hook (x=0.33) -> mustard crown, darker brim, cream button
b = Builder()
mats = ['QT_Capa_Livro_3', 'QT_Creme', 'QT_Mostarda_Escura']
CX = 0.33
add_sphere(b, (CX, 2.438, 2.050), 0.080, 18, 10, 0, scale=(1.0, 0.50, 0.92))
# brim: oval disc overlapping the crown front (toward the room, -y), darker mustard
add_cyl(b, (CX, 2.384, 1.998), 0.094, 0.012, 22, 2, axis='y')
# center button
add_sphere(b, (CX, 2.435, 2.120), 0.011, 10, 5, 1, scale=(1, 0.7, 1))
obj = ensure_obj('Bone_Cabideiro')
replace_mesh(obj, b, mats, recalc=False, smooth_default=False, merge_dist=0)
print('CAP tris', tri_count(obj))


# ---------------------------------------------------------------------------
# 7b. Round-2 wall decor, string lights, over-bed shelf and rattan basket
# ---------------------------------------------------------------------------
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

    def inward_axis(a):
        return Vector((0, 1, 0)) if a == 'south' else (Vector((1, 0, 0)) if a == 'west' else Vector((-1, 0, 0)))

    return xf, inward_axis(axis)


def add_rect_band(b, xf, hw0, hh0, hw1, hh1, d, mat, expected, uv_rect=None):
    outer = [(-hw0, -hh0), (hw0, -hh0), (hw0, hh0), (-hw0, hh0)]
    inner = [(-hw1, -hh1), (hw1, -hh1), (hw1, hh1), (-hw1, hh1)]
    for k in range(4):
        k2 = (k + 1) % 4
        pts = [xf(*outer[k], d), xf(*outer[k2], d), xf(*inner[k2], d), xf(*inner[k], d)]
        b.quad_facing(pts, mat, expected)


def build_extra_frame(name, wall_x, cy, cz, outer, D, frame_mat, art_mat, entry, frame_mats):
    """Framed poster on the east wall (facing -x), matching the existing frames."""
    ow, oh = outer
    f = entry['frame_w']
    aw, ah = entry['art_size']
    xf, inward = make_world_xform('east', (wall_x, cy, cz))
    _xf0 = xf

    def xf(u, v, d):
        return _xf0(u, v, d + WALL_GAP)

    b = Builder()
    profile = [
        (0.0, 0.0), (0.0, D * 0.34), (f * 0.05, D * 0.48), (f * 0.14, D * 0.62),
        (f * 0.28, D * 0.78), (f * 0.44, D * 0.95), (f * 0.60, D),
        (f * 0.80, D), (f * 0.90, D - 0.0025), (f * 0.96, D - 0.007),
        (f, D - 0.014), (f, 0.0),
    ]
    add_ring(b, xf, ow, oh, profile, 0)
    d_mf = D - 0.0145
    d_mb = D - 0.0130
    d_art = D - 0.0168
    d_glass = D - 0.0085
    hw_m = ow / 2 - (f - 0.002)
    hh_m = oh / 2 - (f - 0.002)
    fw_hw, fw_hh = aw / 2 - 0.0025, ah / 2 - 0.0025
    bw_hw, bw_hh = aw / 2, ah / 2
    add_rect_band(b, xf, hw_m, hh_m, fw_hw, fw_hh, d_mf, 1, inward)
    fo = [(-fw_hw, -fw_hh), (fw_hw, -fw_hh), (fw_hw, fw_hh), (-fw_hw, fw_hh)]
    bo = [(-bw_hw, -bw_hh), (bw_hw, -bw_hh), (bw_hw, bw_hh), (-bw_hw, bw_hh)]
    for k in range(4):
        k2 = (k + 1) % 4
        pts = [xf(*fo[k], d_mf), xf(*fo[k2], d_mf), xf(*bo[k2], d_mb), xf(*bo[k], d_mb)]
        b.quad_facing(pts, 1, inward)
    add_rect_band(b, xf, hw_m, hh_m, bw_hw, bw_hh, d_mb, 1, -inward)
    outerp = [(-hw_m, -hh_m), (hw_m, -hh_m), (hw_m, hh_m), (-hw_m, hh_m)]
    for k in range(4):
        k2 = (k + 1) % 4
        pts = [xf(*outerp[k], d_mf), xf(*outerp[k2], d_mf), xf(*outerp[k2], d_mb), xf(*outerp[k], d_mb)]
        b.quad_facing(pts, 1, Vector((-(outerp[k][0] + outerp[k2][0]), -(outerp[k][1] + outerp[k2][1]), 0)))
    for k in range(4):
        k2 = (k + 1) % 4
        pts = [xf(*bo[k], d_mb), xf(*bo[k2], d_mb), xf(*bo[k2], d_art), xf(*bo[k], d_art)]
        b.quad_facing(pts, 1, Vector((-(bo[k][0] + bo[k2][0]), -(bo[k][1] + bo[k2][1]), 0)))
    ahw, ahh = aw / 2 + 0.005, ah / 2 + 0.005
    u0, u1 = entry['art_u']
    v0, v1 = entry['art_v']
    art_pts = [(-ahw, -ahh), (ahw, -ahh), (ahw, ahh), (-ahw, ahh)]
    art_uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    p = [xf(*art_pts[i], d_art) for i in range(4)]
    n = (p[1] - p[0]).cross(p[2] - p[0])
    if n.dot(inward) < 0:
        p = [p[0], p[3], p[2], p[1]]
        art_uvs = [art_uvs[0], art_uvs[3], art_uvs[2], art_uvs[1]]
    ids = [b.v(q) for q in p]
    b.face(ids, 3, uv=art_uvs)
    ghw, ghh = ow / 2 - (f - 0.003), oh / 2 - (f - 0.003)
    g = [(-ghw, -ghh), (ghw, -ghh), (ghw, ghh), (-ghw, ghh)]
    b.quad_facing([xf(*g[i], d_glass) for i in range(4)], 2, inward)
    bhw, bhh = ow / 2 - (f - 0.002), oh / 2 - (f - 0.002)
    bp = [(-bhw, -bhh), (bhw, -bhh), (bhw, bhh), (-bhw, bhh)]
    b.quad_facing([xf(*bp[i], 0.0025) for i in range(4)], 4, -inward)
    obj = ensure_obj(name)
    replace_mesh(obj, b, [frame_mat, 'QT_Passepartout', 'QT_Quadro_Vidro', art_mat, 'QT_Papel'],
                 recalc=False, smooth_default=False, merge_dist=0)
    print('FRAME', name, 'tris', tri_count(obj))


# East wall around the mirror: framed Rio sunset + beach postcard (reuse art textures).
build_extra_frame('Quadro_Leste_Lua', 2.25, 1.62, 1.58, (0.43, 0.55), 0.034,
                  'QT_Moldura_Clara', 'QT_Arte_Lua', ART_MANIFEST['Lua'], None)
build_extra_frame('Quadro_Leste_Praia', 2.25, 1.01, 1.58, (0.36, 0.26), 0.030,
                  'QT_Moldura_Escura', 'QT_Arte_Por_do_Sol', ART_MANIFEST['Por_do_Sol'], None)


# Over-bed floating shelf on the south wall (wall at Blender y = -2.50)
def add_prism_yz(b, mat, pts_yz, x0, x1):
    a = [b.v((x0, y, z)) for y, z in pts_yz]
    c = [b.v((x1, y, z)) for y, z in pts_yz]
    n = len(pts_yz)
    for i in range(n):
        j = (i + 1) % n
        b.face([a[i], a[j], c[j], c[i]], mat)
    b.face(a, mat)
    b.face(c[::-1], mat)


b = Builder()
shelf_mats = ['QT_Madeira_Clara', 'QT_Madeira', 'QT_Capa_Livro_1', 'QT_Capa_Livro_2',
              'QT_Capa_Livro_3', 'QT_Capa_Livro_4', 'QT_Tela_Bege', 'QT_Verde_Agua',
              'QT_Ceramica_Branca']
SX0, SX1 = 0.58, 1.80
STOP, SZ0, SZ1 = 2.100, 2.064, 2.276   # z_top, back (wall), front
# board (2 mm off the wall, 36 mm thick)
sbox(b, SX0, SX1, -2.498, -2.276, STOP - 0.036, STOP, 0)
for bx in (0.72, 1.19, 1.66):
    add_prism_yz(b, 1, [(-2.497, STOP - 0.0355), (-2.35, STOP - 0.0355), (-2.497, STOP - 0.0355 - 0.105)],
                 bx - 0.014, bx + 0.014)
# static books: standing row at the right end + small flat stack
sx = 1.31
for i, (mi, th, hh) in enumerate([(2, 0.030, 0.205), (4, 0.036, 0.235), (3, 0.026, 0.185),
                                   (5, 0.038, 0.245), (2, 0.028, 0.215), (6, 0.032, 0.195),
                                   (4, 0.030, 0.225)]):
    yb = -2.468 + 0.004 * (i % 2)
    sbox(b, sx, sx + th, yb, yb + 0.142, STOP + 0.001, STOP + 0.001 + hh, mi)
    sbox(b, sx + 0.003, sx + th - 0.003, yb + 0.004, yb + 0.138,
         STOP + 0.001 + hh - 0.003, STOP + 0.001 + hh + 0.004, 8)
    sx += th + 0.004
for k, (mi, xc, hh, dy) in enumerate([(4, 1.045, 0.026, 0.005), (3, 1.050, 0.024, -0.006),
                                       (5, 1.040, 0.028, 0.002)]):
    z0 = STOP + 0.002 + k * 0.031
    sbox(b, xc - 0.085, xc + 0.085, -2.465 + dy, -2.325 + dy, z0, z0 + hh, mi)
obj = ensure_obj('Prateleira_Sobre_Cama')
replace_mesh(obj, b, shelf_mats, recalc=True, smooth_default=False, merge_dist=1e-5)
print('BED SHELF tris', tri_count(obj))


# Warm string lights swagged along the east wall above the bed/mirror.
b = Builder()
light_mats = ['QT_Fio_Escuro', 'QT_Luzinhas_Bulbo', 'QT_Latao']
XL = 2.232
Y0, Y1, ZEND, SAG = -2.25, 2.25, 2.425, 0.115


def swag_z(y):
    t = (y - Y0) / (Y1 - Y0)
    return ZEND - SAG * (1.0 - (2.0 * t - 1.0) ** 2) - 0.02 * math.sin(math.pi * 3 * t) ** 2


cable = [(XL, Y0 + (Y1 - Y0) * i / 48.0, swag_z(Y0 + (Y1 - Y0) * i / 48.0)) for i in range(49)]
add_tube_path(b, cable, 0.0034, 5, 0, closed=False, ref_axis=(1, 0, 0), smooth=True)
for i in range(15):
    y = -2.10 + i * 0.30
    z = swag_z(y)
    # brass socket + warm globe hanging just under the cable
    add_cyl(b, (XL - 0.012, y, z - 0.016), 0.011, 0.026, 8, 2, axis='z', smooth=True)
    add_sphere(b, (XL - 0.020, y, z - 0.056), 0.031, 10, 6, 1, scale=(0.86, 1.0, 1.08))
# small brass end hooks
for y in (Y0 + 0.01, Y1 - 0.01):
    add_cyl(b, (XL - 0.004, y, swag_z(y)), 0.008, 0.02, 8, 2, axis='x', smooth=True)
obj = ensure_obj('Luzinhas_Festa')
replace_mesh(obj, b, light_mats, recalc=False, smooth_default=True, merge_dist=0)
print('STRING LIGHTS tris', tri_count(obj))


# Laundry basket: replace the pink plastic crate with a woven honey-rattan basket.
def rounded_rect_ring(cx, cy, hx, hy, r, n_corner=4):
    pts = []
    corners = [(hx - r, hy - r, 0.0), (-(hx - r), hy - r, math.pi / 2),
               (-(hx - r), -(hy - r), math.pi), (hx - r, -(hy - r), 3 * math.pi / 2)]
    for (ox, oy, a0) in corners:
        for k in range(n_corner + 1):
            a = a0 + (math.pi / 2) * k / n_corner
            pts.append((cx + ox + r * math.cos(a), cy + oy + r * math.sin(a)))
    return pts


b = Builder()
basket_mats = ['QT_Ratan', 'QT_Ratan_Escuro', 'QT_Tecido_Creme', 'QT_Tecido_Argila']
BCX, BCY = -1.85, -1.45
# solid woven base
sbox(b, BCX - 0.228, BCX + 0.228, BCY - 0.158, BCY + 0.158, 0.001, 0.024, 0)
# 9 horizontal woven bands tapering from base to rim, alternating rattan tone
for i in range(9):
    t = i / 8.0
    z = 0.035 + t * 0.255
    hx = 0.226 + 0.024 * t
    hy = 0.156 + 0.024 * t
    rr = 0.070 + 0.010 * t
    pts = rounded_rect_ring(BCX, BCY, hx, hy, rr, 3)
    ring = [(x, y, z) for x, y in pts]
    add_tube_path(b, ring, 0.0068, 5, 0 if i % 3 else 1, closed=True, ref_axis=(0, 0, 1), smooth=True)
# dense outer ribs (vertical stakes) around the perimeter
for j in range(16):
    a = 2 * math.pi * (j + 0.5) / 16
    # superellipse-ish radius to follow the rounded rectangle
    ex = 0.236
    ey = 0.166
    x = BCX + math.copysign(abs(math.cos(a)) ** 0.55, math.cos(a)) * ex
    y = BCY + math.copysign(abs(math.sin(a)) ** 0.55, math.sin(a)) * ey
    add_tube_path(b, [(x, y, 0.018), (x, y, 0.302)],
                  0.0062, 4, 1, closed=False, ref_axis=(1, 0, 0), smooth=True, caps=False)
# thick braided rim
top_pts = rounded_rect_ring(BCX, BCY, 0.252, 0.182, 0.080, 4)
add_tube_path(b, [(x, y, 0.306) for x, y in top_pts], 0.0105, 6, 1, closed=True,
              ref_axis=(0, 0, 1), smooth=True)
# folded laundry peeking just below the rim (cream + clay cloth bundles)
for (wire, wy, wz, wx, wy2, mat) in [(0.016, -0.011, 0.248, 0.276, 0.184, 2),
                                    (-0.009, 0.018, 0.238, 0.218, 0.150, 3)]:
    sbox(b, BCX + wire - wx / 2, BCX + wire + wx / 2, BCY + wy - wy2 / 2, BCY + wy + wy2 / 2,
         wz - 0.07, wz + 0.030, mat)
obj = ensure_obj('Cesto_Roupa')
replace_mesh(obj, b, basket_mats, recalc=True, smooth_default=False, merge_dist=1e-5)
print('RATTAN BASKET tris', tri_count(obj))


# Round-2 rug re-pattern: calm kilim-style bands (cream border, inner frame and
# three lengthwise stripes on the terracotta field) instead of the stepped
# diamond medallion. Material indices: 0 = QT_Tapete_Creme, 1 = QT_Tapete_Verde.
rug = bpy.data.objects.get('Tapete')
if rug and len(rug.data.materials) >= 2:
    me = rug.data
    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    hx = max(abs(min(xs)), abs(max(xs))) or 1.0
    hy = max(abs(min(ys)), abs(max(ys))) or 1.0
    for poly in me.polygons:
        c = poly.center
        if c.z > 0.004:
            u, v = abs(c.x) / hx, abs(c.y) / hy
            cream = (u > .82 or v > .875)
            cream |= ((.615 < u < .66) and v < .72) or ((.675 < v < .72) and u < .66)
            cream |= (u < .046 and v < .55)
            cream |= ((.222 < u < .266) and v < .55)
            poly.material_index = 0 if cream else 1
        else:
            poly.material_index = 0
    me.update()
    print('RUG PATTERN re-skinned')


# ---------------------------------------------------------------------------
# 8. Dresser stickers on Comoda_Gaveta_1 / 2 (move with the drawers)
# ---------------------------------------------------------------------------
view_layer.update()


def add_stickers_to_drawer(obj_name, mats_needed, items):
    """items: list of (material_name, pts_2d, cx, cz, scale, layer)."""
    obj = bpy.data.objects[obj_name]
    me = obj.data
    # room-side face of the overlay front panel (material QT_Verde_Escuro)
    panel_mi = next(k for k, m in enumerate(me.materials) if m and m.name == 'QT_Verde_Escuro')
    front_verts = set()
    for poly in me.polygons:
        if poly.material_index == panel_mi:
            front_verts.update(poly.vertices)
    front_y = min((obj.matrix_world @ me.vertices[i].co).y for i in front_verts)
    inv = obj.matrix_world.inverted()
    bm = bmesh.new()
    bm.from_mesh(me)
    uv_layer = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for l in f.loops:
            l[uv_layer].uv = (0.0, 0.0)
    mat_index = {}
    for mat_name in mats_needed:
        m = bpy.data.materials.get(mat_name)
        assert m is not None, mat_name
        idx = None
        for k, slot in enumerate(me.materials):
            if slot == m:
                idx = k
                break
        if idx is None:
            me.materials.append(m)
            idx = len(me.materials) - 1
        mat_index[mat_name] = idx
    for mat_name, pts, cx, cz, scale, layer in items:
        y = front_y - 0.0012 * (layer + 1)
        loc = [inv @ Vector((cx + x * scale, y, cz + z * scale)) for x, z in pts]
        verts = [bm.verts.new(p) for p in loc]
        try:
            f = bm.faces.new(verts)
        except ValueError:
            continue
        f.material_index = mat_index[mat_name]
        f.smooth = False
        w = [obj.matrix_world @ p for p in loc]
        n = (w[1] - w[0]).cross(w[2] - w[0])
        if n.y > 0:
            f.normal_flip()
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.update()


def star_pts(n=5, r_in=0.44, rot=math.pi / 2):
    return [(math.cos(rot + k * math.pi / n) * (1.0 if k % 2 == 0 else r_in),
             math.sin(rot + k * math.pi / n) * (1.0 if k % 2 == 0 else r_in)) for k in range(2 * n)]


def circle_pts(n=18, r=1.0):
    return [(math.cos(2 * math.pi * k / n) * r, math.sin(2 * math.pi * k / n) * r) for k in range(n)]


def rect_pts(cx, cz, w, h):
    return [(cx - w / 2, cz - h / 2), (cx + w / 2, cz - h / 2), (cx + w / 2, cz + h / 2), (cx - w / 2, cz + h / 2)]


# upper drawer (front z 0.48..0.76, handle around z 0.62, x 0.44..0.66)
up_items = [
    ('QT_Capa_Livro_3', star_pts(5), 0.28, 0.700, 0.028, 0),
    ('QT_Ceramica_Branca', circle_pts(20), 0.815, 0.558, 0.026, 0),
    ('QT_Preto', circle_pts(10), 0.806, 0.566, 0.0036, 1),
    ('QT_Preto', circle_pts(10), 0.824, 0.566, 0.0036, 1),
    ('QT_Preto', [(-0.011, 0.0), (-0.006, -0.004), (0.0, -0.005), (0.006, -0.004), (0.011, 0.0),
                  (0.006, 0.001), (0.0, 0.0), (-0.006, 0.001)], 0.815, 0.546, 1.0, 1),
    ('QT_Pino_Vermelho', [(0.0, 0.030), (0.018, 0.0), (0.0, -0.030), (-0.018, 0.0)], 0.72, 0.700, 1.0, 0),
]
add_stickers_to_drawer('Comoda_Gaveta_1',
                       ['QT_Capa_Livro_3', 'QT_Ceramica_Branca', 'QT_Preto', 'QT_Pino_Vermelho'], up_items)

# lower drawer (front z 0.16..0.44, handle around z 0.30)
lo_items = [
    ('QT_Pino_Vermelho', circle_pts(16), 0.26, 0.382, 0.027, 0),
    ('QT_Capa_Livro_3', circle_pts(16), 0.26, 0.382, 0.014, 1),
    ('QT_Capa_Livro_2', star_pts(5, 0.44, 0.2), 0.78, 0.382, 0.027, 0),
    ('QT_Ceramica_Branca', star_pts(5, 0.44, 0.2), 0.78, 0.382, 0.013, 1),
    ('QT_Capa_Livro_3', [(0.0, 0.028), (0.018, 0.0), (0.0, -0.028), (-0.018, 0.0)], 0.365, 0.225, 1.0, 0),
]
add_stickers_to_drawer('Comoda_Gaveta_2',
                       ['QT_Pino_Vermelho', 'QT_Capa_Livro_3', 'QT_Capa_Livro_2', 'QT_Ceramica_Branca'], lo_items)
print('STICKERS added')


# ---------------------------------------------------------------------------
# 9. Save
# ---------------------------------------------------------------------------
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(BLEND))
print('SAVED', BLEND)
