"""Build the shared outdoor city (opening cinematic, bedroom window view, future
city exploration and picnic) from the team's Brazilian street kit plus
downloaded CC0/CC-BY models.

    blender --factory-startup -b assets/source/scenarios/bar-de-rua.blend \
        --python tools/city/build-city.py
    node tools/city/optimize-city.mjs
    node tools/city/anchors.mjs

Inputs
  assets/source/scenarios/bar-de-rua.blend   team street (sobrados, poles, cars)
  assets/source/city/kenney-commercial/      Kenney City Kit Commercial (CC0)
  assets/source/city/poly/                   Poly Pizza models (CC0 / CC-BY 3.0)
  public/assets/sourced/*.glb                trees, kiosk, bushes (CC0, 3dassets.dev)
  public/assets/city/city-roads.json         street network (shared with traffic)
  public/assets/city/bedroom-window.json     window gap from the bedroom colliders

Outputs (public/assets/city/)
  city.glb            static city, merged per 48 m chunk and material (walls,
                      paving, sheds, rooftop clutter, new small houses)
  city-instances.glb  prototypes for GPU-instanced small assets (trees, poles,
                      lamps, bins, water tanks, AC units, antennas, parked car)
  city-instances.json transforms [x,y,z,yaw,scale,r,g,b] per prototype
  city-vehicles.glb   car bodies + one wheel, metadata in node extras
  city-bounds.json    footprints of everything placed (clearance checks, gameplay)

Every flat-coloured material is converted to a vertex colour so a chunk draws
with one `city_paint` material; lit windows/lamps go to `city_glow`, tiled
facades keep `city_azulejo`, and the road surfaces use the original asphalt and
Portuguese-pavement textures from the boteco scene.

Density pass: block frontages are closed with seam gaps/infill houses and
walls, interior back lots face paved alleys with courtyards, gates, driveways,
trees, sheds and parked cars, and a continuous inward-facing edge row closes
the city boundary. Repeated small assets are exported as instanced prototypes
instead of being merged into chunks. All footprints come from each prototype's
exact local geometry bounds (`fb`) and placement rejects overlapping bounds, so
trees/objects keep clear of buildings, walls, cars and each other. Source GLBs
that are meshopt-compressed are unpacked to a temp copy for Blender through
tools/city/unpack-glb.mjs when Blender lacks its meshopt bridge.

Coordinates: everything below is written in game metres (x east, y up, z toward
the street in front of the bedroom). `B()` converts to Blender (x, -z, y).
"""

import hashlib
import json
import math
import random
import subprocess
import tempfile
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'assets/source/city'
OUT = ROOT / 'public/assets/city'
SOURCED = ROOT / 'public/assets/sourced'
TEXTURES = ROOT / 'assets/source/scenarios/texturas_bar'
ROADS = json.loads((OUT / 'city-roads.json').read_text())
WINDOW = json.loads((OUT / 'bedroom-window.json').read_text())
LV = ROADS['levels']
SIDEWALK = ROADS['sidewalk']
BMIN, BMAX = ROADS['bounds']['min'], ROADS['bounds']['max']
CHUNK = 48.0
RNG = random.Random(20261210)


def B(x, y, z):
    return Vector((x, -z, y))


def srgb_to_linear(c):
    c = np.asarray(c, dtype=np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def hexlin(h):
    h = h.lstrip('#')
    return tuple(float(v) for v in srgb_to_linear([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]))


# Muted palette from the approved guide (cream, terracotta, plum, olive, sage,
# dusty blue, ochre), as linear colours.
FACADES = [hexlin(h) for h in ('#e6d6b8', '#d9a98c', '#b98b9e', '#a7a07a', '#c7b28a', '#9fb3a8',
                               '#c99a73', '#d8c3a0', '#a98fa8', '#b7c2c4', '#d2b07a', '#c48f86')]
GRASS = hexlin('#6f7a4a')
LOT = hexlin('#7f8653')
PAVE = (.86, .83, .77)   # tones down the black/white calçadão waves
FIO = hexlin('#1c1a1c')

# ---------------------------------------------------------------- materials


def image(path):
    img = bpy.data.images.load(str(path), check_existing=True)
    return img


def make_material(name, texture=None, glow=False, alpha=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = .9
    if texture:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image(texture)
        links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    else:
        col = nodes.new('ShaderNodeVertexColor')
        col.layer_name = 'Col'
        links.new(col.outputs['Color'], bsdf.inputs['Base Color'])
        if glow:
            links.new(col.outputs['Color'], bsdf.inputs['Emission Color'])
            bsdf.inputs['Emission Strength'].default_value = 1
    if alpha:
        bsdf.inputs['Alpha'].default_value = .5
        mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else mat.blend_method
    return mat


# ---------------------------------------------------------------- mesh helpers


class Builder:
    """Accumulates coloured quads and boxes (game coords) into one mesh."""
    MATS = ['city_paint', 'city_glow', 'city_azulejo', 'city_asphalt', 'city_pavement', 'city_shadow']

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new('Col')
        self.uv = self.bm.loops.layers.uv.new('UVMap')

    def face(self, pts, color, mat=0, uv_scale=None):
        verts = [self.bm.verts.new(B(*p)) for p in pts]
        f = self.bm.faces.new(verts)
        f.material_index = mat
        for loop in f.loops:
            loop[self.col] = (*color, 1)
            if uv_scale:
                co = loop.vert.co
                loop[self.uv].uv = (co.x / uv_scale, co.y / uv_scale)
        return f

    def ground(self, x0, z0, x1, z1, y, color, mat=0, uv_scale=None):
        # Counter-clockwise from above in Blender (normal +Z).
        return self.face([(x0, y, z1), (x1, y, z1), (x1, y, z0), (x0, y, z0)], color, mat, uv_scale)

    def box(self, mn, mx, color, mat=0, top=None, uv_scale=None, bottom=False):
        x0, y0, z0 = mn
        x1, y1, z1 = mx
        c_top = top or color
        self.face([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], c_top, mat, uv_scale)
        if bottom:
            self.face([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], color, mat, uv_scale)
        self.face([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], color, mat, uv_scale)   # +z
        self.face([(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], color, mat, uv_scale)   # -z
        self.face([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], color, mat, uv_scale)   # +x
        self.face([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], color, mat, uv_scale)   # -x

    def obox(self, center, size, yaw, color, mat=0):
        """Box rotated by yaw (radians, about +y, game frame)."""
        cx, cy, cz = center
        w, h, d = size
        c, s = math.cos(yaw), math.sin(yaw)

        def p(lx, ly, lz):
            return (cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c)
        x0, x1, y0, y1, z0, z1 = -w / 2, w / 2, -h / 2, h / 2, -d / 2, d / 2
        self.face([p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0)], color, mat)
        self.face([p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)], color, mat)
        self.face([p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)], color, mat)
        self.face([p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)], color, mat)
        self.face([p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)], color, mat)
        self.face([p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)], color, mat)

    def segment(self, a, b, radius, color, mat=0):
        """Thin square tube from a to b (wires, bars)."""
        a, b = Vector(a), Vector(b)
        d = b - a
        if d.length < 1e-4:
            return
        up = Vector((0, 1, 0)) if abs(d.normalized().y) < .9 else Vector((1, 0, 0))
        side = d.cross(up).normalized() * radius
        lift = side.cross(d).normalized() * radius
        ring_a = [a + side, a + lift, a - side, a - lift]
        ring_b = [b + side, b + lift, b - side, b - lift]
        for i in range(4):
            j = (i + 1) % 4
            self.face([tuple(ring_a[i]), tuple(ring_b[i]), tuple(ring_b[j]), tuple(ring_a[j])], color, mat)

    def finish(self, collection):
        mesh = bpy.data.meshes.new(self.name)
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-5)
        self.bm.to_mesh(mesh)
        self.bm.free()
        if 'Col' in mesh.color_attributes:
            mesh.color_attributes.active_color = mesh.color_attributes['Col']
            mesh.color_attributes.render_color_index = list(mesh.color_attributes).index(mesh.color_attributes['Col'])
        for name in self.MATS:
            mesh.materials.append(MATERIALS[name])
        obj = bpy.data.objects.new(self.name, mesh)
        collection.objects.link(obj)
        return obj


# ---------------------------------------------------------------- palette bake

GLOW = {'Janela_Acesa', 'Loja_Interior', 'Vidro_Poste', 'Vidro_Lanterna', 'Lampada_Cordao', 'Lampada_Placa',
        'Lampada_Quente', 'Luz_Interna', 'Luz_Prateleira', 'Neon_Rosa', 'Letreiro_Onibus', 'Placa_Taxi',
        'Farol', 'Lanterna_Traseira'}
TEXTURED_KEEP = {'Azulejo': 'city_azulejo'}


def material_color(mat):
    if mat is None:
        return (.8, .8, .8)
    if mat.use_nodes:
        bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            base = bsdf.inputs['Base Color']
            if base.is_linked:
                node = base.links[0].from_node
                if node.type == 'TEX_IMAGE' and node.image:
                    px = np.array(node.image.pixels[:], dtype=np.float32).reshape(-1, 4)[:, :3]
                    avg = px.mean(axis=0)
                    if node.image.colorspace_settings.name == 'sRGB':
                        avg = srgb_to_linear(avg)
                    return tuple(float(v) for v in avg)
            return tuple(base.default_value[:3])
    return tuple(mat.diffuse_color[:3])


def texture_of(mat):
    if not mat or not mat.use_nodes:
        return None
    bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf or not bsdf.inputs['Base Color'].is_linked:
        return None
    node = bsdf.inputs['Base Color'].links[0].from_node
    return node.image if node.type == 'TEX_IMAGE' else None


_pixels = {}


def pixels_of(img):
    if img.name not in _pixels:
        w, h = img.size
        px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3]
        if img.colorspace_settings.name == 'sRGB':
            px = srgb_to_linear(px)
        _pixels[img.name] = px
    return _pixels[img.name]


def bake_palette(obj, recolor=None, sample_textures=False, overrides=None):
    """Write per-corner colours into 'Col' and switch to the city materials.

    recolor(rgb) -> rgb lets Kenney buildings take the guide palette.
    overrides maps a source material name to a colour.
    """
    mesh = obj.data
    for attr in list(mesh.color_attributes):
        mesh.color_attributes.remove(attr)
    n_poly = len(mesh.polygons)
    if n_poly == 0:
        return
    mat_index = np.empty(n_poly, dtype=np.int32)
    mesh.polygons.foreach_get('material_index', mat_index)
    loop_total = np.empty(n_poly, dtype=np.int32)
    mesh.polygons.foreach_get('loop_total', loop_total)
    loop_start = np.empty(n_poly, dtype=np.int32)
    mesh.polygons.foreach_get('loop_start', loop_start)
    poly_col = np.zeros((n_poly, 3), dtype=np.float32)
    new_mat = np.zeros(n_poly, dtype=np.int32)
    mats = list(mesh.materials) or [None]
    uv = None
    if sample_textures and mesh.uv_layers:
        uv = np.empty(len(mesh.loops) * 2, dtype=np.float32)
        mesh.uv_layers[0].data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 2)
    for slot, mat in enumerate(mats):
        sel = mat_index == slot
        if not sel.any():
            continue
        name = mat.name.split('.')[0] if mat else ''
        if overrides and name in overrides:
            poly_col[sel] = overrides[name]
            continue
        img = texture_of(mat)
        if name in TEXTURED_KEEP:
            poly_col[sel] = (1, 1, 1)
            new_mat[sel] = Builder.MATS.index(TEXTURED_KEEP[name])
            continue
        if img is not None and sample_textures and uv is not None:
            px = pixels_of(img)
            h, w, _ = px.shape
            idx = np.nonzero(sel)[0]
            sums = np.add.reduceat(uv, loop_start)[idx] if len(loop_start) else None
            centre = sums / loop_total[idx, None]
            x = np.clip((centre[:, 0] % 1.0) * w, 0, w - 1).astype(int)
            y = np.clip((centre[:, 1] % 1.0) * h, 0, h - 1).astype(int)
            poly_col[idx] = px[y, x]
        else:
            poly_col[sel] = material_color(mat)
        if name in GLOW:
            new_mat[sel] = 1
    if recolor:
        poly_col = np.array([recolor(c) for c in poly_col], dtype=np.float32)
    corner = np.repeat(np.c_[poly_col, np.ones(n_poly)], loop_total, axis=0).astype(np.float32)
    attr = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    attr.data.foreach_set('color', corner.ravel())
    mesh.color_attributes.active_color = attr
    mesh.color_attributes.render_color_index = list(mesh.color_attributes).index(attr)
    mesh.materials.clear()
    for name in Builder.MATS:
        mesh.materials.append(MATERIALS[name])
    mesh.polygons.foreach_set('material_index', new_mat)


def shade_height(obj, floor=.66, span=2.6):
    """Cheap contact occlusion: darken corners near the ground (local z)."""
    mesh = obj.data
    if 'Col' not in mesh.color_attributes:
        return
    attr = mesh.color_attributes['Col']
    col = np.empty(len(mesh.loops) * 4, dtype=np.float32)
    attr.data.foreach_get('color', col)
    col = col.reshape(-1, 4)
    vidx = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get('vertex_index', vidx)
    co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', co)
    hgt = co.reshape(-1, 3)[vidx, 2]
    t = np.clip(hgt / span, 0, 1)
    k = floor + (1 - floor) * (t * t * (3 - 2 * t))
    col[:, :3] *= k[:, None]
    attr.data.foreach_set('color', col.ravel())


# ---------------------------------------------------------------- prototypes

KIT = None


def new_collection(name, hidden=False):
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    if hidden:
        col.hide_render = True
        col.hide_viewport = True
    return col


def freeze(obj, rot_z=0.0):
    """Copy obj into the kit with transforms applied, rotated about Z, origin at
    front-bottom-centre (front = Blender -Y = game +Z)."""
    dup = obj.copy()
    dup.data = obj.data.copy()
    dup.parent = None
    for c in list(dup.users_collection):
        c.objects.unlink(dup)
    KIT.objects.link(dup)
    dup.data.transform(obj.matrix_world)
    dup.matrix_world = Matrix.Identity(4)
    if rot_z:
        dup.data.transform(Matrix.Rotation(rot_z, 4, 'Z'))
    co = np.empty(len(dup.data.vertices) * 3, dtype=np.float32)
    dup.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    mn, mx = co.min(axis=0), co.max(axis=0)
    shift = Vector((-(mn[0] + mx[0]) / 2, -mn[1], -mn[2]))
    dup.data.transform(Matrix.Translation(shift))
    dup['size'] = [float(mx[0] - mn[0]), float(mx[2] - mn[2]), float(mx[1] - mn[1])]  # game w, h, d
    return dup


def decimate(proto, ratio):
    """Collapse-decimate a kit prototype in place (keeps corner colours)."""
    before = len(proto.data.polygons)
    mod = proto.modifiers.new('lod', 'DECIMATE')
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    deps = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(proto.evaluated_get(deps))
    proto.modifiers.remove(mod)
    old = proto.data
    proto.data = mesh
    bpy.data.meshes.remove(old)
    print(f'  decimate {proto.name}: {before} -> {len(mesh.polygons)} faces')
    return proto


def importable_glb(path):
    """Blender builds without the meshopt bridge cannot read meshopt GLBs;
    unpack those to a temp copy via tools/city/unpack-glb.mjs."""
    path = Path(path)
    raw = path.read_bytes()
    if b'EXT_meshopt_compression' not in raw:
        return path
    stamp = hashlib.sha1(f'{path.resolve()}:{path.stat().st_mtime_ns}:{len(raw)}'.encode()).hexdigest()[:16]
    cache = Path(tempfile.gettempdir()) / 'wde-city-unpacked'
    cache.mkdir(parents=True, exist_ok=True)
    out = cache / f'{path.stem}-{stamp}.glb'
    if not out.exists():
        subprocess.run(['node', str(Path(__file__).with_name('unpack-glb.mjs')), str(path), str(out)],
                       check=True, cwd=str(ROOT))
    return out


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(importable_glb(path)))
    objs = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.data.transform(world)
    obj.matrix_world = Matrix.Identity(4)
    for o in [o for o in bpy.data.objects if o not in before and o is not obj and o.type != 'MESH']:
        bpy.data.objects.remove(o)
    return obj


def proto_from_glb(path, scale=1.0, rot_z=0.0, recolor=None, overrides=None, target=None):
    obj = import_glb(path)
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = Matrix.Identity(4)
    if target:
        co = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)
        obj.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        ext = co.max(axis=0) - co.min(axis=0)
        axis, length = target
        scale = length / max(1e-6, ext['xyz'.index(axis)])
    obj.data.transform(Matrix.Scale(scale, 4))
    bake_palette(obj, recolor=recolor, sample_textures=True, overrides=overrides)
    proto = freeze(obj, rot_z)
    bpy.data.objects.remove(obj)
    return proto


