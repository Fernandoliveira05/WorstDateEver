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
  city.glb           static city, merged per 48 m chunk and material
  city-vehicles.glb  car bodies + one wheel, metadata in node extras
  city-bounds.json   footprints of everything placed (clearance checks, gameplay)

Every flat-coloured material is converted to a vertex colour so a chunk draws
with one `city_paint` material; lit windows/lamps go to `city_glow`, tiled
facades keep `city_azulejo`, and the road surfaces use the original asphalt and
Portuguese-pavement textures from the boteco scene.

Coordinates: everything below is written in game metres (x east, y up, z toward
the street in front of the bedroom). `B()` converts to Blender (x, -z, y).
"""

import json
import math
import random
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


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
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


def build_kit(blend_objects):
    kit = {'houses': [], 'kenney': [], 'skyline': [], 'props': {}, 'trees': []}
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
        kit['props'][name] = proto
    # Kenney apartment blocks, three palette variants each.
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
            kit['kenney'].append(proto)
    for name in ['building-skyscraper-a', 'building-skyscraper-b', 'building-skyscraper-c', 'building-skyscraper-d',
                 'building-skyscraper-e', 'low-detail-building-a', 'low-detail-building-b', 'low-detail-building-c',
                 'low-detail-building-d', 'low-detail-building-e', 'low-detail-building-f', 'low-detail-building-g',
                 'low-detail-building-h', 'low-detail-building-wide-a', 'low-detail-building-wide-b']:
        facade = FACADES[len(kit['skyline']) * 5 % len(FACADES)]
        proto = proto_from_glb(kenney / f'{name}.glb', scale=8.0, recolor=classify_kenney(facade, accents[0]))
        proto.name = 'kit_' + name
        kit['skyline'].append(proto)
    kit['awning'] = proto_from_glb(kenney / 'detail-awning-wide.glb', scale=7.0,
                                   recolor=classify_kenney(FACADES[0], hexlin('#8a5a6e')))
    # Trees and planting (CC0, 3dassets.dev / Quaternius).
    oak = proto_from_glb(SOURCED / 'green-canopy-tree.glb', target=('z', 6.2))
    ipe = proto_from_glb(SOURCED / 'pink-flowering-tree.glb', target=('z', 5.6))
    palm = proto_from_glb(SRC / 'poly/DsrrAYmucG.glb', target=('z', 7.5))
    decimate(palm, .3)
    for p in (oak, ipe, palm):
        shade_height(p, floor=.7, span=2)
    kit['trees'] = [oak, oak, ipe, palm]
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
    xs, zs = [], []
    for lx in (-w / 2, w / 2):
        for lz in (0, -d):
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


def fill_frontage(a, b, face, depth, pool_houses, avenue=False):
    """Line a block side from a to b (game x,z) with attached buildings facing `face`."""
    ax, az = a
    bx, bz = b
    length = math.hypot(bx - ax, bz - az)
    ux, uz = (bx - ax) / length, (bz - az) / length
    s = 0.0
    while s < length - 3.5:
        remaining = length - s
        if avenue and RNG.random() < .7:
            proto = RNG.choice(KIT_REF['kenney'])
        elif RNG.random() < .16:
            proto = RNG.choice(KIT_REF['kenney'])
        else:
            proto = RNG.choice(pool_houses)
        w, hgt, d = proto['size']
        if w > remaining:
            fits = [p for p in pool_houses + KIT_REF['kenney'] if p['size'][0] <= remaining]
            if not fits:
                break
            proto = RNG.choice(fits)
            w, hgt, d = proto['size']
        if d > depth:
            fits = [p for p in pool_houses if p['size'][2] <= depth and p['size'][0] <= remaining]
            if not fits:
                s += 2
                continue
            proto = RNG.choice(fits)
            w, hgt, d = proto['size']
        cx, cz = ax + ux * (s + w / 2), az + uz * (s + w / 2)
        x0, z0, x1, z1 = footprint(proto, cx, cz, face)
        if overlaps(x0 + .2, z0 + .2, x1 - .2, z1 - .2, ('building', 'reserved', 'street')):
            s += 1.0
            continue
        place(proto, cx, LV['ground'], cz, face, kind='building')
        s += w + RNG.choice((0, 0, 0, .15))


def build_blocks(blocks):
    houses = KIT_REF['houses']
    tall = [p for p in houses if p['size'][1] > 8.5]
    vertical, horizontal = street_lines()
    player = ROADS['player']['lot']
    for blk in blocks:
        ix0, iz0, ix1, iz1 = blk['inner']
        sides = blk['sides']
        depth = min(12.0, (iz1 - iz0) / 2 - .5, (ix1 - ix0) / 2 - .5)
        if depth < 5:
            continue
        # Corner apartment blocks where two streets meet.
        corners = []
        for cx, fxs in ((ix0, '-x'), (ix1, '+x')):
            for cz, fzs in ((iz0, '-z'), (iz1, '+z')):
                if sides[fxs] and sides[fzs]:
                    corners.append((cx, cz, fxs, fzs))
        cs = 7.0
        reserved = []
        for cx, cz, fxs, fzs in corners:
            face = (0, -1) if fzs == '-z' else (0, 1)
            proto = RNG.choice([p for p in KIT_REF['kenney'] if p['size'][0] < cs and p['size'][2] < cs] or KIT_REF['kenney'])
            px = cx + (cs / 2 if fxs == '-x' else -cs / 2)
            x0, z0, x1, z1 = footprint(proto, px, cz, face)
            if not overlaps(x0 + .2, z0 + .2, x1 - .2, z1 - .2, ('building', 'reserved', 'street')):
                place(proto, px, LV['ground'], cz, face, kind='building')
            reserved.append((cx, cz, fxs, fzs))
        trim = lambda side_min, side_max, lo_side, hi_side: (
            side_min + (cs + .2 if lo_side else 0), side_max - (cs + .2 if hi_side else 0))
        avenue_x = [x for x, s in vertical.items() if s['id'] == 'avenida-brasil']
        if sides['+z']:
            x_a, x_b = trim(ix0, ix1, sides['-x'], sides['+x'])
            segments = [(x_a, x_b)]
            if abs(iz1 - player['max'][1]) < .6 and ix0 < 0 < ix1:
                segments = [(x_a, player['min'][0] - .1), (player['max'][0] + .1, x_b)]
            for sa, sb in segments:
                if sb - sa > 3:
                    fill_frontage((sa, iz1), (sb, iz1), (0, 1), depth, houses)
        if sides['-z']:
            x_a, x_b = trim(ix0, ix1, sides['-x'], sides['+x'])
            fill_frontage((x_b, iz0), (x_a, iz0), (0, -1), depth, houses)
        if sides['+x']:
            z_a, z_b = trim(iz0, iz1, sides['-z'], sides['+z'])
            fill_frontage((ix1, z_b), (ix1, z_a), (1, 0), depth, houses, avenue=any(abs(ix1 + SIDEWALK - (x - vertical[x]['width'] / 2)) < 1 for x in avenue_x))
        if sides['-x']:
            z_a, z_b = trim(iz0, iz1, sides['-z'], sides['+z'])
            fill_frontage((ix0, z_a), (ix0, z_b), (-1, 0), depth, houses, avenue=any(abs(ix0 - SIDEWALK - (x + vertical[x]['width'] / 2)) < 1 for x in avenue_x))
        # Outer blocks: skyline at the city edge, facing inward.
        for side, active in sides.items():
            if active:
                continue
            build_edge(blk, side)
        # Back yards: trees between the rows.
        for _ in range(int((ix1 - ix0) * (iz1 - iz0) / 140)):
            x = RNG.uniform(ix0 + 3, ix1 - 3)
            z = RNG.uniform(iz0 + 3, iz1 - 3)
            if overlaps(x - 2.2, z - 2.2, x + 2.2, z + 2.2):
                continue
            tree = RNG.choice(KIT_REF['trees'])
            place(tree, x, LV['ground'], z, (RNG.uniform(-1, 1), RNG.uniform(-1, 1)), RNG.uniform(.85, 1.15), kind='tree')


def build_edge(blk, side):
    ix0, iz0, ix1, iz1 = blk['inner']
    sky = KIT_REF['skyline']
    if side in ('-x', '+x'):
        x = ix0 + 4 if side == '-x' else ix1 - 4
        face = (1, 0) if side == '-x' else (-1, 0)
        z = iz0 + 6
        while z < iz1 - 6:
            proto = RNG.choice(sky)
            if not overlaps(x - 5, z - 5, x + 5, z + 5, ('building',)):
                place(proto, x, LV['ground'], z, face, RNG.uniform(.9, 1.25), kind='skyline')
            z += RNG.uniform(9, 14)
    else:
        z = iz0 + 4 if side == '-z' else iz1 - 4
        face = (0, 1) if side == '-z' else (0, -1)
        x = ix0 + 6
        while x < ix1 - 6:
            proto = RNG.choice(sky)
            if not overlaps(x - 5, z - 5, x + 5, z + 5, ('building',)):
                place(proto, x, LV['ground'], z, face, RNG.uniform(.9, 1.25), kind='skyline')
            x += RNG.uniform(9, 14)


# ---------------------------------------------------------------- furniture

EXCLUDE = [
    # The bird's descent from Rua das Acácias to the bedroom window.
    (-4.0, 3.0, 17.0, 13.0),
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
        offset = width / 2 + (.55 if kind == 'pole' else SIDEWALK - .55 if kind == 'lamp' else 1.25)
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
            place(props['Poste_Fiacao'], x, walk_y, z, arm_face, kind='pole')
            run.append((x, z, axis, side))
        if run:
            pole_tops.append(run)
        for x, z in along(axis, fixed, lo + 3, hi - 3, -side, width, 'lamp'):
            t = x if axis == 'x' else z
            if on_road(t) or excluded(x, z, 1):
                continue
            face = (0, side) if axis == 'x' else (side, 0)
            place(props['Poste_Rua'], x, walk_y, z, face, kind='lamp')
        for s_ in (-1, 1):
            for x, z in along(axis, fixed, lo + 3, hi - 3, s_, width, 'tree'):
                t = x if axis == 'x' else z
                if on_road(t) or excluded(x, z, 2.5) or RNG.random() < .25:
                    continue
                if overlaps(x - .6, z - .6, x + .6, z + .6, ('pole', 'lamp', 'tree')):
                    continue
                tree = RNG.choice(KIT_REF['trees'][:3])
                place(tree, x, walk_y, z, (RNG.uniform(-1, 1), 1), RNG.uniform(.8, 1.0), kind='tree')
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


def build_details(vertical, horizontal):
    """Hand-placed life on the streets the cinematic actually sees."""
    props = KIT_REF['props']
    g, w = LV['ground'], LV['sidewalk']
    acacias = [z for z, s in horizontal.items() if s['id'] == 'rua-acacias'][0]
    avenue = [x for x, s in vertical.items() if s['id'] == 'avenida-brasil'][0]
    far_walk = acacias + 3.5 + 1.2
    # Bus stop and sign across the street from the house.
    place(props['bus_stop'], -21.0, w, acacias + 3.5 + .25, (0, -1), kind='street')
    place(props['bus_sign'], -17.6, w, acacias + 3.5 + .35, (0, -1), kind='street')
    place(props['bench'], -25.5, w, far_walk + .6, (0, -1), kind='street')
    place(props['Lixeira_Rua'], -15.8, w, acacias + 3.5 + .3, (0, -1), kind='street')
    # Corner boteco on Avenida Brasil, facing Rua das Acácias.
    bar = KIT_REF['boteco']
    place(bar, avenue - 4.2 - 2.5 - bar['size'][0] / 2 - 7.2, g, acacias + 3.5 + 2.5 + .02, (0, -1), kind='building', tag='boteco')
    # Banca de jornal at the avenue corner.
    place(props['kiosk'], avenue + 4.2 + 1.3, w, acacias - 3.5 - 3.0, (-1, 0), .8, kind='street')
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
    print(f'city: {len(parts)} meshes, {tris} triangles, {len(BOUNDS)} footprints')


main()