def classify_kenney(facade, accent):
    wall_dark = tuple(np.array(facade) * .78)

    def recolor(c):
        r, g, b = c
        lum = .2126 * r + .7152 * g + .0722 * b
        mx, mn = max(c), min(c)
        sat = (mx - mn) / (mx + 1e-6)
        if b > r * 1.25 and b > .08:                  # glass
            return (r * .35 + .02, g * .42 + .03, b * .45 + .04)
        if lum > .45 and sat < .25:                   # walls
            return facade
        if .12 < lum <= .45 and sat < .25:            # wall shadows / trims
            return wall_dark
        if lum <= .12 and sat < .3:                   # roofs, frames
            return (c[0] * .9 + .02, c[1] * .85 + .02, c[2] * .8 + .02)
        if g > r and g > b:                           # awnings, planters
            return accent
        if r > g and r > b:                           # orange shop bands
            return hexlin('#b0623e')
        return c
    return recolor


def tri_count(obj):
    return sum(len(poly.vertices) - 2 for poly in obj.data.polygons)


def compute_roof_y(proto):
    """Highest main roof-surface height (game metres) of a flat-roof proto.

    Looks at upward-facing polygons inside the roof (away from the parapet
    edge) and takes the area-weighted median height so rooftop vents/trim do not
    pull the equipment onto thin air.
    """
    w, h, d = proto['size']
    mesh = proto.data
    samples = []
    for poly in mesh.polygons:
        if poly.normal.z <= .72:
            continue
        gx = poly.center.x
        gz = -poly.center.y                       # Blender y = -game z
        gy = poly.center.z
        if abs(gx) > w * .34 or gz > -d * .16 or gz < -d * .86 or gy < h * .45:
            continue
        samples.append((gy, max(poly.area, 1e-6)))
    if not samples:
        return h
    samples.sort()
    total = sum(a for _, a in samples)
    acc = 0.0
    for gy, a in samples:
        acc += a
        if acc >= total * .55:
            return min(h, max(0.0, float(gy)))
    return h


def roof_hip(b, x0, x1, z0, z1, eave, rise, trim, roof_col):
    zc, xc = (z0 + z1) / 2, (x0 + x1) / 2
    dx, dz = x1 - x0, z1 - z0
    ridge = eave + rise
    b.face([(x0, eave, z0), (x1, eave, z0), (x1, eave, z1), (x0, eave, z1)], trim)   # soffit (down)
    if dx >= dz:
        half = dz / 2
        ra, rb = x0 + half, x1 - half
        if ra > rb:
            ra = rb = xc
        b.face([(x0, eave, z1), (x1, eave, z1), (rb, ridge, zc), (ra, ridge, zc)], roof_col)
        b.face([(x1, eave, z0), (x0, eave, z0), (ra, ridge, zc), (rb, ridge, zc)], roof_col)
        b.face([(x1, eave, z1), (x1, eave, z0), (rb, ridge, zc)], roof_col)
        b.face([(x0, eave, z0), (x0, eave, z1), (ra, ridge, zc)], roof_col)
    else:
        half = dx / 2
        za, zb = z0 + half, z1 - half
        if za > zb:
            za = zb = zc
        b.face([(x1, eave, z1), (x1, eave, z0), (xc, ridge, za), (xc, ridge, zb)], roof_col)
        b.face([(x0, eave, z0), (x0, eave, z1), (xc, ridge, zb), (xc, ridge, za)], roof_col)
        b.face([(x0, eave, z1), (x1, eave, z1), (xc, ridge, zb)], roof_col)
        b.face([(x1, eave, z0), (x0, eave, z0), (xc, ridge, za)], roof_col)


def roof_gable(b, x0, x1, z0, z1, eave, rise, trim, roof_col, wall_col):
    zc = (z0 + z1) / 2
    ridge = eave + rise
    b.face([(x0, eave, z0), (x1, eave, z0), (x1, eave, z1), (x0, eave, z1)], trim)   # soffit
    b.face([(x0, eave, z1), (x1, eave, z1), (x1, ridge, zc), (x0, ridge, zc)], roof_col)
    b.face([(x1, eave, z0), (x0, eave, z0), (x0, ridge, zc), (x1, ridge, zc)], roof_col)
    b.face([(x1, eave, z1), (x1, eave, z0), (x1, ridge, zc)], wall_col)
    b.face([(x0, eave, z0), (x0, eave, z1), (x0, ridge, zc)], wall_col)


def roof_parapet(b, x0, x1, z0, z1, y0, height, thick, col):
    """Raised laje parapet ring inside the roof edge (no coplanar overlaps)."""
    ox0, ox1, oz0, oz1 = x0, x1, z0, z1
    ix0, ix1, iz0, iz1 = x0 + thick, x1 - thick, z0 + thick, z1 - thick
    y1 = y0 + height
    # Outer walls
    b.face([(ox0, y0, oz1), (ox1, y0, oz1), (ox1, y1, oz1), (ox0, y1, oz1)], col)
    b.face([(ox1, y0, oz0), (ox0, y0, oz0), (ox0, y1, oz0), (ox1, y1, oz0)], col)
    b.face([(ox1, y0, oz1), (ox1, y0, oz0), (ox1, y1, oz0), (ox1, y1, oz1)], col)
    b.face([(ox0, y0, oz0), (ox0, y0, oz1), (ox0, y1, oz1), (ox0, y1, oz0)], col)
    # Inner walls (facing the roof)
    b.face([(ix1, y0, iz1), (ix0, y0, iz1), (ix0, y1, iz1), (ix1, y1, iz1)], col)
    b.face([(ix0, y0, iz0), (ix1, y0, iz0), (ix1, y1, iz0), (ix0, y1, iz0)], col)
    b.face([(ix0, y0, iz1), (ix0, y0, iz0), (ix0, y1, iz0), (ix0, y1, iz1)], col)
    b.face([(ix1, y0, iz0), (ix1, y0, iz1), (ix1, y1, iz1), (ix1, y1, iz0)], col)
    # Top ring (+y), same winding as Builder.ground
    b.face([(ox0, y1, oz1), (ox1, y1, oz1), (ix1, y1, iz1), (ix0, y1, iz1)], col)
    b.face([(ox1, y1, oz0), (ox0, y1, oz0), (ix0, y1, iz0), (ix1, y1, iz0)], col)
    b.face([(ox1, y1, oz1), (ox1, y1, oz0), (ix1, y1, iz0), (ix1, y1, iz1)], col)
    b.face([(ox0, y1, oz0), (ox0, y1, oz1), (ix0, y1, iz1), (ix0, y1, iz0)], col)


ROOF_TONES = [hexlin(h) for h in ('#a4583b', '#8f4a34', '#b56746', '#96503c', '#7c4634', '#a97152')]
TRIMS = [hexlin(h) for h in ('#efe3cd', '#e8dcc6', '#d9cbb0', '#f0e9dc')]
DOORS = [hexlin(h) for h in ('#6a4b36', '#5d6b3f', '#7a4a3d', '#3f5f60', '#8a6a45', '#4c5560')]
WALL_TONES = [hexlin(h) for h in ('#e6d6b8', '#d9a98c', '#b98b9e', '#a7a07a', '#c7b28a', '#9fb3a8',
                                  '#c99a73', '#d8c3a0', '#a98fa8', '#b7c2c4', '#d2b07a', '#c48f86',
                                  '#e8dcc8', '#cbb6a0', '#a9b7a0', '#d6b89c', '#bfa38f', '#9faeaa')]
WALL_CAPS = [hexlin(h) for h in ('#e9e0cf', '#d8ccb8', '#f0e8d8', '#c9bca8')]
PAVE_TONES = [hexlin(h) for h in ('#a9a297', '#9e978b', '#b0a798', '#8f897e')]
ALLEY_PAVE = hexlin('#a39b8e')
CONCRETE = hexlin('#b4ada0')
GLASS_DARK = (0.085, 0.105, 0.115)
GLASS_LIT = hexlin('#f0cf95')


def make_small_house(name, w, h, d, style, facade, roof_col, trim, door_col, accent, proto_rng, lit_chance=.22):
    """Cheap Brazilian casa/sobrado: walls, protruding windows/doors, varied roof."""
    b = Builder(name)
    x0, x1, z0, z1 = -w / 2, w / 2, -d, 0.0
    b.box((x0, 0, z0), (x1, h, z1), facade, top=hexlin('#b7b0a3') if style == 'flat' else facade)
    # Plinth band (slightly proud of the front wall, kept inside the side gap).
    if w > 2.5:
        b.box((x0 + .025, 0, -.06), (x1 - .025, .36, .035), tuple(c * .72 for c in facade))
    # Door (centre-ish) and threshold step.
    door_w = min(.92, max(.62, w * .2))
    door_h = min(2.08, max(1.95, h - 1.35)) if h > 4.8 else min(2.06, h - .75)
    narrow = w <= 2.35
    if narrow:
        door_w = max(.8, w - .7)
        door_h = min(2.1, h - .55)
    dx = 0.0 if narrow else (w * .24 if proto_rng.random() < .5 else -w * .24)
    b.box((dx - door_w / 2, .05, -.06), (dx + door_w / 2, .05 + door_h, .042), door_col)
    b.box((dx - door_w / 2 - .09, .04 + door_h, -.05), (dx + door_w / 2 + .09, .14 + door_h, .06), trim)
    b.box((dx - door_w / 2 - .14, 0, 0.0), (dx + door_w / 2 + .14, .13, .34), CONCRETE)
    # Front windows: glass + sill, dark or softly lit (glow corners).
    def front_window(cx, cy, ww, wh):
        lit = proto_rng.random() < lit_chance
        glass_col = GLASS_LIT if lit else GLASS_DARK
        b.box((cx - ww / 2, cy - wh / 2, -.06), (cx + ww / 2, cy + wh / 2, .032), glass_col, mat=1 if lit else 0)
        b.box((cx - ww / 2 - .07, cy - wh / 2 - .075, -.04), (cx + ww / 2 + .07, cy - wh / 2 - .005, .075), trim)
        # A pair of slim wooden shutters reads as veneziana from the street.
        if ww >= .7 and w >= 3.0:
            for sgn in (-1, 1):
                sx = cx + sgn * (ww / 2 + .11)
                b.box((sx - .08, cy - wh / 2, -.03), (sx + .08, cy + wh / 2, .045), accent)
    side = -1 if dx > .15 else (1 if dx < -.15 else 0)
    if w >= 2.6:
        wx = side * min(w * .25, (w - door_w) / 2 - .55) if side else w * .28
        wx = max(-w / 2 + .62, min(w / 2 - .62, wx))
        if abs(wx - dx) < door_w / 2 + .55:
            wx = -dx * .85 if abs(-dx * .85 - dx) > door_w / 2 + .55 else w * .29 * (-1 if dx > 0 else 1)
            wx = max(-w / 2 + .62, min(w / 2 - .62, wx))
        front_window(wx, 1.42, .82, 1.05)
    if h > 5.0:
        n_upper = 2 if w >= 4.7 else 1
        if n_upper == 2:
            front_window(-w * .22, h - 1.45, .82, 1.02)
            front_window(w * .22, h - 1.45, .82, 1.02)
        else:
            front_window(0.0, h - 1.45, .86, 1.02)
    # Back windows (seen from backyards / from the air).
    for i in range(1 if w < 5.2 else 2):
        cx = (-w * .23 if w >= 5.2 and i == 0 else (w * .23 if w >= 5.2 else 0.0))
        cy = 1.45 if h < 5.0 else (1.45 if i == 0 else h - 1.35)
        lit = proto_rng.random() < lit_chance
        b.box((cx - .41, cy - .52, z0 - .028), (cx + .41, cy + .52, z0 + .06), GLASS_LIT if lit else GLASS_DARK, mat=1 if lit else 0)
    # Side windows on the upper floor (or ground floor of a terrea).
    for sx0 in (x0, x1):
        if d < 3.6:
            continue
        cy = 1.45 if h < 5.0 else h - 1.45
        lit = proto_rng.random() < lit_chance
        if sx0 == x0:
            b.box((x0 - .022, cy - .48, -d * .55 - .36), (x0 + .05, cy + .48, -d * .55 + .36), GLASS_LIT if lit else GLASS_DARK, mat=1 if lit else 0)
        else:
            b.box((x1 - .05, cy - .48, -d * .55 - .36), (x1 + .022, cy + .48, -d * .55 + .36), GLASS_LIT if lit else GLASS_DARK, mat=1 if lit else 0)
    if style == 'hip':
        rise = max(.55, min(1.35, min(w, d) * .2))
        roof_hip(b, x0, x1, z0 - .02, z1 + .12, h - .04, rise, trim, roof_col)
    elif style == 'gable':
        rise = max(.6, min(1.5, d * .17))
        roof_gable(b, x0, x1, z0 - .02, z1 + .12, h - .04, rise, trim, roof_col, facade)
    else:
        roof_parapet(b, x0 + .07, x1 - .07, z0 + .07, z1 - .07, h, .42, .12, trim)
    obj = b.finish(KIT)
    shade_height(obj, floor=.74, span=2.2)
    obj.name = name
    obj['size'] = [float(w), float(h), float(d)]
    obj['tris'] = tri_count(obj)
    if style == 'flat':
        obj['flat_roof'] = 1
        obj['roof_y'] = float(h)
    else:
        obj['roof_y'] = float(h)
    return obj


def make_prism_sides(b, cx, cz, radius, y0, y1, sides, color, cap_top=None, cap_bottom=None, phase=0.0):
    pts0, pts1 = [], []
    for i in range(sides):
        a = phase + i / sides * math.tau
        pts0.append((cx + math.cos(a) * radius, y0, cz + math.sin(a) * radius))
        pts1.append((cx + math.cos(a) * radius, y1, cz + math.sin(a) * radius))
    for i in range(sides):
        j = (i + 1) % sides
        b.face([pts0[i], pts1[i], pts1[j], pts0[j]], color)
    center = (cx, y1, cz) if cap_top else None
    if cap_top:
        for i in range(sides):
            j = (i + 1) % sides
            b.face([center, pts1[j], pts1[i]], cap_top)
    if cap_bottom:
        center0 = (cx, y0, cz)
        for i in range(sides):
            j = (i + 1) % sides
            b.face([center0, pts0[i], pts0[j]], cap_bottom)


def make_instance_props(kit):
    props = kit['props']
    rng = random.Random(55121)
    # --- caixa d'água (blue fibreglass tank on a concrete pedestal) -----------
    b = Builder('water_tank')
    d = 1.3
    tx, tz = 0.0, -d / 2
    b.box((-.64, 0, -1.28), (.64, .13, -.02), CONCRETE)
    b.box((-.36, .12, -.96), (.36, .48, -.34), tuple(c * .92 for c in CONCRETE))
    tank_col = hexlin('#4d7e96')
    make_prism_sides(b, tx, tz, .56, .45, 1.56, 8, tank_col, cap_top=hexlin('#3f6e85'),
                     cap_bottom=hexlin('#2f4c59'), phase=math.pi / 8)
    b.box((-.2, 1.55, tz - .2), (.2, 1.66, tz + .2), hexlin('#3f6e85'))
    obj = b.finish(KIT)
    shade_height(obj, floor=.78, span=1.8)
    obj.name = 'water_tank'
    obj['size'] = [1.3, 1.66, 1.3]
    obj['tris'] = tri_count(obj)
    props['water_tank'] = obj
    # --- ar-condicionado wall/roof unit --------------------------------------
    b = Builder('ac_unit')
    w, h, d = .95, .58, .36
    b.box((-.46, 0, -d), (.46, h, 0.0), hexlin('#d5d3cc'))
    b.face([(-.38, .08, .012), (.38, .08, .012), (.38, .51, .012), (-.38, .51, .012)], hexlin('#5a5f62'))
    for y in (.2, .39):
        b.box((-.34, y, .005), (.34, y + .032, .03), hexlin('#c2c0b9'))
    obj = b.finish(KIT)
    shade_height(obj, floor=.8, span=1.2)
    obj.name = 'ac_unit'
    obj['size'] = [w, h, d]
    obj['tris'] = tri_count(obj)
    props['ac_unit'] = obj
    # --- antenna (mast + crossbars, low-poly) -------------------------------
    b = Builder('antenna')
    grey, dark = hexlin('#6e6f70'), hexlin('#3f4143')
    b.box((-.16, 0, -.29), (.16, .09, .02), dark)
    b.segment((0, .06, -.14), (0, 2.72, -.14), .028, grey)
    for yy, half in ((2.35, .48), (2.05, .38), (1.78, .28)):
        b.segment((-half, yy, -.14), (half, yy, -.14), .018, grey)
    b.segment((0, 2.72, -.14), (0, 2.72, -.58), .016, grey)
    obj = b.finish(KIT)
    obj.name = 'antenna'
    obj['size'] = [1.0, 2.74, .32]
    obj['tris'] = tri_count(obj)
    props['antenna'] = obj
    # --- parked car (tintable via instanceColor; front at z = 0) -------------
    b = Builder('car_parked')
    L, W = 4.05, 1.72
    white, glass_dark, tyre = (1.0, 1.0, 1.0), (.085, .105, .12), (.028, .028, .032)
    b.box((-W / 2, .30, -L), (W / 2, .92, 0.0), white, top=(.94, .94, .94))
    b.box((-.78, .91, -3.18), (.78, 1.52, -1.33), white, top=(.93, .93, .93))
    # Windows as thin boxes proud of the cabin faces (12 mm, no coplanar faces).
    b.box((-.68, 1.02, -1.35), (.68, 1.46, -1.315), glass_dark)            # windshield
    b.box((-.68, 1.02, -3.195), (.68, 1.46, -3.16), glass_dark)            # rear window
    b.box((-.795, 1.00, -2.98), (-.762, 1.44, -1.52), glass_dark)          # left windows
    b.box((.762, 1.00, -2.98), (.795, 1.44, -1.52), glass_dark)            # right windows
    b.box((-W / 2 - .015, .30, -.16), (W / 2 + .015, .55, .045), hexlin('#d8d5cd'))   # front bumper
    b.box((-W / 2 - .015, .30, -L - .045), (W / 2 + .015, .55, -L + .16), hexlin('#d8d5cd'))
    for wx in (-.79, .79):
        for wz in (-.78, -3.28):
            # Hexagonal prism wheel, axle along x.
            r, half = .31, .105
            ring = []
            for i in range(6):
                a = i / 6 * math.tau + math.pi / 6
                ring.append((math.cos(a) * r, math.sin(a) * r))
            xa, xb = wx - half, wx + half
            for i in range(6):
                j = (i + 1) % 6
                ay0, az0 = ring[i]
                ay1, az1 = ring[j]
                p0 = (xa, .31 + ay0, wz + az0)
                p1 = (xa, .31 + ay1, wz + az1)
                q0 = (xb, .31 + ay0, wz + az0)
                q1 = (xb, .31 + ay1, wz + az1)
                b.face([p0, p1, q1, q0], tyre)
                b.face([(xb, .31, wz), q1, q0], tyre)
                b.face([(xa, .31, wz), p0, p1], tyre)
    obj = b.finish(KIT)
    obj.name = 'car_parked'
    obj['size'] = [W, 1.52, L]
    obj['tris'] = tri_count(obj)
    props['car_parked'] = obj
    return kit


def build_kit(blend_objects):
    kit = {'houses': [], 'kenney': [], 'skyline': [], 'props': {}, 'trees': [], 'small_houses': []}
    proto_rng = random.Random(20261212)
    # Team sobrados: each faces its street; rotate fronts to game +Z.
    for obj in blend_objects:
        name = obj.name
        if not name.startswith('Casa_') or obj.type != 'MESH':
            continue
        if name.startswith('Casa_Sul'):
            rot = math.pi
        elif name.startswith('Casa_Lateral_L'):
            rot = math.pi / 2
        elif name.startswith('Casa_Lateral_O'):
            rot = -math.pi / 2
        else:
            rot = 0.0
        bake_palette(obj)
        proto = freeze(obj, rot)
        shade_height(proto)
        proto.name = 'kit_' + name
        proto['tris'] = tri_count(proto)
        proto['roof_y'] = proto['size'][1]
        kit['houses'].append(proto)
    # Bar (corner boteco) without the interior and the heavy neon sign.
    bar_parts = ['Bar_Terreo_Turquesa', 'Bar_Sobrado_Reboco', 'Bar_Telhado', 'Bar_Janelas_e_Flores', 'Porta_Bar',
                 'Janela_Balcao', 'Placa_Fachada', 'Janela_Garrafas_1', 'Janela_Garrafas_2', 'Janela_Garrafas_Lateral',
                 'Lanterna_Bar_1', 'Lanterna_Bar_2', 'Lanterna_Bar_3', 'Cesto_Flores_1', 'Cesto_Flores_2', 'Cesto_Flores_3',
                 'Ombrelone_1', 'Ombrelone_2', 'Ombrelone_3']
    parts = []
    for part in bar_parts:
        src = bpy.data.objects.get(part)
        if not src:
            continue
        dup = src.copy()
        dup.data = src.data.copy()
        dup.parent = None
        KIT.objects.link(dup)
        dup.data.transform(src.matrix_world)
        dup.matrix_world = Matrix.Identity(4)
        overrides = {'Parede_Turquesa_Frente': hexlin('#6f9a93'), 'Parede_Turquesa_Lado': hexlin('#628a84')}
        bake_palette(dup, overrides=overrides)
        parts.append(dup)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    bar = bpy.context.view_layer.objects.active
    proto = freeze(bar)
    shade_height(proto)
    bpy.data.objects.remove(bar)
    decimate(proto, .22)
    proto.name = 'kit_boteco'
    proto['tris'] = tri_count(proto)
    proto['roof_y'] = proto['size'][1]
    kit['boteco'] = proto
    # Street furniture from the team kit (already modelled at the origin).
    for name in ['Poste_Rua', 'Semaforo', 'Poste_Fiacao', 'Lixeira_Rua', 'Bicicleta', 'Floreira_Concreto',
                 'Mesa_Bar', 'Cadeira_Dobravel', 'Ombrelone', 'Cesto_Flores_Pendurado']:
        src = bpy.data.objects[name]
        insulators = []
        if name == 'Poste_Fiacao':
            m = src.data
            insulators = [list(p.center) for p in m.polygons
                          if m.materials[p.material_index] and m.materials[p.material_index].name.startswith('Isolador')]
        bake_palette(src)
        proto = src.copy()
        proto.data = src.data.copy()
        proto.parent = None
        KIT.objects.link(proto)
        proto.data.transform(Matrix.Translation(-src.matrix_world.translation) @ src.matrix_world)
        proto.matrix_world = Matrix.Identity(4)
        co = np.array([v.co for v in proto.data.vertices])
        mn, mx = co.min(axis=0), co.max(axis=0)
        proto['size'] = [float(mx[0] - mn[0]), float(mx[2] - mn[2]), float(mx[1] - mn[1])]
        if insulators:
            # Cluster the insulator faces into tops (x, height) in the kit frame.
            pts = sorted(insulators, key=lambda c: c[0])
            groups = []
            for c in pts:
                if groups and abs(groups[-1][-1][0] - c[0]) < .15 and abs(groups[-1][-1][2] - c[2]) < .3:
                    groups[-1].append(c)
                else:
                    groups.append([c])
            kit['insulators'] = [[float(sum(c[0] for c in g) / len(g)), float(max(c[2] for c in g))] for g in groups]
        if name == 'Floreira_Concreto':
            decimate(proto, .25)
        proto.name = 'kit_' + name
        if name == 'Poste_Fiacao':
            proto['instance_key'] = 'pole_wire'
        elif name == 'Poste_Rua':
            proto['instance_key'] = 'pole_lamp'
        elif name == 'Lixeira_Rua':
            proto['instance_key'] = 'bin'
        proto['tris'] = tri_count(proto)
        kit['props'][name] = proto
    # Kenney apartment blocks, two palette variants each.
    kenney = SRC / 'kenney-commercial'
    apartments = ['building-a', 'building-b', 'building-c', 'building-d', 'building-e', 'building-f', 'building-g',
                  'building-h', 'building-i', 'building-j', 'building-k', 'building-l', 'building-m', 'building-n']
    accents = [hexlin('#6c7a4a'), hexlin('#8a5a6e'), hexlin('#4f7a74'), hexlin('#b0623e')]
    for i, name in enumerate(apartments):
        for v in range(2):
            facade = FACADES[(i * 3 + v * 5) % len(FACADES)]
            proto = proto_from_glb(kenney / f'{name}.glb', scale=7.0,
                                   recolor=classify_kenney(facade, accents[(i + v) % len(accents)]))
            shade_height(proto, floor=.72, span=4)
            proto.name = f'kit_{name}_{v}'
            proto['tris'] = tri_count(proto)
            proto['flat_roof'] = 1
            proto['roof_y'] = compute_roof_y(proto)
            kit['kenney'].append(proto)
            print(f"  roof {proto.name}: size {proto['size'][1]:.2f} roof_y {proto['roof_y']:.2f}")
    for name in ['building-skyscraper-a', 'building-skyscraper-b', 'building-skyscraper-c', 'building-skyscraper-d',
                 'building-skyscraper-e', 'low-detail-building-a', 'low-detail-building-b', 'low-detail-building-c',
                 'low-detail-building-d', 'low-detail-building-e', 'low-detail-building-f', 'low-detail-building-g',
                 'low-detail-building-h', 'low-detail-building-wide-a', 'low-detail-building-wide-b']:
        facade = FACADES[len(kit['skyline']) * 5 % len(FACADES)]
        proto = proto_from_glb(kenney / f'{name}.glb', scale=8.0, recolor=classify_kenney(facade, accents[0]))
        proto.name = 'kit_' + name
        proto['tris'] = tri_count(proto)
        ry = compute_roof_y(proto)
        proto['roof_y'] = ry
        if name.startswith('low-detail') and ry >= proto['size'][1] - .8:
            proto['flat_roof'] = 1
        kit['skyline'].append(proto)
    kit['low_detail'] = [p for p in kit['skyline'] if p.name.startswith('kit_low-detail')]
    kit['towers'] = [p for p in kit['skyline'] if not p.name.startswith('kit_low-detail')]
    kit['awning'] = proto_from_glb(kenney / 'detail-awning-wide.glb', scale=7.0,
                                   recolor=classify_kenney(FACADES[0], hexlin('#8a5a6e')))
    # Trees and planting (CC0, 3dassets.dev / Quaternius). Decimated before
    # instancing: repeated hundreds of times, so keep each copy light.
    oak = proto_from_glb(SOURCED / 'green-canopy-tree.glb', target=('z', 6.2))
    ipe = proto_from_glb(SOURCED / 'pink-flowering-tree.glb', target=('z', 5.6))
    palm = proto_from_glb(SRC / 'poly/DsrrAYmucG.glb', target=('z', 7.5))
    decimate(palm, .3)
    for p in (oak, ipe, palm):
        # Centre the canopy on the origin (trunk pivot) so instancing bounds and
        # collision footprints match the visible geometry in every rotation.
        dd = p['size'][2]
        p.data.transform(Matrix.Translation(Vector((0, -dd / 2, 0))))
        shade_height(p, floor=.7, span=2)
    oak.name, oak['instance_key'] = 'tree_oak', 'tree_oak'
    ipe.name, ipe['instance_key'] = 'tree_ipe', 'tree_ipe'
    palm.name, palm['instance_key'] = 'tree_palm', 'tree_palm'
    for p in (oak, ipe, palm):
        p['tris'] = tri_count(p)
        p['roof_y'] = p['size'][1]
        p['centered'] = 1
    kit['trees'] = [oak, oak, ipe, palm]
    kit['tree_protos'] = {'tree_oak': oak, 'tree_ipe': ipe, 'tree_palm': palm}
    kit['props']['bush'] = proto_from_glb(SOURCED / 'bush.glb', scale=1.0)
    kit['props']['hedge'] = proto_from_glb(SOURCED / 'hedge.glb', scale=1.0)
    kit['props']['flowers'] = proto_from_glb(SOURCED / 'flower-patch.glb', scale=.8)
    kit['props']['kiosk'] = proto_from_glb(SOURCED / 'kiosk.glb', scale=1.0)
    teal, glass = hexlin('#3f5f60'), hexlin('#9fb5b2')
    kit['props']['bus_stop'] = proto_from_glb(SRC / 'poly/OWczicNWhO.glb', target=('x', 3.6),
                                              overrides={'BlueBusStop': teal, 'LightBlue_BusStop': glass})
    kit['props']['bus_sign'] = proto_from_glb(SRC / 'poly/ECdbKwxoLa.glb', target=('z', 2.6),
                                              overrides={'Orang': hexlin('#b0623e')})
    kit['props']['bench'] = proto_from_glb(SRC / 'poly/dOSjmdmKaxi.glb', target=('y', 1.8))
    for k in ('bush', 'hedge', 'flowers', 'kiosk', 'bus_stop', 'bus_sign', 'bench'):
        kit['props'][k]['tris'] = tri_count(kit['props'][k])
    # Procedural low-rise houses that infill frontage gaps, back lots and
    # alleys. Heavy detail (sills, shutters, parapets) stays cheap per house.
    styles = ['hip', 'gable', 'flat']
    widths = [1.8, 2.0, 2.2, 2.4, 2.6, 2.8, 3.1, 3.4, 3.8, 4.2, 4.6, 5.0, 5.5, 6.0, 6.5, 7.0]
    for wi, w in enumerate(widths):
        for v in range(2):
            if w <= 2.4:
                style = 'flat' if v == 0 else 'hip'
                h = 2.95 + proto_rng.random() * .45 if v == 0 else 3.5 + proto_rng.random() * .4
                depth = 4.6 + proto_rng.random() * .8 if v == 0 else 5.1 + proto_rng.random() * .7
            elif v == 0:
                style = styles[(wi + 1) % 3]
                h = 3.55 + proto_rng.random() * .55
                depth = 5.0 + proto_rng.random() * 1.1
            else:
                style = styles[(wi + 2) % 3]
                h = 5.7 + proto_rng.random() * 1.35
                depth = 6.25 + proto_rng.random() * 1.1
            facade = WALL_TONES[proto_rng.randrange(len(WALL_TONES))]
            roof_col = ROOF_TONES[proto_rng.randrange(len(ROOF_TONES))]
            trim = TRIMS[proto_rng.randrange(len(TRIMS))]
            door_col = DOORS[proto_rng.randrange(len(DOORS))]
            accent = DOORS[(proto_rng.randrange(len(DOORS)) + 2) % len(DOORS)]
            name = f'small_{wi}_{v}'
            p = make_small_house(name, w, h, depth, style, facade, roof_col, trim, door_col, accent, proto_rng)
            p['style'] = style
            kit['small_houses'].append(p)
    for p in kit['houses']:
        p['family'] = 'team'
    for p in kit['kenney']:
        p['family'] = 'kenney'
    for p in kit['small_houses']:
        p['family'] = 'small'
    for p in kit['skyline']:
        p['family'] = 'sky'
    make_instance_props(kit)
    kit['instance_protos'] = {
        'tree_oak': kit['tree_protos']['tree_oak'],
        'tree_ipe': kit['tree_protos']['tree_ipe'],
        'tree_palm': kit['tree_protos']['tree_palm'],
        'pole_wire': kit['props']['Poste_Fiacao'],
        'pole_lamp': kit['props']['Poste_Rua'],
        'bin': kit['props']['Lixeira_Rua'],
        'water_tank': kit['props']['water_tank'],
        'ac_unit': kit['props']['ac_unit'],
        'antenna': kit['props']['antenna'],
        'car': kit['props']['car_parked'],
    }
    # Exact local geometry footprint (game x,z) for collision bounds/checks.
    for key, obj in kit['instance_protos'].items():
        co = np.array([v.co for v in obj.data.vertices], dtype=np.float32)
        if len(co):
            mn, mx = co.min(axis=0), co.max(axis=0)
            obj['fb'] = [float(mn[0]), float(-mx[1]), float(mx[0]), float(-mn[1])]
    return kit


# ---------------------------------------------------------------- placement

PLACED = []     # objects to merge
BOUNDS = []     # footprints for clearance / gameplay
SCENE_COL = None


def yaw_for(fx, fz):
    """Blender Z rotation that turns a kit front (game +Z) toward (fx, fz)."""
    return math.atan2(fx, fz)


def footprint(proto, x, z, face, scale=1.0):
    w, h, d = proto['size']
    fx, fz = face
    if 'fb' in proto:
        bx0, bz0, bx1, bz1 = proto['fb']
        lxs, lzs = (bx0, bx1), (bz0, bz1)
    elif proto.get('centered'):
        lxs, lzs = (-w / 2, w / 2), (-d / 2, d / 2)
    else:
        lxs, lzs = (-w / 2, w / 2), (0, -d)
    xs, zs = [], []
    for lx in lxs:
        for lz in lzs:
            xs.append(x + (lx * fz + lz * fx) * scale)
            zs.append(z + (-lx * fx + lz * fz) * scale)
    return min(xs), min(zs), max(xs), max(zs)


def place(proto, x, y, z, face=(0, 1), scale=1.0, kind='prop', tag=None):
    n = math.hypot(*face) or 1
    face = (face[0] / n, face[1] / n)
    obj = proto.copy()
    SCENE_COL.objects.link(obj)
    obj.matrix_world = Matrix.Translation(B(x, y, z)) @ Matrix.Rotation(yaw_for(*face), 4, 'Z') @ Matrix.Scale(scale, 4)
    PLACED.append(obj)
    h = proto['size'][1]
    x0, z0, x1, z1 = footprint(proto, x, z, face, scale)
    BOUNDS.append({'kind': kind, 'tag': tag or proto.name, 'min': [round(x0, 2), round(y, 2), round(z0, 2)],
                   'max': [round(x1, 2), round(y + h * scale, 2), round(z1, 2)]})
    return obj


def overlaps(x0, z0, x1, z1, kinds=('building', 'tree', 'reserved')):
    for b in BOUNDS:
        if b['kind'] not in kinds:
            continue
        if x0 < b['max'][0] and x1 > b['min'][0] and z0 < b['max'][2] and z1 > b['min'][2]:
            return True
    return False


# ---------------------------------------------------------------- density helpers

INSTANCES = {}          # prototype key -> [[x, y, z, yaw, scale, r, g, b], ...]
CHUNK_BUILDERS = {}     # (chunk_x, chunk_z) -> Builder for merged extras (walls, paving)
ROUTE_SAMPLES = []
_anchor_file = OUT / 'city-anchors.json'
if _anchor_file.exists():
    try:
        for _a in json.loads(_anchor_file.read_text()).get('anchors', []):
            if _a.get('id') == 'opening.flight_route':
                ROUTE_SAMPLES = [tuple(p) for p in _a.get('samples', [])]
    except Exception:
        ROUTE_SAMPLES = []

CAR_TINTS = [hexlin(h) for h in ('#4f7a7a', '#d9ccb0', '#6b4a5e', '#a3a7a8', '#6f7448',
                                 '#a85245', '#c99a45', '#3f5f60', '#8a5a6e', '#7b7f86')]
TRUNKS = []             # (x, z) of placed trees, so yard trees can stand closer than canopies


def chunk_builder(x, z):
    key = (math.floor(x / CHUNK), math.floor(z / CHUNK))
    b = CHUNK_BUILDERS.get(key)
    if b is None:
        b = Builder(f'extras_{key[0]}_{key[1]}')
        CHUNK_BUILDERS[key] = b
    return b


def local_to_world(x, z, yaw, lx, lz):
    c, s = math.cos(yaw), math.sin(yaw)
    return x + lx * c + lz * s, z - lx * s + lz * c


def route_box_distance(x0, z0, x1, z1, y0, y1):
    if not ROUTE_SAMPLES:
        return 1e9
    best = 1e9
    for p in ROUTE_SAMPLES:
        dx = x0 - p[0] if p[0] < x0 else (p[0] - x1 if p[0] > x1 else 0.0)
        dy = y0 - p[1] if p[1] < y0 else (p[1] - y1 if p[1] > y1 else 0.0)
        dz = z0 - p[2] if p[2] < z0 else (p[2] - z1 if p[2] > z1 else 0.0)
        d = math.sqrt(dx * dx + dy * dy + dz * dz)
        if d < best:
            best = d
    return best


def route_clear(x0, z0, x1, z1, y0, y1, margin=1.15):
    return route_box_distance(x0, z0, x1, z1, y0, y1) >= margin


def place_instance(key, x, y, z, face=(0, 1), scale=1.0, kind='prop', tag=None,
                   tint=(1.0, 1.0, 1.0), bounds=True, route_margin=1.15):
    proto = KIT_REF['instance_protos'][key]
    n = math.hypot(*face) or 1
    face = (face[0] / n, face[1] / n)
    yaw = yaw_for(*face)
    h = proto['size'][1]
    x0, z0, x1, z1 = footprint(proto, x, z, face, scale)
    if route_margin is not None and not route_clear(x0, z0, x1, z1, y, y + h * scale, route_margin):
        return None
    if key == 'car':
        # Ground-level cars never sit inside a building, wall, tree or lot reservation.
        if overlaps(x0 + .04, z0 + .04, x1 - .04, z1 - .04,
                    ('building', 'reserved', 'street', 'wall', 'car', 'tree', 'prop', 'skyline')):
            return None
    INSTANCES.setdefault(key, []).append([
        round(x, 3), round(y, 3), round(z, 3), round(yaw, 4), round(scale, 3),
        round(tint[0], 3), round(tint[1], 3), round(tint[2], 3)])
    if bounds:
        BOUNDS.append({'kind': kind, 'tag': tag or proto.name, 'min': [round(x0, 2), round(y, 2), round(z0, 2)],
                       'max': [round(x1, 2), round(y + h * scale, 2), round(z1, 2)]})
    return {'x': x, 'y': y, 'z': z, 'yaw': yaw, 'face': face, 'scale': scale}


def add_wall(x0, z0, x1, z1, height=1.9, thickness=.14, color=None, cap=None, tag='muro', check=True, base_y=None):
    """Low wall (muro) between two points in game x,z, merged into its 48 m chunk."""
    if abs(x1 - x0) >= abs(z1 - z0):
        bx0, bx1 = sorted((x0, x1))
        zc = (z0 + z1) / 2
        bz0, bz1 = zc - thickness / 2, zc + thickness / 2
    else:
        bz0, bz1 = sorted((z0, z1))
        xc = (x0 + x1) / 2
        bx0, bx1 = xc - thickness / 2, xc + thickness / 2
    if bx1 - bx0 < .06 or bz1 - bz0 < .06:
        return False
    g = LV['ground'] if base_y is None else base_y
    if check:
        if overlaps(bx0 + .015, bz0 + .015, bx1 - .015, bz1 - .015,
                    ('building', 'wall', 'reserved', 'street', 'tree', 'car', 'skyline', 'prop', 'roof', 'plant')):
            return False
        if not route_clear(bx0, bz0, bx1, bz1, g, g + height + .05, 1.12):
            return False
    color = color or WALL_CAPS[RNG.randrange(len(WALL_CAPS))]
    cap = cap or TRIMS[RNG.randrange(len(TRIMS))]
    b = chunk_builder((bx0 + bx1) / 2, (bz0 + bz1) / 2)
    b.box((bx0, g - .025, bz0), (bx1, g + height, bz1), color)
    # Cap volume overlaps the wall top (no coplanar stacked faces).
    b.box((bx0 - .02, g + height - .14, bz0 - .02), (bx1 + .02, g + height + .045, bz1 + .02), cap)
    BOUNDS.append({'kind': 'wall', 'tag': tag,
                   'min': [round(bx0 - .02, 2), round(g, 2), round(bz0 - .02, 2)],
                   'max': [round(bx1 + .02, 2), round(g + height + .045, 2), round(bz1 + .02, 2)]})
    return True


def add_paving(x0, z0, x1, z1, color=None, check=True):
    """Concrete/paver slab 18 mm above the lot surface (no coplanar ground)."""
    if x1 - x0 < .5 or z1 - z0 < .5:
        return False
    if check and overlaps(x0 + .02, z0 + .02, x1 - .02, z1 - .02,
                          ('building', 'reserved', 'street', 'wall')):
        return False
    g = LV['ground']
    b = chunk_builder((x0 + x1) / 2, (z0 + z1) / 2)
    b.box((x0, g - .02, z0), (x1, g + .018, z1), color or ALLEY_PAVE)
    return True


def add_shed(x, z, w=2.7, d=2.9, h=2.45, face=(0, 1)):
    """Small backyard outbuilding/edícula, axis-aligned, merged into a chunk."""
    n = math.hypot(*face) or 1
    fx, fz = face[0] / n, face[1] / n
    x0, z0, x1, z1 = footprint({'size': [w, h, d]}, x, z, face)
    if overlaps(x0 - .14, z0 - .14, x1 + .14, z1 + .14,
                ('building', 'wall', 'reserved', 'street', 'tree', 'car', 'prop', 'plant', 'skyline')):
        return False
    if not route_clear(x0 - .14, z0 - .14, x1 + .14, z1 + .14, LV['ground'], LV['ground'] + h + .25, 1.12):
        return False
    g = LV['ground']
    wall = WALL_TONES[RNG.randrange(len(WALL_TONES))]
    trim = TRIMS[RNG.randrange(len(TRIMS))]
    roof = ROOF_TONES[RNG.randrange(len(ROOF_TONES))]
    b = chunk_builder(x, z)
    b.box((x0, g - .02, z0), (x1, g + h, z1), wall)
    # Slightly wider roof slab, overlapping the wall top (no coplanar faces).
    b.box((x0 - .12, g + h - .1, z0 - .12), (x1 + .12, g + h + .16, z1 + .12), roof)
    # Front door panel on whichever face points along `face`.
    door = DOORS[RNG.randrange(len(DOORS))]
    if abs(fx) >= abs(fz):
        if fx > 0:
            b.box((x1 - .01, g + .02, z - .45), (x1 + .04, g + 2.0, z + .45), door)
        else:
            b.box((x0 - .04, g + .02, z - .45), (x0 + .01, g + 2.0, z + .45), door)
    else:
        if fz > 0:
            b.box((x - .45, g + .02, z1 - .01), (x + .45, g + 2.0, z1 + .04), door)
        else:
            b.box((x - .45, g + .02, z0 - .04), (x + .45, g + 2.0, z0 + .01), door)
    BOUNDS.append({'kind': 'building', 'tag': 'shed', 'min': [round(x0 - .12, 2), round(g, 2), round(z0 - .12, 2)],
                   'max': [round(x1 + .12, 2), round(g + h + .16, 2), round(z1 + .12, 2)]})
    return True


def add_roof_equipment(proto, x, y, z, face, scale=1.0):
    if not proto.get('flat_roof'):
        return
    rw = proto['size'][0] * scale
    rd = proto['size'][2] * scale
    if min(rw, rd) < 2.15 or proto['size'][1] * scale > 46:
        return
    n = math.hypot(*face) or 1
    fx, fz = face[0] / n, face[1] / n
    yaw = yaw_for(fx, fz)
    top = y + proto.get('roof_y', proto['size'][1]) * scale
    margin = min(1.05, min(rw, rd) * .29)
    used = []

    def put(key, lx, lz, eq_scale, sink=.055):
        eq = KIT_REF['instance_protos'][key]
        ew, eh, ed = eq['size']
        rad = max(ew, ed) * eq_scale * .5
        for ux, uz, ur in used:
            if math.hypot(lx - ux, lz - uz) < ur + rad + .05:
                return False
        cz_local = (eq['fb'][1] + eq['fb'][3]) / 2 if 'fb' in eq else -ed / 2
        dx_local = (eq['fb'][0] + eq['fb'][2]) / 2 if 'fb' in eq else 0.0
        ox, oz = lx - dx_local * eq_scale, lz - cz_local * eq_scale
        wx, wz = local_to_world(x, z, yaw, ox, oz)
        ff = (math.sin(yaw), math.cos(yaw))
        res = place_instance(key, wx, top - sink, wz, ff, eq_scale, kind='roof', tag=key)
        if res is None:
            return False
        used.append((lx, lz, rad))
        return True

    corners = [(-rw / 2 + margin, -rd + margin), (rw / 2 - margin, -rd + margin),
               (-rw / 2 + margin, -margin), (rw / 2 - margin, -margin)]
    RNG.shuffle(corners)
    # Caixas d'água: almost every flat roof has one or two.
    tank_chance = .82 if rw * rd >= 18 else .48
    if RNG.random() < tank_chance:
        for lx, lz in corners:
            if put('water_tank', lx, lz, RNG.uniform(.82, 1.0)):
                break
        if rw * rd > 42 and RNG.random() < .28:
            for lx, lz in corners:
                if put('water_tank', lx, lz, RNG.uniform(.78, .95)):
                    break
    # Ar-condicionado units near the roof edges.
    if min(rw, rd) >= 2.7:
        ac_n = 1 + (1 if rw * rd > 34 and RNG.random() < .5 else 0)
        am = min(.62, min(rw, rd) * .22)
        ac_spots = [(-rw / 2 + am, -rd + am), (rw / 2 - am, -rd + am),
                    (-rw / 2 + am, -am), (rw / 2 - am, -am),
                    (0.0, -rd + am), (0.0, -am)]
        RNG.shuffle(ac_spots)
        for lx, lz in ac_spots:
            if ac_n <= 0:
                break
            if put('ac_unit', lx, lz, RNG.uniform(.85, 1.08), sink=.05):
                ac_n -= 1
    # Antennas: a slim skyline accent on many roofs.
    if proto['size'][1] * scale > 6.5 and RNG.random() < .34:
        for lx, lz in corners:
            if put('antenna', lx, lz, RNG.uniform(.8, 1.05), sink=.05):
                break


def place_building(proto, x, y, z, face=(0, 1), scale=1.0, kind='building', tag=None,
                   equip=True, equip_chance=1.0, route_margin=1.15):
    n = math.hypot(*face) or 1
    face = (face[0] / n, face[1] / n)
    h = proto['size'][1] * scale + (1.9 if equip and proto.get('flat_roof') else 0.0)
    x0, z0, x1, z1 = footprint(proto, x, z, face, scale)
    if route_margin is not None and not route_clear(x0, z0, x1, z1, y, y + h, route_margin):
        return None
    obj = place(proto, x, y, z, face, scale, kind=kind, tag=tag)
    if equip and proto.get('flat_roof') and RNG.random() < equip_chance:
        add_roof_equipment(proto, x, y, z, face, scale)
    return obj


TREE_BLOCKERS = ('building', 'wall', 'reserved', 'street', 'tree', 'pole', 'lamp', 'car', 'prop', 'roof', 'plant', 'skyline')


def tree_fits(proto, x, z, face, scale, margin=.2, blockers=TREE_BLOCKERS, y=None):
    x0, z0, x1, z1 = footprint(proto, x, z, face, scale)
    if overlaps(x0 - margin, z0 - margin, x1 + margin, z1 + margin, blockers):
        return False
    gy = LV['ground'] if y is None else y
    h = proto['size'][1] * scale
    return route_clear(x0, z0, x1, z1, gy, gy + h, 1.15)


def place_tree_fit(x, z, faces, scales, proto=None, y=None, margin=.2,
                   blockers=TREE_BLOCKERS, kind='tree', tag=None):
    """Place a tree only where its full rotated canopy footprint is clear."""
    proto = proto or RNG.choice(KIT_REF['trees'])
    key = proto['instance_key']
    for face in faces:
        n = math.hypot(*face) or 1
        face = (face[0] / n, face[1] / n)
        for sc in scales:
            if not tree_fits(proto, x, z, face, sc, margin, blockers, y):
                continue
            bright = RNG.uniform(.88, 1.0)
            gy = LV['ground'] if y is None else y
            res = place_instance(key, x, gy, z, face, sc, kind=kind, tag=tag or key,
                                 tint=(bright, bright, bright))
            if res is not None:
                TRUNKS.append((x, z))
                return res
    return None


def place_tree_at(x, z, scale=1.0, y=None, kind='tree', proto=None, check_trunks=False):
    """Back-compat wrapper with a collision-checked footprint."""
    return place_tree_fit(x, z, ((0, 1), (1, 0)), (scale, scale * .82, scale * .68),
                          proto=proto, y=y, kind=kind)


def place_centered_prop(key, cx, cz, face=(0, 1), scale=1.0, y=None, kind='prop', tag=None,
                        blockers=None, margin=.06, tint=(1.0, 1.0, 1.0), route_margin=1.15):
    """Place a front-anchored instanced prop so its footprint centre sits on cx,cz."""
    proto = KIT_REF['instance_protos'][key]
    w, h, d = proto['size']
    n = math.hypot(*face) or 1
    fx, fz = face[0] / n, face[1] / n
    if 'fb' in proto:
        cz_local = (proto['fb'][1] + proto['fb'][3]) / 2
    else:
        cz_local = -d / 2
    off = -cz_local * scale
    ox, oz = cx + fx * off, cz + fz * off
    x0, z0, x1, z1 = footprint(proto, ox, oz, (fx, fz), scale)
    gy = LV['ground'] if y is None else y
    if blockers and overlaps(x0 - margin, z0 - margin, x1 + margin, z1 + margin, blockers):
        return None
    if route_margin is not None and not route_clear(x0, z0, x1, z1, gy, gy + h * scale, route_margin):
        return None
    return place_instance(key, ox, gy, oz, (fx, fz), scale, kind=kind, tag=tag or key,
                          tint=tint, route_margin=route_margin)


def place_prop_fit(proto, cx, cz, face=(0, 1), scale=1.0, y=None, kind='street', tag=None,
                   blockers=('building', 'wall', 'reserved', 'street', 'pole', 'lamp', 'tree', 'car',
                             'prop', 'plant', 'skyline'), margin=.05, route_margin=1.1):
    """Place a merged prop with its footprint centred on cx,cz, only if clear."""
    n = math.hypot(*face) or 1
    fx, fz = face[0] / n, face[1] / n
    if 'fb' in proto:
        cz_local = (proto['fb'][1] + proto['fb'][3]) / 2
    else:
        cz_local = -proto['size'][2] / 2
    off = -cz_local * scale
    ox, oz = cx + fx * off, cz + fz * off
    x0, z0, x1, z1 = footprint(proto, ox, oz, (fx, fz), scale)
    gy = LV['ground'] if y is None else y
    if overlaps(x0 - margin, z0 - margin, x1 + margin, z1 + margin, blockers):
        return None
    if route_margin is not None and not route_clear(x0, z0, x1, z1, gy, gy + proto['size'][1] * scale, route_margin):
        return None
    return place(proto, ox, gy, oz, (fx, fz), scale, kind=kind, tag=tag)


def place_car_at(x, z, face, y=None):
    tint = CAR_TINTS[RNG.randrange(len(CAR_TINTS))]
    return place_instance('car', x, LV['ground'] if y is None else y, z, face, 1.0,
                          kind='car', tag='parked_car', tint=tint)


# ---------------------------------------------------------------- streets

NODES = {k: tuple(v) for k, v in ROADS['nodes'].items()}


def street_edges():
    for street in ROADS['streets']:
        path = street['path']
        for a, b in zip(path, path[1:]):
            yield street, NODES[a], NODES[b]


def x_lines():
    return sorted({NODES[n][0] for s in ROADS['streets'] for n in s['path']
                   if NODES[s['path'][0]][0] == NODES[s['path'][-1]][0]})


def street_lines():
    vertical, horizontal = {}, {}
    for street in ROADS['streets']:
        a, b = NODES[street['path'][0]], NODES[street['path'][-1]]
        if a[0] == b[0]:
            vertical[a[0]] = street
        else:
            horizontal[a[1]] = street
    return vertical, horizontal


def build_streets():
    vertical, horizontal = street_lines()
    asphalt = Builder('streets_asphalt')
    paint = Builder('streets_marks')
    road_y, walk_y = LV['road'], LV['sidewalk']
    curb = hexlin('#b5ab98')
    yellow = hexlin('#c9a14a')
    white = hexlin('#e7e0d2')
    # Asphalt: one strip per street along its full length (intersections overlap).
    for x, s in vertical.items():
        hw = s['width'] / 2
        z0, z1 = BMIN[1], BMAX[1]
        asphalt.ground(x - hw, z0, x + hw, z1, road_y, (1, 1, 1), 3, uv_scale=6)
    for z, s in horizontal.items():
        hw = s['width'] / 2
        x0, x1 = BMIN[0], BMAX[0]
        # Skip the portions already covered by vertical streets to avoid z-fight.
        cuts = sorted([(x - vertical[x]['width'] / 2, x + vertical[x]['width'] / 2) for x in vertical])
        start = x0
        for c0, c1 in cuts:
            asphalt.ground(start, z - hw, c0, z + hw, road_y, (1, 1, 1), 3, uv_scale=6)
            start = c1
        asphalt.ground(start, z - hw, x1, z + hw, road_y, (1, 1, 1), 3, uv_scale=6)
    # Blocks: rectangles between street edges; sidewalks ring the street sides.
    xs = sorted(vertical)
    zs = sorted(horizontal)
    x_edges = [(BMIN[0], None)] + [(x, vertical[x]) for x in xs] + [(BMAX[0], None)]
    z_edges = [(BMIN[1], None)] + [(z, horizontal[z]) for z in zs] + [(BMAX[1], None)]
    blocks = []
    walk = Builder('streets_sidewalk')
    lots = Builder('streets_lots')
    for (xa, sa), (xb, sb) in zip(x_edges, x_edges[1:]):
        for (za, ta), (zb, tb) in zip(z_edges, z_edges[1:]):
            bx0 = xa + (sa['width'] / 2 if sa else 0)
            bx1 = xb - (sb['width'] / 2 if sb else 0)
            bz0 = za + (ta['width'] / 2 if ta else 0)
            bz1 = zb - (tb['width'] / 2 if tb else 0)
            sides = {'-x': bool(sa), '+x': bool(sb), '-z': bool(ta), '+z': bool(tb)}
            ix0 = bx0 + (SIDEWALK if sides['-x'] else 0)
            ix1 = bx1 - (SIDEWALK if sides['+x'] else 0)
            iz0 = bz0 + (SIDEWALK if sides['-z'] else 0)
            iz1 = bz1 - (SIDEWALK if sides['+z'] else 0)
            # Sidewalk strips (top + curb face) on each street side.
            if sides['-z']:
                walk.box((bx0, road_y, bz0), (bx1, walk_y, iz0), PAVE, 4, uv_scale=1.6)
            if sides['+z']:
                walk.box((bx0, road_y, iz1), (bx1, walk_y, bz1), PAVE, 4, uv_scale=1.6)
            if sides['-x']:
                walk.box((bx0, road_y, iz0), (ix0, walk_y, iz1), PAVE, 4, uv_scale=1.6)
            if sides['+x']:
                walk.box((ix1, road_y, iz0), (bx1, walk_y, iz1), PAVE, 4, uv_scale=1.6)
            # Curb edge strips (cream granite meio-fio).
            for side, active in sides.items():
                if not active:
                    continue
                if side == '-z':
                    paint.box((bx0, road_y, bz0 - .02), (bx1, walk_y + .005, bz0 + .14), curb)
                if side == '+z':
                    paint.box((bx0, road_y, bz1 - .14), (bx1, walk_y + .005, bz1 + .02), curb)
                if side == '-x':
                    paint.box((bx0 - .02, road_y, bz0), (bx0 + .14, walk_y + .005, bz1), curb)
                if side == '+x':
                    paint.box((bx1 - .14, road_y, bz0), (bx1 + .02, walk_y + .005, bz1), curb)
            # The lot surface itself, a step below the sidewalk (the global
            # grass plane sits under the asphalt so it never hides the roads).
            lots.box((ix0, road_y - .03, iz0), (ix1, LV['ground'], iz1), LOT, 0)
            blocks.append({'outer': (bx0, bz0, bx1, bz1), 'inner': (ix0, iz0, ix1, iz1), 'sides': sides})
    # Lane markings: dashed yellow centre line, zebra crossings at junctions.
    mark_y = road_y + .006
    for x, s in vertical.items():
        hw_cross = max(t['width'] for t in horizontal.values()) / 2 + SIDEWALK + 1.2
        z = BMIN[1]
        while z < BMAX[1]:
            near = any(abs(z - zz) < hw_cross for zz in horizontal) or any(abs(z + 2 - zz) < hw_cross for zz in horizontal)
            if not near:
                paint.ground(x - .07, z, x + .07, z + 2.2, mark_y, yellow)
            z += 4.4
    for z, s in horizontal.items():
        hw_cross = max(t['width'] for t in vertical.values()) / 2 + SIDEWALK + 1.2
        x = BMIN[0]
        while x < BMAX[0]:
            near = any(abs(x - xx) < hw_cross for xx in vertical) or any(abs(x + 2 - xx) < hw_cross for xx in vertical)
            if not near:
                paint.ground(x, z - .07, x + 2.2, z + .07, mark_y, yellow)
            x += 4.4
    for x, s in vertical.items():
        for z, t in horizontal.items():
            hwv, hwh = s['width'] / 2, t['width'] / 2
            # Crossings across the vertical street (north and south of the junction).
            for sign in (-1, 1):
                zc = z + sign * (hwh + 1.6)
                for i in range(int(s['width'] / .9)):
                    xa = x - hwv + .25 + i * .9
                    paint.ground(xa, zc - 1.2, xa + .5, zc + 1.2, mark_y, white)
                xc = x + sign * (hwv + 1.6)
                for i in range(int(t['width'] / .9)):
                    za = z - hwh + .25 + i * .9
                    paint.ground(xc - 1.2, za, xc + 1.2, za + .5, mark_y, white)
    for b in (asphalt, walk, paint, lots):
        PLACED.append(b.finish(SCENE_COL))
    return blocks, vertical, horizontal


# ---------------------------------------------------------------- player's house

def build_player_house():
    W = WINDOW
    op, wall, sill = W['opening'], W['wall'], W['sill']
    room = W['room']
    g0 = LV['ground']
    out = wall['outer']                     # 3.475: room wall outer face
    face = sill['facade']                   # facade skin outer face
    rx0, rx1 = room['min'][0], room['max'][0]
    rz0 = room['min'][2]
    side = .16                              # shell clearance past the room walls
    sx0, sx1 = rx0 - side - .16, rx1 + side + .16      # outer faces of shell walls
    sz0 = rz0 - side - .16
    eave = room['max'][1] + .15             # 3.05
    annex_x1 = -.52                         # right face of the garage annex
    annex_x0 = -12.1
    annex_front = 5.95
    lot_x1 = ROADS['player']['lot']['max'][0]
    wall_c = hexlin('#b49aa8')              # dusty mauve render
    trim = hexlin('#efe3cd')
    socle = hexlin('#5b4651')
    shutter = hexlin('#5d6b3f')             # olive venezianas
    frame_c = hexlin('#6b5440')
    granite = hexlin('#a89f94')
    tile, tile_dark = hexlin('#a4583b'), hexlin('#7c3f2c')
    cream = hexlin('#e3d3b4')
    h = Builder('player_house')
    # Front facade around the window (from the annex to the right corner).
    fx0, fx1 = annex_x1, sx1
    h.box((fx0, g0, out), (op['xMin'], eave, face), wall_c)
    h.box((op['xMax'], g0, out), (fx1, eave, face), wall_c)
    h.box((op['xMin'], g0, out), (op['xMax'], op['yMin'] - .002, face), wall_c)
    h.box((op['xMin'], op['yMax'], out), (op['xMax'], eave, face), wall_c)
    # Side and back walls (outside the room's own walls).
    h.box((rx1 + side, g0, sz0), (sx1, eave, face), wall_c)
    h.box((sx0, g0, sz0), (rx0 - side, eave, out + .001), wall_c)
    h.box((sx0, g0, sz0), (sx1, eave, rz0 - side), wall_c)
    # Socle band and cornice.
    h.box((fx0 - .01, g0, face - .01), (fx1 + .02, .38, face + .02), socle)
    h.box((rx1 + side - .02, g0, sz0 - .02), (sx1 + .02, .38, face + .02), socle)
    h.box((fx0 - .01, eave - .2, face - .02), (fx1 + .04, eave, face + .05), trim)
    # Window: wooden frame, exterior granite sill (the bird's landing surface).
    fw = .07
    h.box((op['xMin'] - fw, op['yMin'], out), (op['xMin'], op['yMax'] + fw, face + .03), frame_c)
    h.box((op['xMax'], op['yMin'], out), (op['xMax'] + fw, op['yMax'] + fw, face + .03), frame_c)
    h.box((op['xMin'] - fw, op['yMax'], out), (op['xMax'] + fw, op['yMax'] + fw, face + .03), frame_c)
    h.box((op['xMin'] - .12, op['yMax'] + fw, face), (op['xMax'] + .12, op['yMax'] + fw + .1, face + .06), trim)
    h.box(tuple(sill['min']), tuple(sill['max']), granite, top=hexlin('#b8afa4'))
    # Open venezianas: left leaf folded flat on the facade, right leaf ajar.
    leaf_w = (op['xMax'] - op['xMin']) / 2
    leaf_h = op['yMax'] - op['yMin']
    lx1 = op['xMin'] - fw - .02
    h.box((lx1 - leaf_w, op['yMin'], face + .005), (lx1, op['yMax'], face + .045), shutter)
    for i in range(9):
        y = op['yMin'] + .08 + i * (leaf_h - .16) / 8
        h.box((lx1 - leaf_w + .05, y, face + .045), (lx1 - .05, y + .035, face + .06), hexlin('#4d5935'))
    hinge = (op['xMax'] + fw + .02, face + .03)
    alpha = math.radians(118)
    dx, dz = -math.cos(alpha), math.sin(alpha)
    h.obox((hinge[0] + dx * leaf_w / 2, (op['yMin'] + op['yMax']) / 2, hinge[1] + dz * leaf_w / 2),
           (leaf_w, leaf_h, .04), math.atan2(-dz, dx), shutter)
    # Hip roof in clay tiles with eaves.
    over = .32
    x0, x1, z0, z1 = sx0 - over, sx1 + over, sz0 - over, face + over + .05
    rise = .36 * min(x1 - x0, z1 - z0) / 2
    ridge_y = eave + rise
    half = (x1 - x0) / 2
    rz_a, rz_b = z0 + half, z1 - half
    xc = (x0 + x1) / 2
    ey = eave - .04
    h.face([(x0, ey, z1), (x1, ey, z1), (xc, ridge_y, rz_b)], tile)
    h.face([(x1, ey, z0), (x0, ey, z0), (xc, ridge_y, rz_a)], tile)
    h.face([(x1, ey, z1), (x1, ey, z0), (xc, ridge_y, rz_a), (xc, ridge_y, rz_b)], tile)
    h.face([(x0, ey, z0), (x0, ey, z1), (xc, ridge_y, rz_b), (xc, ridge_y, rz_a)], tile)
    h.face([(x0, ey - .001, z0), (x1, ey - .001, z0), (x1, ey - .001, z1), (x0, ey - .001, z1)], trim)  # soffit
    h.segment((xc, ridge_y + .03, rz_a), (xc, ridge_y + .03, rz_b), .07, tile_dark)
    for (ax, az) in ((x0, z0), (x1, z0), (x1, z1), (x0, z1)):
        h.segment((ax, ey + .03, az), (xc, ridge_y + .03, rz_a if az == z0 else rz_b), .05, tile_dark)
    # Tile courses: thin ridges across each slope so the roof reads as telhas.
    for i in range(1, 7):
        t = i / 7
        ya = ey + (ridge_y - ey) * t
        h.segment((x0 + half * t, ya + .015, z1 - half * t), (x1 - half * t, ya + .015, z1 - half * t), .018, tile_dark)
        h.segment((x0 + half * t, ya + .015, z0 + half * t), (x1 - half * t, ya + .015, z0 + half * t), .018, tile_dark)
    # Garage annex over the basement corridor (flat slab roof, platibanda).
    annex_wall = cream
    h.box((annex_x0, g0, annex_front - .15), (annex_x1, 2.85, annex_front), annex_wall)       # front
    h.box((annex_x0, g0, out - .07), (annex_x0 + .15, 2.85, annex_front), annex_wall)          # left end
    h.box((annex_x1 - .14, g0, out), (annex_x1, 2.85, annex_front), annex_wall)                 # right end
    h.box((annex_x0, g0, out - .07), (sx0, 2.85, out + .08), annex_wall)                       # back (past the house)
    h.box((annex_x0 - .05, 2.68, out - .1), (annex_x1 + .05, 2.86, annex_front + .05), hexlin('#9c958b'))
    h.box((annex_x0 - .05, 2.86, annex_front - .1), (annex_x1 + .05, 3.15, annex_front + .05), annex_wall)
    h.box((annex_x0 - .05, 2.86, out - .1), (annex_x0 + .1, 3.15, annex_front + .05), annex_wall)
    h.box((annex_x0 - .02, g0, annex_front - .01), (annex_x1 + .02, .32, annex_front + .03), socle)
    # Roll-up garage door, a wooden front door and a barred window.
    door = hexlin('#6f7576')
    h.box((-9.6, g0, annex_front), (-6.6, 2.35, annex_front + .05), door)
    for i in range(14):
        y = g0 + .12 + i * .16
        h.box((-9.6, y, annex_front + .05), (-6.6, y + .03, annex_front + .07), hexlin('#5a6062'))
    h.box((-3.3, g0, annex_front), (-2.35, 2.15, annex_front + .06), hexlin('#6a4b36'))
    h.box((-3.42, 2.15, annex_front), (-2.23, 2.25, annex_front + .08), trim)
    h.box((-5.4, 1.1, annex_front), (-4.2, 1.95, annex_front + .03), hexlin('#2c3437'))
    for i in range(7):
        x = -5.35 + i * .18
        h.box((x, 1.1, annex_front + .03), (x + .03, 1.95, annex_front + .06), hexlin('#2a2a2c'))
    # Front garden, low muro with gradil and a gate (the bird clears it easily).
    lawn = hexlin('#7b8a52')
    h.ground(annex_x1, face, lot_x1, annex_front + .1, g0 + .01, lawn)
    h.box((annex_x1, g0, annex_front), (lot_x1, .85, annex_front + .15), cream)
    h.box((annex_x1, .85, annex_front - .01), (lot_x1, .9, annex_front + .16), trim)
    rail = hexlin('#3b3335')
    x = annex_x1 + .1
    while x < lot_x1 - .1:
        if not (2.85 < x < 3.85):
            h.box((x, .9, annex_front + .05), (x + .025, 1.55, annex_front + .075), rail)
        x += .14
    h.box((annex_x1, 1.53, annex_front + .045), (lot_x1, 1.57, annex_front + .08), rail)
    h.box((2.85, g0, annex_front + .02), (3.85, 1.45, annex_front + .06), hexlin('#4a3d40'))
    h.box((lot_x1 - .15, g0, sz0 - 4), (lot_x1, 1.9, annex_front + .15), cream)            # side muro
    h.ground(sx1, sz0 - 4, lot_x1 - .15, face, g0 + .008, hexlin('#9a9184'))                 # side passage
    obj = h.finish(SCENE_COL)
    obj['size'] = [0, 0, 0]
    PLACED.append(obj)
    BOUNDS.append({'kind': 'building', 'tag': 'player_house', 'min': [round(sx0 - over, 2), g0, round(sz0 - over, 2)],
                   'max': [round(sx1 + over, 2), round(ridge_y + .1, 2), round(face + .05, 2)]})
    BOUNDS.append({'kind': 'building', 'tag': 'player_annex', 'min': [annex_x0, g0, out - .1],
                   'max': [annex_x1, 3.15, annex_front + .05]})
    BOUNDS.append({'kind': 'wall', 'tag': 'player_muro', 'min': [annex_x1, g0, annex_front], 'max': [lot_x1, 1.57, annex_front + .16]})
    BOUNDS.append({'kind': 'sill', 'tag': 'player_window_sill', 'min': sill['min'], 'max': sill['max']})
    BOUNDS.append({'kind': 'reserved', 'tag': 'player_lot', 'min': [ROADS['player']['lot']['min'][0], g0, ROADS['player']['lot']['min'][1]],
                   'max': [lot_x1, 4, annex_front]})
    # Garden planting in front of the window wall (low, off the bird's path).
    place(KIT_REF['props']['flowers'], 0.0, g0, 5.2, (0, 1), kind='plant')
    place(KIT_REF['props']['bush'], 4.0, g0, 4.6, (0, 1), .8, kind='plant')
    place(KIT_REF['props']['bush'], -.05, g0, 4.2, (0, 1), .7, kind='plant')
    return {'ridge': ridge_y, 'eave': eave, 'face': face}


# ---------------------------------------------------------------- blocks

KIT_REF = None


def gap_span(a, b, axis, lo, hi):
    ax, az = a
    bx, bz = b
    length = math.hypot(bx - ax, bz - az)
    ux, uz = (bx - ax) / length, (bz - az) / length
    if axis == 'x':
        if abs(ux) < 1e-6:
            return None
        s0, s1 = (lo - ax) / ux, (hi - ax) / ux
    else:
        if abs(uz) < 1e-6:
            return None
        s0, s1 = (lo - az) / uz, (hi - az) / uz
    s0, s1 = sorted((s0, s1))
    s0, s1 = max(0.0, s0), min(length, s1)
    if s1 - s0 < 1.5:
        return None
    return (s0, s1)


def frontage_wall(a, b, face, s, w):
    ax, az = a
    bx, bz = b
    length = math.hypot(bx - ax, bz - az)
    ux, uz = (bx - ax) / length, (bz - az) / length
    fx, fz = face
    th = .16
    p0x, p0z = ax + ux * s - fx * th / 2, az + uz * s - fz * th / 2
    p1x, p1z = ax + ux * (s + w) - fx * th / 2, az + uz * (s + w) - fz * th / 2
    return add_wall(p0x, p0z, p1x, p1z, RNG.uniform(1.9, 2.15), th,
                    WALL_CAPS[RNG.randrange(len(WALL_CAPS))], TRIMS[RNG.randrange(len(TRIMS))], tag='frontage_wall')


def fill_frontage(a, b, face, depth, pool_houses, avenue=False, gaps=(), window_calm=False):
    """Line a block side from a to b (game x,z) with attached buildings facing `face`.

    Leaves a 4 cm seam between neighbours (no coplanar faces) and closes
    leftovers with garages/walls so there is no open gap along the street wall.
    """
    ax, az = a
    bx, bz = b
    length = math.hypot(bx - ax, bz - az)
    if length < .8:
        return
    ux, uz = (bx - ax) / length, (bz - az) / length
    n = math.hypot(*face) or 1
    face = (face[0] / n, face[1] / n)
    gaps = sorted([g for g in gaps if g and g[1] > 0 and g[0] < length])
    s = 0.0
    while s < length - .08:
        # Snap past any alley gap.
        moved = True
        while moved:
            moved = False
            for g0, g1 in gaps:
                if g0 - .04 <= s < g1:
                    s = g1 + .04
                    moved = True
                    break
        if s >= length - .08:
            break
        remaining = length - s
        next_gap = None
        for g0, g1 in gaps:
            if g0 > s:
                next_gap = (g0, g1)
                remaining = min(remaining, g0 - s)
                break
        if remaining < .42:
            if next_gap:
                s = next_gap[1] + .04
                continue
            break
        # Collect fitting, free candidate placements at this cursor.
        feasible = []
        for p in KIT_REF['small_houses'] + pool_houses + KIT_REF['kenney']:
            w, h, d = p['size']
            if w > remaining + 1e-4 or d > depth + 1e-4:
                continue
            cx, cz = ax + ux * (s + w / 2), az + uz * (s + w / 2)
            calm = window_calm and abs(face[0]) < .1 and abs(az - 18) < .25 and -14.5 <= cx <= 6.5
            if calm and (p.get('family') == 'kenney' or h > 10.6):
                continue
            x0, z0, x1, z1 = footprint(p, cx, cz, face)
            if overlaps(x0 + .025, z0 + .025, x1 - .025, z1 - .025,
                        ('building', 'reserved', 'street', 'wall', 'tree', 'car')):
                continue
            hh = h + (1.9 if p.get('flat_roof') else 0.0)
            if not route_clear(x0, z0, x1, z1, LV['ground'], LV['ground'] + hh, 1.15):
                continue
            feasible.append((p, cx, cz, w, h, d))
        placed = False
        if feasible:
            # Weighted family choice gives a mixed, believable street wall.
            r = RNG.random()
            if avenue and r < .42:
                pref = 'kenney'
            elif (not avenue) and r < .07:
                pref = 'kenney'
            elif r < .58:
                pref = 'team'
            else:
                pref = 'small'
            pool = [c for c in feasible if c[0].get('family') == pref]
            if not pool:
                pool = feasible
            RNG.shuffle(pool)
            for p, cx, cz, w, h, d in pool:
                obj = place_building(p, cx, LV['ground'], cz, face, kind='building')
                if obj is not None:
                    s += w + .04
                    placed = True
                    break
        if placed:
            continue
        # No building fits: close the sliver with a frontage wall/gate, or
        # creep forward past an obstacle (e.g. the boteco placed by hand).
        w = min(remaining, RNG.choice((1.1, 1.5, 1.9)))
        if w >= .55 and frontage_wall(a, b, face, s, w):
            s += w + .03
        else:
            s += min(.28, max(.08, remaining))
            if remaining <= .08:
                break


def pave_strip(x0, z0, x1, z1, color=None, step=4.5):
    """Paving slab split into small cells so obstacles/reserved lots skip holes."""
    if x1 - x0 <= .25 or z1 - z0 <= .25:
        return
    if x1 - x0 >= z1 - z0:
        n = max(1, int(math.ceil((x1 - x0) / step)))
        for i in range(n):
            a = x0 + (x1 - x0) * i / n
            b = x0 + (x1 - x0) * (i + 1) / n
            add_paving(a, z0, b, z1, color)
    else:
        n = max(1, int(math.ceil((z1 - z0) / step)))
        for i in range(n):
            a = z0 + (z1 - z0) * i / n
            b = z0 + (z1 - z0) * (i + 1) / n
            add_paving(x0, a, x1, b, color)


def spot_free(x, z, r=.5, kinds=('building', 'wall', 'reserved', 'street', 'tree', 'car', 'prop', 'roof')):
    return not overlaps(x - r, z - r, x + r, z + r, kinds)


def place_interior_row(x_start, x_end, z_front, face_sign, depth_limit):
    """Fill an interior row of back houses/courtyards facing an alley."""
    face = (0, 1) if face_sign > 0 else (0, -1)
    team = [p for p in KIT_REF['houses']
            if p.get('tris', 9999) <= 950 and p['size'][2] <= depth_limit + 1e-3]
    small = [p for p in KIT_REF['small_houses'] if p['size'][2] <= depth_limit + 1e-3]
    placed_houses = []
    cursor = x_start
    while cursor < x_end - 1.72:
        remaining = x_end - cursor
        want_court = remaining >= 3.0 and RNG.random() < .25
        if want_court:
            lot_w = min(remaining, RNG.choice((3.2, 3.8, 4.4, 5.0, 5.6)))
            if lot_w < 2.8:
                want_court = False
        if want_court:
            is_drive = RNG.random() < .44
            if is_drive and depth_limit >= 4.6:
                depth = RNG.uniform(4.65, min(5.6, depth_limit))
            else:
                is_drive = False
                depth = RNG.uniform(3.4, min(5.2, max(3.5, depth_limit)))
            x0, x1 = cursor + .03, cursor + lot_w - .03
            if face_sign > 0:
                lz0, lz1 = z_front - depth, z_front
            else:
                lz0, lz1 = z_front, z_front + depth
            if (x1 - x0 > 2.1 and lz1 - lz0 > 2.4 and
                    not overlaps(x0 + .02, lz0 + .02, x1 - .02, lz1 - .02,
                                 ('building', 'reserved', 'street', 'wall', 'tree', 'car'))):
                if is_drive:
                    pave_color = PAVE_TONES[RNG.randrange(len(PAVE_TONES))]
                    add_paving(x0 + .12, lz0 + .16, x1 - .12, lz1 - .16, pave_color)
                    cx = (x0 + x1) / 2
                    oz = z_front - .28 if face_sign > 0 else z_front + .28
                    place_car_at(cx, oz, face)
                    if x1 - x0 >= 2.9:
                        for wx in (x0 + .08, x1 - .08):
                            add_wall(wx, min(lz0, lz1) + .18, wx, max(lz0, lz1) - .18,
                                     RNG.uniform(1.3, 1.7), .11,
                                     WALL_CAPS[RNG.randrange(len(WALL_CAPS))], tag='driveway_wall')
                else:
                    col = WALL_CAPS[RNG.randrange(len(WALL_CAPS))]
                    gate_col = DOORS[RNG.randrange(len(DOORS))]
                    side_h = RNG.uniform(1.65, 1.95)
                    xa, xb = x0 + .09, x1 - .09
                    za, zb = min(lz0, lz1) + .09, max(lz0, lz1) - .09
                    if zb - za > .9 and xb - xa > .8:
                        add_wall(xa, za, xa, zb, side_h, .13, col, tag='courtyard_wall')
                        add_wall(xb, za, xb, zb, side_h, .13, col, tag='courtyard_wall')
                        back_z = za if face_sign > 0 else zb
                        front_z = zb if face_sign > 0 else za
                        add_wall(xa, back_z, xb, back_z, side_h, .13, col, tag='courtyard_wall')
                        add_wall(xa, front_z, xb, front_z, 1.34, .14, col, gate_col, tag='courtyard_gate')
                    add_paving(x0 + .36, lz0 + .36, x1 - .36, lz1 - .36,
                               PAVE_TONES[RNG.randrange(len(PAVE_TONES))])
                    if RNG.random() < .72 and lz1 - lz0 >= 3.1 and lot_w >= 3.2:
                        tx = (x0 + x1) / 2
                        tz = (lz0 + lz1) / 2
                        place_tree_fit(tx, tz, ((1, 0), (0, 1)), (.52, .46, .40, .34),
                                       margin=.12, blockers=('building', 'wall', 'reserved', 'street', 'tree', 'car', 'prop', 'plant'))
                    elif RNG.random() < .5:
                        tx = x0 + .68
                        tz = (lz0 + lz1) / 2
                        place_centered_prop('water_tank', tx, tz, (0, 1), .84,
                                            blockers=('building', 'wall', 'reserved', 'street', 'tree', 'car', 'prop', 'plant'),
                                            margin=.06, tag='ground_tank')
                    if RNG.random() < .45 and x1 - x0 > 3.2:
                        hx = (x0 + x1) / 2
                        hz = (lz0 + lz1) / 2 + (lz1 - lz0) * .25 * (1 if face_sign > 0 else -1)
                        hedge = KIT_REF['props']['hedge']
                        hw, hh, hd = hedge['size']
                        hox, hoz = hx, hz + hd / 2
                        hx0, hz0, hx1, hz1 = footprint(hedge, hox, hoz, (0, 1))
                        if not overlaps(hx0 - .05, hz0 - .05, hx1 + .05, hz1 + .05,
                                        ('building', 'wall', 'reserved', 'street', 'tree', 'car', 'prop', 'plant')):
                            place(hedge, hox, LV['ground'], hoz, (0, 1), 1.0, kind='plant', tag='hedge')
                cursor += lot_w + .04
                continue
            else:
                cursor += min(lot_w, 1.1)
                continue
        # House lot: evaluate all fitting protos, pick a weighted free one.
        feasible = []
        for p in small + team:
            w, h, d = p['size']
            if w > remaining + 1e-4:
                continue
            cx = cursor + w / 2
            x0, z0, x1, z1 = footprint(p, cx, z_front, face)
            if overlaps(x0 + .02, z0 + .02, x1 - .02, z1 - .02,
                        ('building', 'reserved', 'street', 'wall', 'tree', 'car')):
                continue
            hh = h + (1.9 if p.get('flat_roof') else 0.0)
            if not route_clear(x0, z0, x1, z1, LV['ground'], LV['ground'] + hh, 1.15):
                continue
            feasible.append((p, cx, w, d))
        if feasible:
            r = RNG.random()
            if remaining < 5.0:
                pref = [c for c in feasible if c[0].get('family') == 'small']
            elif r < .48:
                pref = [c for c in feasible if c[0].get('family') == 'team']
            else:
                pref = [c for c in feasible if c[0].get('family') == 'small']
            pool = pref or feasible
            RNG.shuffle(pool)
            done = False
            for p, cx, w, d in pool:
                obj = place_building(p, cx, LV['ground'], z_front, face, kind='building')
                if obj is not None:
                    x0, z0, x1, z1 = footprint(p, cx, z_front, face)
                    placed_houses.append((x0, x1, z0, z1, face_sign))
                    cursor += w + .04
                    done = True
                    break
            if done:
                continue
        # Blocked/too narrow: creep or close with a small yard wall.
        if remaining < 1.8:
            break
        cursor += min(.9, max(.25, remaining))
    return placed_houses


def scatter_yard(blk, houses):
    """Backyard trees, sheds, walls, paving in the free pockets of a block."""
    ix0, iz0, ix1, iz1 = blk['inner']
    counts = {'tree': 12, 'shed': 3, 'tank': 2, 'pave': 6, 'car': 2}
    step = 3.7
    nx = max(1, int((ix1 - ix0) / step))
    nz = max(1, int((iz1 - iz0) / step))
    pts = []
    for i in range(nx):
        for j in range(nz):
            x = ix0 + (i + .5) * (ix1 - ix0) / nx + RNG.uniform(-.85, .85)
            z = iz0 + (j + .5) * (iz1 - iz0) / nz + RNG.uniform(-.85, .85)
            if not (ix0 + .9 < x < ix1 - .9 and iz0 + .9 < z < iz1 - .9):
                continue
            if excluded(x, z, 1.8):
                continue
            pts.append((x, z))
    RNG.shuffle(pts)
    for x, z in pts:
        if spot_free(x, z, .45, ('building', 'wall', 'reserved', 'street', 'car', 'prop', 'roof', 'plant')):
            r = RNG.random()
            if counts['tree'] > 0 and r < .34:
                if place_tree_fit(x, z, ((0, 1), (1, 0), (.7, .7), (-.7, .7)),
                                  (.72, .62, .54, .46, .40), margin=.18) is not None:
                    counts['tree'] -= 1
                continue
            if counts['shed'] > 0 and r < .43:
                face = RNG.choice(((0, 1), (0, -1), (1, 0), (-1, 0)))
                w, d = RNG.uniform(2.0, 2.9), RNG.uniform(2.0, 2.8)
                if add_shed(x, z, w, d, RNG.uniform(2.2, 2.55), face):
                    counts['shed'] -= 1
                continue
            if counts['tank'] > 0 and r < .49:
                if place_centered_prop('water_tank', x, z, (0, 1), RNG.uniform(.8, .95),
                                       blockers=('building', 'wall', 'reserved', 'street', 'tree', 'car', 'prop', 'plant'),
                                       margin=.06, tag='ground_tank') is not None:
                    counts['tank'] -= 1
                continue
            if counts['pave'] > 0 and r < .57:
                if add_paving(x - 1.25, z - 1.05, x + 1.25, z + 1.05,
                              PAVE_TONES[RNG.randrange(len(PAVE_TONES))]):
                    counts['pave'] -= 1
                continue
        if counts['car'] > 0 and spot_free(x, z, .45, ('building', 'wall', 'reserved', 'street', 'car', 'prop', 'roof', 'plant')):
            r = RNG.random()
            # A parked car needs ~4.4 x 2.1 m clear; try both axis directions.
            for face in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                fx, fz = face
                x0 = x - 2.1 * abs(fx) - 1.0 * abs(fz)
                x1 = x + 2.1 * abs(fx) + 1.0 * abs(fz)
                z0 = z - 2.1 * abs(fz) - 1.0 * abs(fx)
                z1 = z + 2.1 * abs(fz) + 1.0 * abs(fx)
                if overlaps(x0, z0, x1, z1, ('building', 'reserved', 'street', 'wall', 'tree', 'car', 'prop')):
                    continue
                ox = x + (2.0 * fx)
                oz = z + (2.0 * fz)
                if place_car_at(ox, oz, face) is not None:
                    counts['car'] -= 1
                    break


def build_blocks(blocks):
    houses = KIT_REF['houses']
    vertical, horizontal = street_lines()
    player = ROADS['player']['lot']
    avenue_x = [x for x, s in vertical.items() if s['id'] == 'avenida-brasil']

    def faces_avenue(ix, side):
        if side == '+x':
            return any(abs(ix - (x - vertical[x]['width'] / 2 - SIDEWALK)) < 1.0 for x in avenue_x)
        if side == '-x':
            return any(abs(ix - (x + vertical[x]['width'] / 2 + SIDEWALK)) < 1.0 for x in avenue_x)
        return False

    for blk in blocks:
        ix0, iz0, ix1, iz1 = blk['inner']
        sides = blk['sides']
        bw, bd = ix1 - ix0, iz1 - iz0
        if bw < 5 or bd < 5:
            continue
        # Corner apartments flush with both street lines.
        cs = 7.0
        ext = {}
        for cx, fxs in ((ix0, '-x'), (ix1, '+x')):
            for cz, fzs in ((iz0, '-z'), (iz1, '+z')):
                if not (sides[fxs] and sides[fzs]):
                    continue
                face = (0, -1) if fzs == '-z' else (0, 1)
                fits = [p for p in KIT_REF['kenney']
                        if p['size'][0] <= cs - .05 and p['size'][2] <= cs - .05]
                RNG.shuffle(fits)
                got = None
                for p in fits:
                    w, h, d = p['size']
                    px = cx + (w / 2 if fxs == '-x' else -w / 2)
                    if place_building(p, px, LV['ground'], cz, face, kind='building', tag='corner') is not None:
                        got = (w, d)
                        break
                ext[(fxs, fzs)] = got or (0, 0)
        # Interior core after frontage depth budget.
        both_x = sides['-x'] and sides['+x']
        both_z = sides['-z'] and sides['+z']
        fl_x = min(9.9, bw / 2 - 1.5) if both_x else min(9.9, bw - 1.5)
        fl_z = min(9.9, bd / 2 - 1.5) if both_z else min(9.9, bd - 1.5)
        fl_x = max(3.6, fl_x)
        fl_z = max(3.6, fl_z)
        core = (ix0 + (fl_x if sides['-x'] else .15), iz0 + (fl_z if sides['-z'] else .15),
                ix1 - (fl_x if sides['+x'] else .15), iz1 - (fl_z if sides['+z'] else .15))
        core_d = core[3] - core[1]
        zc = (core[1] + core[3]) / 2
        two_row = core_d >= 14.0
        gap_side = None
        if two_row:
            opts = [sd for sd in ('-x', '+x') if sides[sd]]
            if opts:
                gap_side = RNG.choice(opts)

        def zside_range(sig):
            wlo = ext.get(('-x', sig + 'z'), (0, 0))[0] if sides['-x'] else 0
            whi = ext.get(('+x', sig + 'z'), (0, 0))[0] if sides['+x'] else 0
            return ix0 + wlo + .04, ix1 - whi - .04

        def xside_range(sig):
            dlo = ext.get((sig + 'x', '-z'), (0, 0))[1] if sides['-z'] else 0
            dhi = ext.get((sig + 'x', '+z'), (0, 0))[1] if sides['+z'] else 0
            return iz0 + dlo + .04, iz1 - dhi - .04

        if sides['+z']:
            xa, xb = zside_range('+')
            if xb - xa > 1.0:
                segments = [(xa, xb)]
                if abs(iz1 - player['max'][1]) < .6 and ix0 < 0 < ix1:
                    segments = [(xa, player['min'][0] - .1), (player['max'][0] + .1, xb)]
                for sa, sb in segments:
                    if sb - sa > .8:
                        fill_frontage((sa, iz1), (sb, iz1), (0, 1), fl_z, houses)
        if sides['-z']:
            xa, xb = zside_range('-')
            if xb - xa > 1.0:
                fill_frontage((xb, iz0), (xa, iz0), (0, -1), fl_z, houses,
                              window_calm=abs(iz0 - 18) < .35)
        if sides['+x']:
            za, zb = xside_range('+')
            if zb - za > 1.0:
                gaps = []
                if gap_side == '+x':
                    g = gap_span((ix1, zb), (ix1, za), 'z', zc - 1.5, zc + 1.5)
                    if g:
                        gaps.append(g)
                fill_frontage((ix1, zb), (ix1, za), (1, 0), fl_x, houses,
                              avenue=faces_avenue(ix1, '+x'), gaps=gaps)
        if sides['-x']:
            za, zb = xside_range('-')
            if zb - za > 1.0:
                gaps = []
                if gap_side == '-x':
                    g = gap_span((ix0, za), (ix0, zb), 'z', zc - 1.5, zc + 1.5)
                    if g:
                        gaps.append(g)
                fill_frontage((ix0, za), (ix0, zb), (-1, 0), fl_x, houses,
                              avenue=faces_avenue(ix0, '-x'), gaps=gaps)
        # Outer (city-boundary) sides get a continuous inward-facing row.
        for side, active in sides.items():
            if active:
                continue
            build_edge(blk, side)
        # Interior: back lots around a central alley (two rows) or one row.
        cx0, cz0, cx1, cz1 = core
        if cx1 - cx0 > 3.6 and cz1 - cz0 > 3.2:
            row_houses = []
            if two_row:
                half = 1.5
                depth_limit = core_d / 2 - half - .35
                row_houses += place_interior_row(cx0 + .45, cx1 - .45, zc - half, +1, depth_limit)
                row_houses += place_interior_row(cx0 + .45, cx1 - .45, zc + half, -1, depth_limit)
                pave_strip(cx0 + .35, zc - 1.42, cx1 - .35, zc + 1.42, ALLEY_PAVE)
                if gap_side == '+x':
                    pave_strip(cx1 - .02, zc - 1.42, ix1 - .1, zc + 1.42, ALLEY_PAVE)
                elif gap_side == '-x':
                    pave_strip(ix0 + .1, zc - 1.42, cx0 + .02, zc + 1.42, ALLEY_PAVE)
            else:
                depth_limit = max(3.8, (cz1 - cz0) - .85)
                row_houses += place_interior_row(cx0 + .45, cx1 - .45, cz0 + .45, -1, depth_limit)
                pave_strip(cx0 + .2, cz0 - .55, cx1 - .2, cz0 + .3, ALLEY_PAVE)
            # Side yard walls extending behind interior houses (quintais).
            for hx0, hx1, hz0, hz1, fs in row_houses:
                r = RNG.random()
                if r < .62:
                    back_z = hz0 - .09 if fs > 0 else hz1 + .09
                    dirz = -1 if fs > 0 else 1
                    length_w = RNG.uniform(1.2, 2.5)
                    xs = [hx0 + .08, hx1 - .08] if r < .28 else [RNG.choice((hx0 + .08, hx1 - .08))]
                    for xw in xs:
                        add_wall(xw, back_z, xw, back_z + dirz * length_w,
                                 RNG.uniform(1.5, 1.85), .11,
                                 WALL_CAPS[RNG.randrange(len(WALL_CAPS))], tag='yard_wall')
            scatter_yard(blk, row_houses)
        else:
            scatter_yard(blk, [])


def build_edge(blk, side):
    """Continuous inward-facing street wall along a city-boundary block side."""
    ix0, iz0, ix1, iz1 = blk['inner']
    if side == '-x':
        a, b, face = (ix0, iz0), (ix0, iz1), (1, 0)
    elif side == '+x':
        a, b, face = (ix1, iz1), (ix1, iz0), (-1, 0)
    elif side == '-z':
        a, b, face = (ix0, iz0), (ix1, iz0), (0, 1)
    else:
        a, b, face = (ix1, iz1), (ix0, iz1), (0, -1)
    ax, az = a
    bx, bz = b
    ground_y = LV['road'] - .04
    length = math.hypot(bx - ax, bz - az)
    if length < 2:
        return
    ux, uz = (bx - ax) / length, (bz - az) / length
    s = 0.0
    low = KIT_REF['low_detail']
    towers = KIT_REF['towers']
    kenney = KIT_REF['kenney']
    team = [p for p in KIT_REF['houses'] if p.get('tris', 9999) <= 950]
    small = KIT_REF['small_houses']
    while s < length - .6:
        remaining = length - s
        variants = []
        for p in low:
            for sc in (.95, 1.25, 1.55):
                variants.append(('low', p, sc, p['size'][0] * sc, p['size'][1] * sc, p['size'][2] * sc))
        for p in team:
            variants.append(('team', p, 1.0, *p['size']))
        for p in small:
            variants.append(('small', p, 1.0, *p['size']))
        for p in kenney:
            for sc in (.95, 1.1):
                variants.append(('kenney', p, sc, p['size'][0] * sc, p['size'][1] * sc, p['size'][2] * sc))
        for p in towers:
            for sc in (.9, 1.05):
                variants.append(('tower', p, sc, p['size'][0] * sc, p['size'][1] * sc, p['size'][2] * sc))
        feasible = []
        for fam, p, sc, w, h, d in variants:
            if w > remaining + 1e-4:
                continue
            cx, cz = ax + ux * (s + w / 2), az + uz * (s + w / 2)
            # Route clearance check against the scaled footprint/height.
            yaw = yaw_for(*face)
            xs, zs = [], []
            for lx in (-w / 2, w / 2):
                for lz in (0, -d):
                    xs.append(cx + lx * face[1] + lz * face[0])
                    zs.append(cz - lx * face[0] + lz * face[1])
            x0, z0, x1, z1 = min(xs), min(zs), max(xs), max(zs)
            if overlaps(x0 + .025, z0 + .025, x1 - .025, z1 - .025,
                        ('building', 'reserved', 'street', 'wall', 'tree', 'car', 'skyline')):
                continue
            hh = h + (1.9 if p.get('flat_roof') else 0.0)
            if not route_clear(x0, z0, x1, z1, ground_y, ground_y + hh, 1.2):
                continue
            feasible.append((fam, p, sc, w, h, d, cx, cz))
        placed = False
        if feasible:
            r = RNG.random()
            if r < .44:
                pref = 'low'
            elif r < .66:
                pref = 'team'
            elif r < .84:
                pref = 'small'
            elif r < .94:
                pref = 'kenney'
            else:
                pref = 'tower'
            pool = [c for c in feasible if c[0] == pref]
            if not pool:
                pool = feasible
            RNG.shuffle(pool)
            for fam, p, sc, w, h, d, cx, cz in pool:
                obj = place_building(p, cx, ground_y, cz, face, scale=sc, kind='skyline',
                                     tag='edge_row', equip=True, equip_chance=.55)
                if obj is not None:
                    s += w + .04
                    placed = True
                    break
        if not placed:
            w = min(remaining, .9)
            if w > .5:
                fx, fz = face
                th = .2
                p0x, p0z = ax + ux * s - fx * th / 2, az + uz * s - fz * th / 2
                p1x, p1z = ax + ux * (s + w) - fx * th / 2, az + uz * (s + w) - fz * th / 2
                if add_wall(p0x, p0z, p1x, p1z, 2.3, th,
                            WALL_CAPS[RNG.randrange(len(WALL_CAPS))],
                            TRIMS[RNG.randrange(len(TRIMS))], tag='edge_wall', base_y=ground_y):
                    s += w + .03
                    continue
            s += .3


# ---------------------------------------------------------------- furniture

EXCLUDE = [
    # The bird's descent from Rua das Acácias to the bedroom window.
    (-4.0, 3.0, 17.0, 13.0),
    # The clear view straight out of the bedroom window across Rua das Acácias
    # to the opposite frontage: keep tall street furniture/trees out of it.
    (-9.0, 13.0, 11.0, 19.0),
]


def excluded(x, z, r=0):
    return any(x0 - r < x < x1 + r and z0 - r < z < z1 + r for x0, z0, x1, z1 in EXCLUDE)


def build_furniture(vertical, horizontal):
    wires = Builder('street_wires')
    props = KIT_REF['props']
    walk_y = LV['sidewalk']
    pole_tops = []

    def along(street_axis, fixed, lo, hi, side_sign, width, kind):
        """Yield positions on a sidewalk band along a street."""
        offset = width / 2 + (.55 if kind == 'pole' else .62 if kind == 'lamp' else .72)
        pos = fixed + side_sign * offset
        step = {'pole': 17.0, 'lamp': 23.0, 'tree': 13.0}[kind]
        t = lo + RNG.uniform(2, step)
        while t < hi:
            yield (t, pos) if street_axis == 'x' else (pos, t)
            t += step + RNG.uniform(-1.5, 1.5)

    crossings_x = sorted(vertical)
    crossings_z = sorted(horizontal)

    def furnish(axis, fixed, street):
        width = street['width']
        lo, hi = (BMIN[0], BMAX[0]) if axis == 'x' else (BMIN[1], BMAX[1])
        cross = crossings_x if axis == 'x' else crossings_z
        cross_w = [(vertical if axis == 'x' else horizontal)[c]['width'] for c in cross]

        def on_road(t):
            return any(abs(t - c) < w / 2 + SIDEWALK + 1.0 for c, w in zip(cross, cross_w))
        # Utility poles with wires on one side, lamps on the other.
        side = -1 if axis == 'x' else 1
        run = []
        for x, z in along(axis, fixed, lo + 3, hi - 3, side, width, 'pole'):
            t = x if axis == 'x' else z
            if on_road(t) or excluded(x, z):
                if run:
                    pole_tops.append(run)
                run = []
                continue
            # Kit cross-arm runs along local x; turn it across the street.
            arm_face = (1, 0) if axis == 'x' else (0, 1)
            pole_proto = KIT_REF['instance_protos']['pole_wire']
            px0, pz0, px1, pz1 = footprint(pole_proto, x, z, arm_face, 1.0)
            if overlaps(px0 - .06, pz0 - .06, px1 + .06, pz1 + .06,
                        ('building', 'wall', 'reserved', 'street', 'pole', 'lamp', 'tree', 'car',
                         'prop', 'plant', 'skyline')):
                if run:
                    pole_tops.append(run)
                run = []
                continue
            res = place_instance('pole_wire', x, walk_y, z, arm_face, 1.0, kind='pole')
            if res is None:
                if run:
                    pole_tops.append(run)
                run = []
                continue
            run.append((x, z, axis, side))
        if run:
            pole_tops.append(run)
        for x, z in along(axis, fixed, lo + 3, hi - 3, -side, width, 'lamp'):
            t = x if axis == 'x' else z
            if on_road(t) or excluded(x, z, 1):
                continue
            face = (0, side) if axis == 'x' else (side, 0)
            lamp_proto = KIT_REF['instance_protos']['pole_lamp']
            lx0, lz0, lx1, lz1 = footprint(lamp_proto, x, z, face, 1.0)
            if overlaps(lx0 - .06, lz0 - .06, lx1 + .06, lz1 + .06,
                        ('building', 'wall', 'reserved', 'street', 'pole', 'lamp', 'tree', 'car',
                         'prop', 'plant', 'skyline')):
                continue
            place_instance('pole_lamp', x, walk_y, z, face, 1.0, kind='lamp')
        for s_ in (-1, 1):
            for x, z in along(axis, fixed, lo + 3, hi - 3, s_, width, 'tree'):
                t = x if axis == 'x' else z
                if on_road(t) or excluded(x, z, 2.5) or RNG.random() < .1:
                    continue
                tree = RNG.choice(KIT_REF['trees'][:3])
                face = (0, s_) if axis == 'x' else (s_, 0)
                scales = (.64, .56, .48, .42) if tree['instance_key'] == 'tree_palm' else (.74, .66, .58, .50, .44)
                place_tree_fit(x, z, (face,), scales, proto=tree, y=walk_y, margin=.22)

    for x, s in vertical.items():
        furnish('z', x, s)
    for z, s in horizontal.items():
        furnish('x', z, s)
    # Wires between consecutive poles (three conductors with a little sag).
    for run in pole_tops:
        for (x0, z0, axis, side), (x1, z1, _, _) in zip(run, run[1:]):
            tops = KIT_REF.get('insulators') or [[-.62, 8.55], [0.0, 8.85], [.62, 8.55]]
            for k, (off, hgt) in enumerate(tops):
                ox, oz = (0, -off) if axis == 'x' else (off, 0)
                a = Vector((x0 + ox, walk_y + hgt, z0 + oz))
                b = Vector((x1 + ox, walk_y + hgt, z1 + oz))
                prev = a
                for i in range(1, 9):
                    t = i / 8
                    p = a.lerp(b, t)
                    p.y -= .45 * 4 * t * (1 - t)
                    wires.segment(prev, p, .018, FIO)
                    prev = p
            BOUNDS.append({'kind': 'wire', 'tag': 'wires', 'min': [min(x0, x1) - .7, walk_y + 7.9, min(z0, z1) - .7],
                           'max': [max(x0, x1) + .7, walk_y + 8.9, max(z0, z1) + .7]})
    PLACED.append(wires.finish(SCENE_COL))


def build_street_life(vertical, horizontal):
    """Bins and extra benches along the sidewalks (instanced where repeated)."""
    props = KIT_REF['props']
    walk_y = LV['sidewalk']
    crossings_x = sorted(vertical)
    crossings_z = sorted(horizontal)

    def on_junction(axis, t):
        cross = crossings_x if axis == 'x' else crossings_z
        table = vertical if axis == 'x' else horizontal
        return any(abs(t - c) < table[c]['width'] / 2 + SIDEWALK + .8 for c in cross)

    for axis, table, lo, hi in (('z', vertical, BMIN[1], BMAX[1]), ('x', horizontal, BMIN[0], BMAX[0])):
        for fixed, street in table.items():
            width = street['width']
            for side_sign in (-1, 1):
                offset = width / 2 + .62
                pos = fixed + side_sign * offset
                t = lo + 8.0 + RNG.uniform(0, 12)
                while t < hi - 6:
                    x, z = (pos, t) if axis == 'z' else (t, pos)
                    if not on_junction(axis, t) and not excluded(x, z, 1.2):
                        if not overlaps(x - .65, z - .65, x + .65, z + .65,
                                        ('pole', 'lamp', 'tree', 'street', 'building', 'wall')):
                            face = (0, -side_sign) if axis == 'z' else (-side_sign, 0)
                            place_instance('bin', x, walk_y, z, face, 1.0, kind='street',
                                           tag='bin', route_margin=.85)
                    t += RNG.uniform(19, 29)
    # Extra benches at a few quieter corners.
    bench_spots = [
        (-24.0, 66 + 3.5 + 1.2, (0, -1)), (30.0, -42 - 3.5 - 1.2, (0, 1)),
        (-38 + 3.5 + 1.2, 58.0, (1, 0)), (40 - 4.2 - 1.2, 28.0, (-1, 0)),
        (-38 - 3.5 - 1.2, -6.0, (-1, 0)), (36.0, 66 + 3.5 + 1.2, (0, -1)),
    ]
    for x, z, face in bench_spots:
        if excluded(x, z, 1.0):
            continue
        place_prop_fit(props['bench'], x, z, face, 1.0, y=walk_y, kind='street', tag='bench')


def build_details(vertical, horizontal):
    """Hand-placed life on the streets the cinematic actually sees."""
    props = KIT_REF['props']
    g, w = LV['ground'], LV['sidewalk']
    acacias = [z for z, s in horizontal.items() if s['id'] == 'rua-acacias'][0]
    avenue = [x for x, s in vertical.items() if s['id'] == 'avenida-brasil'][0]
    far_walk = acacias + 3.5 + 1.2
    # Bus stop and sign across the street from the house.
    place_prop_fit(props['bus_stop'], -21.0, acacias + 4.75, (0, -1), 1.0, y=w, kind='street')
    place_prop_fit(props['bus_sign'], -17.6, acacias + 3.95, (0, -1), 1.0, y=w, kind='street')
    place_prop_fit(props['bench'], -25.5, acacias + 4.95, (0, 1), 1.0, y=w, kind='street', tag='bench')
    place_prop_fit(props['Lixeira_Rua'], -15.8, acacias + 4.2, (0, -1), 1.0, y=w, kind='street', tag='bin')
    # Corner boteco on Avenida Brasil, facing Rua das Acácias.
    bar = KIT_REF['boteco']
    place(bar, avenue - 4.2 - 2.5 - bar['size'][0] / 2 - 7.2, g, acacias + 3.5 + 2.5 + .02, (0, -1), kind='building', tag='boteco')
    # Banca de jornal at the avenue corner (scaled to fit the 2.5 m sidewalk).
    place_prop_fit(props['kiosk'], avenue + 4.2 + 1.25, acacias - 3.5 - 1.7, (0, 1), .7,
                   y=w, kind='street', tag='kiosk')
    for i in range(3):
        place(props['Bicicleta'], -30 + i * .7, w, acacias - 3.5 - .6, (1, 0), kind='street')
    for i in range(4):
        place(props['Floreira_Concreto'], 10 + i * 4.0, w, acacias + 3.5 + .45, (0, -1), kind='street')
    # Semaphores at the avenue junction.
    place(props['Semaforo'], avenue - 4.2 - .5, w, acacias - 3.5 - .5, (0, 1), kind='pole')
    place(props['Semaforo'], avenue + 4.2 + .5, w, acacias + 3.5 + .5, (0, -1), kind='pole')


def build_ground():
    g = Builder('ground')
    g.ground(BMIN[0] - 60, BMIN[1] - 60, BMAX[0] + 60, BMAX[1] + 60, LV['road'] - .04, GRASS)
    obj = g.finish(SCENE_COL)
    PLACED.append(obj)


# ---------------------------------------------------------------- vehicles

def build_vehicles(path):
    col = new_collection('VEHICLES')
    names = ['Carro_Hatch_Teal', 'Carro_Hatch_Rosa', 'Carro_Taxi', 'Carro_Van', 'Carro_Onibus']
    out = []
    wheel_proto = None
    variants = [
        ('hatch_teal', 'Carro_Hatch_Teal', None),
        ('hatch_rosa', 'Carro_Hatch_Rosa', None),
        ('hatch_cream', 'Carro_Hatch_Teal', {'Pintura_Hatch_Teal': hexlin('#d9ccb0')}),
        ('hatch_plum', 'Carro_Hatch_Teal', {'Pintura_Hatch_Teal': hexlin('#6b4a5e')}),
        ('hatch_olive', 'Carro_Hatch_Rosa', {'Pintura_Hatch_Rosa': hexlin('#6f7448')}),
        ('hatch_silver', 'Carro_Hatch_Rosa', {'Pintura_Hatch_Rosa': hexlin('#a3a7a8')}),
        ('taxi', 'Carro_Taxi', None),
        ('van', 'Carro_Van', None),
        ('bus', 'Carro_Onibus', None),
    ]
    for vname, src_name, overrides in variants:
        src = bpy.data.objects[src_name]
        body = src.copy()
        body.data = src.data.copy()
        body.parent = None
        col.objects.link(body)
        body.data.transform(src.matrix_world)
        body.matrix_world = Matrix.Identity(4)
        wheels = [c for c in src.children if c.type == 'MESH']
        centres = [c.matrix_world @ (sum((Vector(v) for v in c.bound_box), Vector()) / 8) for c in wheels]
        radius = max(c.dimensions.z for c in wheels) / 2 if wheels else .35
        # Which end is the front? The headlight faces are at the front.
        mesh = body.data
        head = [p.center for p in mesh.polygons if mesh.materials[p.material_index] and
                mesh.materials[p.material_index].name.startswith('Farol')]
        co = np.array([v.co for v in mesh.vertices])
        mid = (co.min(axis=0) + co.max(axis=0)) / 2
        front_x = (sum(h.x for h in head) / len(head) - mid[0]) if head else 1
        # Rotate so the front is Blender -Y (game +Z): front +x -> -y is -90°.
        rot = -math.pi / 2 if front_x > 0 else math.pi / 2
        bake_palette(body, overrides=overrides)
        glow_to_alpha(body)
        R = Matrix.Rotation(rot, 4, 'Z')
        body.data.transform(R)
        centres = [R @ c for c in centres]
        co = np.array([v.co for v in body.data.vertices])
        mn, mx = co.min(axis=0), co.max(axis=0)
        ground = min(c.z for c in centres) - radius if centres else mn[2]
        shift = Vector((-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -ground))
        body.data.transform(Matrix.Translation(shift))
        centres = [c + shift for c in centres]
        body.name = 'vehicle_' + vname
        body['length'] = float(mx[1] - mn[1])
        body['width'] = float(mx[0] - mn[0])
        body['height'] = float(mx[2] - ground)
        body['wheelRadius'] = float(radius)
        body['wheels'] = [[round(c.x, 4), round(c.z, 4), round(-c.y, 4)] for c in centres]
        out.append(body)
        if wheel_proto is None and wheels:
            wsrc = wheels[0]
            wheel = wsrc.copy()
            wheel.data = wsrc.data.copy()
            wheel.parent = None
            col.objects.link(wheel)
            wheel.data.transform(wsrc.matrix_world)
            wheel.matrix_world = Matrix.Identity(4)
            bake_palette(wheel)
            wheel.data.transform(R)
            wc = np.array([v.co for v in wheel.data.vertices])
            c = (wc.min(axis=0) + wc.max(axis=0)) / 2
            wheel.data.transform(Matrix.Translation(Vector((-c[0], -c[1], -c[2]))))
            wheel.data.transform(Matrix.Scale(1 / radius, 4))
            wheel.name = 'vehicle_wheel'
            wheel['about'] = 'unit radius wheel, axle along x'
            wheel_proto = wheel
            out.append(wheel)
    bpy.ops.object.select_all(action='DESELECT')
    for o in out:
        o.select_set(True)
    bpy.context.view_layer.objects.active = out[0]
    export(path, selection=True)


# ---------------------------------------------------------------- merge + export

def glow_to_alpha(obj):
    """Fold city_glow faces into city_paint, marking them with colour alpha 0.

    One material per chunk instead of two: the runtime shader (city-materials.js)
    lights alpha-1 corners and lets alpha-0 corners glow at night.
    """
    mesh = obj.data
    if 'Col' not in mesh.color_attributes or not mesh.polygons:
        return
    n = len(mesh.polygons)
    mat = np.empty(n, dtype=np.int32)
    mesh.polygons.foreach_get('material_index', mat)
    glow = mat == Builder.MATS.index('city_glow')
    if not glow.any():
        return
    total = np.empty(n, dtype=np.int32)
    mesh.polygons.foreach_get('loop_total', total)
    attr = mesh.color_attributes['Col']
    col = np.empty(len(mesh.loops) * 4, dtype=np.float32)
    attr.data.foreach_get('color', col)
    col = col.reshape(-1, 4)
    col[np.repeat(glow, total), 3] = 0.0
    attr.data.foreach_set('color', col.ravel())
    mat[glow] = Builder.MATS.index('city_paint')
    mesh.polygons.foreach_set('material_index', mat)


def merge_chunks():
    """Join everything per 48 m chunk, then split by material."""
    groups = {}
    for obj in PLACED:
        if obj.name == 'ground':
            continue
        bb = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        cx = sum(v.x for v in bb) / 8
        cy = sum(v.y for v in bb) / 8
        size = max(max(v.x for v in bb) - min(v.x for v in bb), max(v.y for v in bb) - min(v.y for v in bb))
        if size > CHUNK * 1.5:
            key = ('wide', obj.name)
        else:
            key = (math.floor(cx / CHUNK), math.floor(-cy / CHUNK))
        groups.setdefault(key, []).append(obj)
    results = []
    for key, objs in groups.items():
        # Make instance data single-user so join can bake each transform.
        for o in objs:
            o.data = o.data.copy()
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        joined = bpy.context.view_layer.objects.active
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        name = f'chunk_{key[0]}_{key[1]}' if key[0] != 'wide' else key[1]
        joined.name = name
        glow_to_alpha(joined)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.separate(type='MATERIAL')
        bpy.ops.object.mode_set(mode='OBJECT')
        parts = [o for o in bpy.context.selected_objects]
        for part in parts:
            used = {p.material_index for p in part.data.polygons}
            if not part.data.polygons:
                bpy.data.objects.remove(part)
                continue
            mat = part.data.materials[next(iter(used))]
            part.name = f'{name}__{mat.name}'
            # Keep only the used material slot.
            idx = next(iter(used))
            keep = part.data.materials[idx]
            part.data.materials.clear()
            part.data.materials.append(keep)
            for p in part.data.polygons:
                p.material_index = 0
            results.append(part)
    # The tiled azulejo panels are a few dozen triangles per chunk: one mesh for
    # the whole city instead of one draw call per chunk.
    tiles = [p for p in results if p.name.endswith('__city_azulejo')]
    if len(tiles) > 1:
        bpy.ops.object.select_all(action='DESELECT')
        for p in tiles:
            p.select_set(True)
        bpy.context.view_layer.objects.active = tiles[0]
        bpy.ops.object.join()
        joined = bpy.context.view_layer.objects.active
        joined.name = 'city__city_azulejo'
        results = [p for p in results if p not in tiles] + [joined]
    ground = bpy.data.objects['ground']
    results.append(ground)
    return results


def export(path, selection=True):
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format='GLB', use_selection=selection, export_apply=True,
        export_yup=True, export_extras=True, export_normals=True, export_texcoords=True,
        export_vertex_color='ACTIVE', export_materials='EXPORT', export_image_format='AUTO',
        export_animations=False, export_lights=False, export_cameras=False)


def export_instances():
    """Export the instanced-asset prototypes (GLB) and their transforms (JSON)."""
    protos = KIT_REF['instance_protos']
    meta = {}
    objs = []
    for key, obj in protos.items():
        glow_to_alpha(obj)
        obj.name = 'proto_' + key
        w, h, d = obj['size']
        meta[key] = {'node': obj.name, 'diagonal': round(math.sqrt(w * w + h * h + d * d), 3),
                     'triangles': tri_count(obj)}
        objs.append(obj)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    export(OUT / 'city-instances.glb', selection=True)
    data = {
        'version': 1,
        'about': 'Instanced small city assets. Prototypes are nodes proto_* in city-instances.glb; '
                 'each transform is [x, y, z, yaw, scale, r, g, b] in city game metres.',
        'prototypes': meta,
        'instances': {key: INSTANCES.get(key, []) for key in protos},
    }
    (OUT / 'city-instances.json').write_text(json.dumps(data, separators=(',', ':')) + '\n')
    counts = {k: len(v) for k, v in data['instances'].items()}
    print('instances', counts, 'total', sum(counts.values()))


def main():
    global KIT, SCENE_COL, KIT_REF, MATERIALS
    blend_objects = list(bpy.data.objects)
    MATERIALS = {
        'city_paint': make_material('city_paint'),
        'city_glow': make_material('city_glow', glow=True),
        'city_azulejo': make_material('city_azulejo', TEXTURES / 'azulejo.png'),
        'city_asphalt': make_material('city_asphalt', TEXTURES / 'asfalto.png'),
        'city_pavement': make_material('city_pavement', TEXTURES / 'calcadao.png'),
        'city_shadow': make_material('city_shadow'),
    }
    KIT = new_collection('KIT', hidden=False)
    SCENE_COL = new_collection('CITY')
    KIT_REF = build_kit(blend_objects)
    build_vehicles(OUT / 'city-vehicles.glb')
    # Drop the original boteco scene; only the kit and the new city remain.
    keep = set(KIT.objects) | set(bpy.data.collections['VEHICLES'].objects)
    for obj in blend_objects:
        if obj.name in bpy.data.objects and obj not in keep:
            bpy.data.objects.remove(obj)
    build_ground()
    blocks, vertical, horizontal = build_streets()
    build_player_house()
    build_details(vertical, horizontal)
    build_blocks(blocks)
    build_furniture(vertical, horizontal)
    build_street_life(vertical, horizontal)
    for key, b in CHUNK_BUILDERS.items():
        obj = b.finish(SCENE_COL)
        obj.name = f'extras_{key[0]}_{key[1]}'
        PLACED.append(obj)
    print('placed objects', len(PLACED))
    usage = {}
    for obj in PLACED:
        src = obj.data.name
        t = sum(len(poly.vertices) - 2 for poly in obj.data.polygons)
        u = usage.setdefault(src, [0, 0])
        u[0] += 1
        u[1] += t
    for name, (n, t) in sorted(usage.items(), key=lambda kv: -kv[1][1])[:25]:
        print(f'  usage {name:40s} x{n:3d} {t:8d} tris')
    export_instances()
    for obj in list(KIT.objects):
        KIT.objects.unlink(obj)
    for obj in list(bpy.data.collections['VEHICLES'].objects):
        bpy.data.objects.remove(obj)
    parts = merge_chunks()
    bpy.ops.object.select_all(action='DESELECT')
    tris = 0
    for p in parts:
        p.select_set(True)
        tris += sum(len(poly.vertices) - 2 for poly in p.data.polygons)
    bpy.context.view_layer.objects.active = parts[0]
    export(OUT / 'city.glb')
    (OUT / 'city-bounds.json').write_text(json.dumps({
        'about': 'Footprints (game metres) of every placed city element, from tools/city/build-city.py.',
        'levels': LV, 'items': BOUNDS}, indent=0))
    kinds = {}
    for item in BOUNDS:
        kinds[item['kind']] = kinds.get(item['kind'], 0) + 1
    print(f'city: {len(parts)} meshes, {tris} triangles, {len(BOUNDS)} footprints {kinds}')


main()
