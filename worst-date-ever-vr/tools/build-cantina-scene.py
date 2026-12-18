#!/usr/bin/env python3
"""
Build the Cantina da Nonna bistro venue from Isa's authored restaurant scene.

Run:
    blender -b assets/source/scenarios/restaurante.blend \
        --python tools/build-cantina-scene.py

Outputs:
    public/assets/cantina/cantina-room.glb     static, batched room + street
    public/assets/cantina/cantina-props.glb    the handful of live physics props
    public/assets/cantina/cardapio_capa.png    menu cover for the in-game book
    public/assets/cantina/cardapio_dentro.png  menu inside paper
    content/shared/cantina-layout.json         tables/seats/routes/props metadata

The source is Blender Z-up, metres, +Y = north.  The game is three.js Y-up:
    x_game =  x_blend
    y_game =  z_blend
    z_game = -y_blend - 0.72     (the cantina's north wall sits on z = -7.92)

Static geometry is merged per material.  Every flat colour becomes a vertex
colour on one of three shared PBR materials, textured faces keep their atlas,
and the tablecloths get a small generated gingham texture.  Curtains, cloths
and ceiling-fan blades are exported as separate nodes so the game can sway /
spin them without touching the merged room.
"""

from __future__ import annotations

import bmesh
import json
import math
import os
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "public" / "assets" / "cantina"
CONTENT = ROOT / "content" / "shared" / "cantina-layout.json"
OUT_DIR.mkdir(parents=True, exist_ok=True)

Z_OFFSET = -0.72
TABLE_TOP = 0.767
GINGHAM_UV_SCALE = 5.5555

STATIC_COLLECTIONS = {"01_Salao", "02_Luz_e_Exterior", "03_Moveis",
                      "04_Bar_e_Cozinha", "05_Decoracao", "06_Pegaveis"}

# Textured faces keep their authored image.  All small enough for a Quest.
LOSSLESS_TEXTURES = True
TEXTURE_LIMITS = {
    "ladrilho_unico.png": 512,
    "tijolo.png": 1024,
    "placa_cantina.png": 1024,
    "quadro_costa.png": 512,
    "quadro_negro.png": 640,
    "quadro_toscana.png": 512,
    "receita_nonna.png": 512,
    "relogio.png": 512,
}
TEXTURED = {
    "Tijolinho", "Placa_Cantina", "Quadro_Costa_Img", "Quadro_Negro_Prato_do_Dia",
    "Quadro_Receita_da_Nonna_Img", "Quadro_Toscana_Img", "Relogio_Mostrador",
    "Ladrilho_Hidraulico",
}
CLOTH_MATS = {"Toalha_Xadrez_Mesa"}
EMISSIVE = {"Lampada_Quente", "Lampada_Calor"}
# Clear glass stays transparent.  Dark bottle glass is baked as an opaque tint
# so wine/olive-oil bottles do not need an extra transparent pass each.
GLASS_MATS = {"Vidro_Janela", "Vidro_Copo", "Vidro_Agua", "Vidro_Refri"}
# Live vessels: the baked liquid is dropped (the liquid runtime draws the real
# one) and dark bottle glass gets its own slot so only the shell turns
# see-through in game.
LIVE_LIQUID_MATS = {"Limonada", "Vinho_Tinto", "Azeite_Liquido", "Vinagre_Liquido"}
LIVE_TINTED_MATS = {"Vidro_Vinho"}
METAL_HINTS = ("Latao", "Aco_", "Cobre", "Talher", "Rebite", "Puxador", "Varao",
               "Grelha", "Lata_", "Tampa_Azul", "Tampa_Terracota")

# The live props are authored objects already placed on the player's table (and
# a small set on the neighbouring tables).  Each becomes its own GLB node.
# (game id, source object, grip prior, material, kind, break speed, edible, mass)
LIVE = [
    ("cantina-bread-basket", "Cesta_Pao_01", "power", "wood", "wrap", None, False, .30),
    ("cantina-lemonade-jug", "Jarra_Limonada_03", "power", "glass", "mug", 3.05, False, .48),
    ("cantina-lemonade-glass-1", "Copo_Limonada_07", "power", "glass", "mug", 2.95, False, .18),
    ("cantina-lemonade-glass-2", "Copo_Limonada_08", "power", "glass", "mug", 2.95, False, .18),
    ("cantina-salt", "Saleiro_01", "pinch", "glass", "mug", 3.0, False, .12),
    ("cantina-pepper", "Pimenteiro_01", "pinch", "glass", "mug", 3.0, False, .12),
    ("cantina-cheese-shaker", "Queijeira_Parmesao_01", "power", "glass", "mug", 3.0, False, .16),
    ("cantina-flower-vase", "Vasinho_Flores_Mesa_Jogador", "power", "ceramic", "wrap", 3.4, False, .26),
    ("cantina-spaghetti", "Prato_Espaguete_Bolonhesa_03", "lateral", "ceramic", "plate", 3.4, True, .36),
    ("cantina-lasagna", "Prato_Lasanha_01", "lateral", "ceramic", "plate", 3.4, True, .32),
    ("cantina-napkin-1", "Guardanapo_Dobrado_01", "pinch", "cloth", "pinch", None, False, .04),
    ("cantina-napkin-2", "Guardanapo_Dobrado_02", "pinch", "cloth", "pinch", None, False, .04),
    ("cantina-fork-1", "Garfo_32", "pinch", "metal", "pinch", None, False, .05),
    ("cantina-fork-2", "Garfo_33", "pinch", "metal", "pinch", None, False, .05),
    ("cantina-knife-1", "Faca_32", "pinch", "metal", "pinch", None, False, .05),
    ("cantina-knife-2", "Faca_33", "pinch", "metal", "pinch", None, False, .05),
    ("cantina-spoon-1", "Colher_01", "pinch", "metal", "pinch", None, False, .05),
    ("cantina-spoon-2", "Colher_02", "pinch", "metal", "pinch", None, False, .05),
    # A few neighbour-table props keep the room alive when the player looks up.
    ("cantina-caprese", "Prato_Caprese_01", "lateral", "ceramic", "plate", 3.4, True, .32),
    ("cantina-gnocchi", "Prato_Nhoque_04", "lateral", "ceramic", "plate", 3.4, True, .32),
    ("cantina-neighbour-wine-bottle", "Garrafa_Vinho_44", "power", "glass", "wrap", 3.0, False, .32),
    ("cantina-neighbour-wine-glass-1", "Taca_Vinho_08", "power", "glass", "mug", 2.85, False, .16),
    ("cantina-neighbour-wine-glass-2", "Taca_Vinho_09", "power", "glass", "mug", 2.85, False, .16),
    ("cantina-tiramisu", "Prato_Tiramisu_01", "lateral", "ceramic", "plate", 3.35, True, .28),
    ("cantina-bar-glass", "Taca_Vinho_05", "power", "glass", "mug", 2.85, False, .16),
    ("cantina-bruschetta", "Bruschetta_01", "pinch", "ceramic", "pinch", None, True, .08),
    ("cantina-parmegiana", "File_Parmegiana_01", "pinch", "ceramic", "pinch", None, True, .20),
]

# Added to the player's table (not present in the authored set, but in the
# brief's list).  (id, base model, blend location (x,y,z), rotation z)
ADDED = [
    ("cantina-wine-bottle", "Garrafa_Vinho", (-4.50, -1.67, TABLE_TOP), 0.0, "power", "glass", "wrap", 3.0, False, .34),
    ("cantina-wine-glass", "Taca_Vinho", (-4.30, -1.67, TABLE_TOP), 0.0, "power", "glass", "mug", 2.85, False, .16),
    ("cantina-pizza-slice", "Fatia_Pizza", (-3.52, -1.72, TABLE_TOP), 0.55, "pinch", "ceramic", "pinch", None, True, .10),
    ("cantina-bread-slice", "Fatia_Pao", (-4.55, -2.32, TABLE_TOP), 0.9, "pinch", "ceramic", "pinch", None, True, .07),
    ("cantina-olive-oil", "Galheta_Azeite", (-3.735, -1.60, 0.775), 0.0, "power", "glass", "mug", 3.0, False, .20),
    ("cantina-vinegar", "Galheta_Vinagre", (-3.825, -1.60, 0.775), 0.0, "power", "glass", "mug", 3.0, False, .20),
]

SKIP_OBJECTS = {
    "Piso_Salao", "Piso_Rejunte",
}
# The in-game menu book replaces this authored copy.
SKIP_OBJECTS.add("Cardapio_08")

# Objects promoted to live props must never be merged into the static room.
LIVE_SOURCES = {source for _, source, *_ in LIVE}

TABLE_NAMES = ["Mesa_Jogador", "Mesa_Centro_1", "Mesa_Centro_2", "Mesa_Familia",
               "Mesa_Banco_1", "Mesa_Banco_2", "Mesa_Banco_3",
               "Mesa_Janela_2", "Mesa_Janela_3"]
CHAIR_PREFIX = "Cadeira_"


# ---------------------------------------------------------------------------
# helpers


def srgb(v):
    """Blender node socket colours are linear; keep values as authored."""
    return tuple(float(v[i]) for i in range(3))


def base_color(mat):
    if not mat:
        return (0.62, 0.62, 0.62)
    if not mat.use_nodes:
        return srgb(mat.diffuse_color)
    for node in mat.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            socket = node.inputs.get("Base Color")
            if socket and not socket.is_linked:
                return srgb(socket.default_value)
    return (0.62, 0.62, 0.62)


def material_category(name):
    if name in CLOTH_MATS:
        return "cloth"
    if name in EMISSIVE:
        return "glow"
    if name in GLASS_MATS:
        return "glass"
    if name in TEXTURED:
        return "tex"
    if any(token in name for token in METAL_HINTS):
        return "metal"
    return "flat"


def new_material(name, *, color=(1, 1, 1, 1), roughness=.8, metallic=0,
                 alpha=1.0, emission=None, emission_strength=0.0, vertex_color=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Alpha"].default_value = alpha
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1:
        try:
            mat.blend_method = "BLEND"
        except Exception:
            pass
    if vertex_color:
        attr = nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def clear_animation_and_keys(obj):
    if obj.animation_data:
        obj.animation_data_clear()
    if obj.type == "MESH" and obj.data.shape_keys:
        # Bake the rest pose; the venue replaces the authored shape-key sway.
        for key in obj.data.shape_keys.key_blocks[1:]:
            key.value = 0.0
        obj.shape_key_clear()
    for mod in list(obj.modifiers):
        # Only mesh-local modifiers are meaningful; keep none for predictable
        # export weights.
        if mod.type != "DECIMATE":
            obj.modifiers.remove(mod)


def apply_world(obj):
    """Bake the object matrix into the mesh and leave it at the origin."""
    if obj.type != "MESH":
        return
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    clear_animation_and_keys(obj)
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = Matrix.Identity(4)


def world_bbox(obj):
    if obj.type != "MESH" or not len(obj.data.vertices):
        return None
    matrix = obj.matrix_world
    minimum = [1e9, 1e9, 1e9]
    maximum = [-1e9, -1e9, -1e9]
    for vertex in obj.data.vertices:
        point = matrix @ vertex.co
        for axis in range(3):
            if point[axis] < minimum[axis]:
                minimum[axis] = point[axis]
            if point[axis] > maximum[axis]:
                maximum[axis] = point[axis]
    return minimum, maximum


def game_pos(x, y, z):
    return [round(x, 4), round(z, 4), round(-y + Z_OFFSET, 4)]


def decimate(obj, ratio):
    # Lossless asset policy (docs/perf-lossless-2026-12-07.md): no decimation,
    # no texture downscaling. Geometry ships exactly as authored.
    # Kept as a no-op so the per-category ratios stay documented below.
    return obj


def link_object(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bm_to_object(bm, name, material, uv_scale=None, keep_uv=True):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material)
    for poly in mesh.polygons:
        poly.material_index = 0
    if uv_scale is not None and mesh.uv_layers.active:
        for datum in mesh.uv_layers.active.data:
            datum.uv[0] *= uv_scale
            datum.uv[1] *= uv_scale
    if not keep_uv:
        while mesh.uv_layers:
            mesh.uv_layers.remove(mesh.uv_layers[0])
    mesh.update()
    return link_object(name, mesh)


def split_object(obj, buckets):
    """Split one mesh by material into bucket key -> bmesh.

    buckets maps a key (category or texture name) to a bmesh copy that keeps
    only the faces whose material belongs to that key.
    """
    mesh = obj.data
    source = bmesh.new()
    source.from_mesh(mesh)
    source.faces.ensure_lookup_table()
    color_layer = source.loops.layers.float_color.new("Col")
    material_colors = {}
    for face in source.faces:
        slot = mesh.materials[face.material_index] if face.material_index < len(mesh.materials) else None
        key = material_category(slot.name) if slot else "flat"
        if key == "tex":
            key = "tex:" + (slot.name if slot else "none")
        material_colors[face.index] = (key, base_color(slot))
    keys = {key for key, _ in material_colors.values()}
    for key in keys:
        bm = source.copy()
        bm.faces.ensure_lookup_table()
        bm_layer = bm.loops.layers.float_color.get("Col") or bm.loops.layers.float_color.new("Col")
        # Build the removal set before touching the copy: bmesh face indices
        # are the source indices until the first removal.
        keep = {index for index, (category, _) in material_colors.items()
                if category == key}
        for face in list(bm.faces):
            if face.index not in keep:
                bm.faces.remove(face)
        if key.startswith("tex:") or key == "cloth":
            # Textured materials own their look; do not also export a COLOR_0.
            bm.loops.layers.float_color.remove(bm_layer)
        else:
            for face in bm.faces:
                color = material_colors[face.index][1]
                for loop in face.loops:
                    loop[bm_layer] = (*color, 1.0)
        buckets.setdefault(key, []).append((bm, obj.name, is_prop_object(obj)))
    source.free()


# ---------------------------------------------------------------------------
# scene preparation


def prepare():
    # The authored chair is tucked under the table; pull only the player's
    # chair out by 18 cm so the seated eye matches Isa's camera exactly.
    player_chair = bpy.data.objects.get("Cadeira_Mesa_Jogador_1")
    if player_chair:
        player_chair.location.y -= 0.18
        bpy.context.view_layer.update()
    for collection in bpy.data.collections:
        if collection.name == "00_Modelos_Base":
            collection.hide_viewport = True
            collection.hide_render = True
    # Make everything single-user and drop animation / shape keys.  Keep a
    # pristine copy of the base models for the added table props later.
    for obj in list(bpy.data.objects):
        if obj.type == "MESH":
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            clear_animation_and_keys(obj)


def is_prop_object(obj):
    return any(c.name == "06_Pegaveis" for c in obj.users_collection)


def decimation_ratio(source_name, category, is_prop, tris=None):
    # Isa's room is hand-built low poly: decimating it detached window sills,
    # collapsed frames and mangled bottles. Only dense prop meshes (the food)
    # are reduced; the room and small decorative pieces stay as authored.
    if not is_prop:
        return 1.0
    # Seated-view budget is 300-420k triangles: keep the decor as authored
    # and only trim the few dense meshes (food, bread baskets).
    if tris is None or tris < 1500:
        return 1.0
    if is_prop:
        return .8
    if source_name.startswith(("Cadeira_", "Mesa_", "Banco_", "Banqueta")):
        return .46
    if source_name.startswith(("Planta_", "Vasinho_")):
        return .28
    if source_name.startswith(("Parede_", "Teto_", "Piso_")):
        return .8 if category != "cloth" else .65
    if source_name.startswith(("Bar_", "Cozinha_", "Passa_", "Aparador")):
        return .45
    if source_name.startswith(("Predio_", "Rua_", "Arvore_")):
        return .4
    if source_name.startswith(("Luminaria_", "Cortina_")):
        return .6
    if source_name.startswith("Janela_"):
        return .65
    return .5


def is_static_source(obj):
    if obj.type != "MESH":
        return False
    if obj.name in SKIP_OBJECTS or obj.name in LIVE_SOURCES:
        return False
    if any(c.name == "00_Modelos_Base" for c in obj.users_collection):
        return False
    return any(c.name in STATIC_COLLECTIONS for c in obj.users_collection)


def texture_material_from_source(mat, max_size):
    """Resize the packed image and return the source material for export."""
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE" and node.image:
            image = node.image
            limit = TEXTURE_LIMITS.get(image.name, max_size)
            width, height = image.size
            scale = min(1.0, limit / max(width, height))
            if LOSSLESS_TEXTURES:
                continue  # ship the authored resolution
            if scale < 0.999:
                image.scale(max(1, round(width * scale)), max(1, round(height * scale)))
                image.pack()
    return mat


def make_gingham():
    image = bpy.data.images.new("Cantina gingham", width=256, height=256, alpha=False)
    image.colorspace_settings.name = "sRGB"
    pixels = [0.0] * (256 * 256 * 4)
    def lin_to_srgb(value):
        return 12.92 * value if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055
    # The authored ColorRamp works in linear space; PNG texels are sRGB.
    cream = tuple(lin_to_srgb(value) for value in (0.922, 0.855, 0.738))
    red = tuple(lin_to_srgb(value) for value in (0.761, 0.323, 0.262))
    dark = tuple(lin_to_srgb(value) for value in (0.539, 0.070, 0.048))
    for y in range(256):
        b = y >= 128
        for x in range(256):
            a = x >= 128
            color = dark if (a and b) else red if (a or b) else cream
            i = (y * 256 + x) * 4
            pixels[i:i + 4] = [color[0], color[1], color[2], 1.0]
    image.pixels = pixels
    image.filepath_raw = str(OUT_DIR / "gingham.png")
    image.file_format = "PNG"
    image.save()
    image.pack()
    mat = new_material("Cantina tablecloth", roughness=.95, vertex_color=False)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Closest"
    links.new(tex.outputs["Color"], nodes.get("Principled BSDF").inputs["Base Color"])
    return mat


def make_floor_texture():
    source = bpy.data.images.get("ladrilho_unico.png")
    if source:
        width, height = source.size
        source_pixels = list(source.pixels[:])
        size = 256
        border = 7
        inner = size - border * 2
        pixels = [0.0] * (size * size * 4)
        grout = (0.332, 0.262, 0.188)
        for y in range(size):
            for x in range(size):
                i = (y * size + x) * 4
                if x < border or y < border or x >= size - border or y >= size - border:
                    pixels[i:i + 4] = [grout[0], grout[1], grout[2], 1.0]
                    continue
                sx = min(width - 1, int((x - border) / inner * width))
                sy = min(height - 1, int((y - border) / inner * height))
                j = (sy * width + sx) * 4
                pixels[i:i + 4] = source_pixels[j:j + 4]
        image = bpy.data.images.new("Cantina floor tile", width=size, height=size, alpha=False)
        image.colorspace_settings.name = "sRGB"
        image.pixels = pixels
        image.filepath_raw = str(OUT_DIR / "floor-tile.png")
        image.file_format = "PNG"
        image.save()
        image.pack()
    else:
        image = bpy.data.images.new("Cantina floor tile", width=8, height=8, alpha=False)
        image.generated_color = (0.5, 0.4, 0.35, 1)
        image.pack()
    mat = new_material("Cantina floor", roughness=.62)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    links.new(tex.outputs["Color"], nodes.get("Principled BSDF").inputs["Base Color"])
    return mat


def make_floor(material):
    mesh = bpy.data.meshes.new("CantinaRoom_Floor")
    verts = [(-5.05, -7.0, 0.001), (4.95, -7.0, 0.001),
             (4.95, 7.0, 0.001), (-5.05, 7.0, 0.001)]
    faces = [(0, 1, 2, 3)]
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    uv = mesh.uv_layers.new(name="UVMap")
    # 0.30 m tiles across the 10 x 14 m floor.
    for loop_index, uv_coord in zip(range(4), [(0, 0), (33, 0), (33, 46.7), (0, 46.7)]):
        uv.data[loop_index].uv = uv_coord
    mesh.materials.append(material)
    for poly in mesh.polygons:
        poly.material_index = 0
    return link_object("CantinaRoom_Floor", mesh)


# ---------------------------------------------------------------------------
# static room


def rack_cells():
    """Centres of the wine rack's diamond cells that can hold a bottle.

    The lattice slats are not at 45 degrees (they run corner to corner of each
    section), so the cells are measured, not derived: cast rays through the
    rack on a 1 cm grid, flood-fill the open samples into cells and keep the
    ones with room for an 8 cm bottle.
    """
    from mathutils.bvhtree import BVHTree
    rack = bpy.data.objects.get("Bar_Balcao_e_Adega")
    if not rack:
        return []
    bvh = BVHTree.FromObject(rack, bpy.context.evaluated_depsgraph_get())
    inverse = rack.matrix_world.inverted()
    step = 0.01
    cells = []
    for x0, x1 in RACK_SECTIONS:
        xs = [x0 + i * step for i in range(int((x1 - x0) / step))]
        zs = [RACK_Z[0] + j * step for j in range(int((RACK_Z[1] - RACK_Z[0]) / step))]
        free = {}
        for i, x in enumerate(xs):
            for j, z in enumerate(zs):
                a = inverse @ Vector((x, RACK_Y[0] - .1, z))
                b = inverse @ Vector((x, RACK_Y[1] - .04, z))
                free[(i, j)] = bvh.ray_cast(a, (b - a).normalized(), (b - a).length)[0] is None
        blocked = [(xs[i], zs[j]) for (i, j), ok in free.items() if not ok]
        seen = set()
        for key, ok in free.items():
            if not ok or key in seen:
                continue
            component, stack = [], [key]
            seen.add(key)
            while stack:
                cell = stack.pop()
                component.append(cell)
                for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    near = (cell[0] + di, cell[1] + dj)
                    if free.get(near) and near not in seen:
                        seen.add(near)
                        stack.append(near)
            cx = sum(xs[c[0]] for c in component) / len(component)
            cz = sum(zs[c[1]] for c in component) / len(component)
            clearance = min(((bx - cx) ** 2 + (bz - cz) ** 2) ** .5 for bx, bz in blocked)
            if clearance >= .06:
                cells.append((cx, cz))
    return sorted(cells, key=lambda c: (round(-c[1], 2), c[0]))


RACK_SECTIONS = ((0.72, 1.88), (1.92, 3.08))
RACK_Z = (1.33, 2.72)
RACK_Y = (6.70, 6.99)


def fix_rack_bottles():
    """Isa's rack bottles sit at random spots and angles across the lattice.
    Seat each one in a measured cell, bottom flush with the rack front and
    neck into the wall; spare cells are skipped evenly so the rack reads as
    stocked by hand."""
    from mathutils import Euler
    bottles = sorted((obj for obj in bpy.data.objects
                      if obj.type == "MESH" and obj.name.startswith("Garrafa_Vinho_")
                      and obj.matrix_world.translation.y >= 6.8), key=lambda o: o.name)
    cells = rack_cells()
    if not bottles or not cells:
        print("[cantina] rack cells", len(cells), "bottles", len(bottles))
        return
    count = min(len(bottles), len(cells))
    # Evenly spread the occupied cells (Bresenham-style) across the rack.
    chosen = [cells[(k * len(cells)) // count] for k in range(count)]
    for obj in bottles[count:]:
        obj.hide_render = True
        obj.hide_viewport = True
    for obj, (cx, cz) in zip(bottles, chosen):
        scale = obj.matrix_world.to_scale()
        obj.rotation_mode = "XYZ"
        obj.rotation_euler = Euler((math.radians(-90), 0, 0))
        obj.scale = scale
        bpy.context.view_layer.update()
        corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        centre = sum(corners, Vector()) / 8
        length = max(c.y for c in corners) - min(c.y for c in corners)
        target = Vector((cx, RACK_Y[0] - .01 + length / 2, cz))
        obj.location += target - centre
        bpy.context.view_layer.update()
    print("[cantina] rack cells", len(cells), "bottles seated", count)


def fit_room_dressing():
    ceiling = bpy.data.objects["Teto_e_Vigas"]
    roof = BVHTree.FromPolygons(
        [ceiling.matrix_world @ vertex.co for vertex in ceiling.data.vertices],
        [list(face.vertices) for face in ceiling.data.polygons])
    # Keep the fixture and mounting cap at their authored size. Fit the
    # intervening cord or downrod to the first ceiling surface, including beams.
    for obj in bpy.data.objects:
        fan_mount = obj.name.startswith("Ventilador_") and obj.name.endswith("_Haste")
        fern = obj.name.startswith("Planta_Samambaia_Pendurada")
        if not (fan_mount or fern or obj.name.startswith("Luminaria_Mesa_")):
            continue
        apply_world(obj)
        low, high = world_bbox(obj)
        top = [v.co for v in obj.data.vertices if v.co.z >= high[2] - .001]
        mount = sum(top, Vector()) / len(top)
        mount.z = low[2]
        hit, _, _, _ = roof.ray_cast(mount, Vector((0, 0, 1)))
        if hit is None:
            continue
        cable_material = "Latao" if fan_mount else "Corda_Macrame" if fern else "Fio_Preto"
        fixture_heights = [obj.data.vertices[i].co.z for face in obj.data.polygons
                           if obj.data.materials[face.material_index].name != cable_material
                           for i in face.vertices]
        start, end = (low[2], min(fixture_heights)) if fan_mount else (max(fixture_heights), high[2])
        offset = hit.z - high[2]
        for vertex in obj.data.vertices:
            # Interpolate along the suspension segment, and translate any
            # canopy above it as a solid piece.
            fraction = max(0, min(1, (vertex.co.z - start) / (end - start)))
            vertex.co.z += offset * fraction

    room_min = [world_bbox(bpy.data.objects[name])[1][axis]
                for axis, name in enumerate(("Parede_Oeste", "Parede_Sul"))]
    room_max = [world_bbox(bpy.data.objects[name])[0][axis]
                for axis, name in enumerate(("Parede_Leste", "Parede_Norte"))]
    # Move floor planters as a whole so leaves stay inside the room.
    for obj in bpy.data.objects:
        if not obj.name.startswith("Planta_") or not is_static_source(obj):
            continue
        low, high = world_bbox(obj)
        if abs(low[2]) > .005:
            continue
        matrix = obj.matrix_world.copy()
        for axis in range(2):
            matrix.translation[axis] += max(0, room_min[axis] - low[axis]) - max(0, high[axis] - room_max[axis])
        obj.matrix_world = matrix
    bpy.context.view_layer.update()


def build_static():
    fix_rack_bottles()
    fit_room_dressing()
    flat = new_material("Cantina flat", roughness=.85, vertex_color=True)
    metal = new_material("Cantina metal", roughness=.36, metallic=.78, vertex_color=True)
    glass = new_material("Cantina glass", color=(0.72, 0.82, 0.83, 1), roughness=.09,
                         metallic=.08, alpha=.28, vertex_color=True)
    glow = new_material("Cantina glow", color=(1.0, 0.76, 0.39, 1), roughness=.55,
                        emission=(1.0, 0.62, 0.28), emission_strength=2.2, vertex_color=True)
    curtain = new_material("Cantina curtain", roughness=.95, vertex_color=True)
    fan = new_material("Cantina fan", roughness=.55, metallic=.18, vertex_color=True)
    cloth = make_gingham()
    floor_mat = make_floor_texture()
    buckets = {}
    textures = {}

    fan_hubs = {}
    for obj in list(bpy.data.objects):
        if not is_static_source(obj):
            continue
        has_faces = obj.data and len(obj.data.polygons)
        if not has_faces:
            continue
        if obj.name in ("Piso_Salao", "Piso_Rejunte"):
            continue
        is_curtain = obj.name.startswith("Cortina_")
        is_fan = obj.name.startswith("Ventilador_") and obj.name.endswith("_Pas")
        if is_fan:
            fan_hubs[obj.name] = obj.matrix_world.translation.copy()
        apply_world(obj)
        if is_curtain or is_fan:
            buckets.setdefault("curtain" if is_curtain else "fan:" + obj.name, []).append(obj)
            continue
        split_object(obj, buckets)
        bpy.data.objects.remove(obj, do_unlink=True)

    # Curtains and fan objects need a single material with per-face colour.
    def bake_special(obj, material, ratio):
        mesh = obj.data
        source = bmesh.new()
        source.from_mesh(mesh)
        source.faces.ensure_lookup_table()
        color_layer = source.loops.layers.float_color.new("Col")
        colors = []
        for face in source.faces:
            slot = mesh.materials[face.material_index] if face.material_index < len(mesh.materials) else None
            colors.append(base_color(slot))
            for loop in face.loops:
                loop[color_layer] = (*colors[-1], 1.0)
        result = bm_to_object(source, obj.name + "_baked", material, keep_uv=False)
        decimate(result, ratio)
        return result

    curtain_objects = [bake_special(o, curtain, 1.0) for o in buckets.pop("curtain", [])]
    fan_objects = []
    for key in [k for k in list(buckets) if k.startswith("fan:")]:
        for obj in buckets.pop(key):
            baked = bake_special(obj, fan, 1.0)
            baked.name = "CantinaFan_" + obj.name.replace("Ventilador_", "").replace("_Pas", "")
            # Keep the authored pivot independent of mesh quantization, which
            # is free to change the rotor node's origin and scale.
            hub = fan_hubs[obj.name]
            baked["rotationHub"] = [hub.x, hub.z, -hub.y]
            fan_objects.append(baked)
    for obj in buckets.pop("curtain", []):
        pass

    # Decimate before joining, per source-object bucket, then collapse each
    # material category.
    joined = {}
    for key, bmeshes in list(buckets.items()):
        category = key.split(":", 1)[0]
        if category == "tex":
            mat_name = key.split(":", 1)[1]
            mat = texture_material_from_source(bpy.data.materials[mat_name], 1024)
            ratio = .82
        elif category == "cloth":
            mat = cloth
            ratio = .62
            # Gingham is periodic every 0.18 UV; scale the authored UVs so the
            # 2x2 generated texture tiles at the authored check density.
            for bm in bmeshes:
                pass
        elif category == "glow":
            mat = glow
            ratio = .7
        elif category == "glass":
            mat = glass
            ratio = .55
        elif category == "metal":
            mat = metal
            ratio = .45
        else:
            mat = flat
            ratio = .5
        parts = []
        for bm, source_name, is_prop in bmeshes:
            keep_uv = category in ("tex", "cloth")
            part = bm_to_object(bm, "cantina_part", mat,
                               uv_scale=GINGHAM_UV_SCALE if category == "cloth" else None,
                               keep_uv=keep_uv)
            tris = sum(len(poly.vertices) - 2 for poly in part.data.polygons)
            decimate(part, decimation_ratio(source_name, category, is_prop, tris))
            parts.append(part)
        if not parts:
            continue
        if category == "tex":
            # Texture parts already have their owned material.  Set per-loop
            # colours were skipped, so keep the material intact.
            pass
        if key not in joined:
            joined[key] = parts
        else:
            joined[key].extend(parts)

    # Join each material group.
    final_objects = []
    for key, parts in joined.items():
        category = key.split(":", 1)[0]
        if category == "tex":
            name = "CantinaRoom_Tex_" + key.split(":", 1)[1]
        elif category == "cloth":
            name = "CantinaTablecloths"
        elif category == "glow":
            name = "CantinaRoom_Glow"
        elif category == "glass":
            name = "CantinaRoom_Glass"
        elif category == "metal":
            name = "CantinaRoom_Metal"
        else:
            name = "CantinaRoom_Flat"
        bpy.ops.object.select_all(action="DESELECT")
        for part in parts:
            part.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        bpy.ops.object.join()
        joined_obj = bpy.context.view_layer.objects.active
        joined_obj.name = name
        final_objects.append(joined_obj)

    # Curtains / fans are separate nodes.
    for objs, name in [(curtain_objects, "CantinaCurtains")]:
        if not objs:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for obj in objs:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        joined_obj = bpy.context.view_layer.objects.active
        joined_obj.name = name
        final_objects.append(joined_obj)
    final_objects.extend(fan_objects)

    floor = make_floor(floor_mat)
    final_objects.append(floor)
    return final_objects


# ---------------------------------------------------------------------------
# live props


def build_live_props():
    opaque = new_material("Cantina prop", roughness=.58, vertex_color=True)
    metal = new_material("Cantina prop metal", roughness=.34, metallic=.82, vertex_color=True)
    glass = new_material("Cantina prop glass", color=(0.78, 0.9, 0.9, 1), roughness=.08,
                         metallic=.05, alpha=.34, vertex_color=True)
    tinted = new_material("Cantina prop tinted glass", roughness=.18, vertex_color=True)
    materials = {"opaque": opaque, "metal": metal, "glass": glass, "tinted": tinted}

    def category_for(mat_name):
        if mat_name in LIVE_LIQUID_MATS:
            return None
        if mat_name in LIVE_TINTED_MATS:
            return "tinted"
        if mat_name in GLASS_MATS:
            return "glass"
        if any(token in mat_name for token in METAL_HINTS):
            return "metal"
        return "opaque"

    records = []

    def make_live(obj, game_id):
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        apply_world(obj)
        min_corner, max_corner = world_bbox(obj)
        center = ((min_corner[0] + max_corner[0]) / 2, (min_corner[1] + max_corner[1]) / 2,
                  min_corner[2])
        obj.data.transform(Matrix.Translation((-center[0], -center[1], -center[2])))
        obj.matrix_world = Matrix.Identity(4)
        obj.name = game_id
        obj.data.name = game_id + "-mesh"
        # Split by material category, then bake into one object with at most
        # three material slots.
        mesh = obj.data
        source = bmesh.new()
        source.from_mesh(mesh)
        source.faces.ensure_lookup_table()
        color_layer = source.loops.layers.float_color.new("Col")
        face_category = {}
        for face in source.faces:
            slot = mesh.materials[face.material_index] if face.material_index < len(mesh.materials) else None
            cat = category_for(slot.name if slot else "")
            face_category[face.index] = cat
            color = base_color(slot)
            for loop in face.loops:
                loop[color_layer] = (*color, 1.0)
        parts = []
        for cat, mat in materials.items():
            bm = source.copy()
            bm.faces.ensure_lookup_table()
            for face in list(bm.faces):
                if face_category[face.index] != cat:
                    bm.faces.remove(face)
            if not bm.faces:
                bm.free()
                continue
            part = bm_to_object(bm, game_id + "-" + cat, mat, keep_uv=False)
            parts.append(part)
        source.free()
        bpy.data.objects.remove(obj, do_unlink=True)
        if not parts:
            return None
        bpy.ops.object.select_all(action="DESELECT")
        for part in parts:
            part.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        bpy.ops.object.join()
        live = bpy.context.view_layer.objects.active
        live.name = game_id
        live.data.name = game_id + "-mesh"
        # Keep the origin at the base centre.
        live.location = (0, 0, 0)
        records.append({
            "obj": live,
            "id": game_id,
            "base_blender": center,
            "min": min_corner,
            "max": max_corner,
        })
        return live

    # Authored live objects.
    for game_id, source, grip, material, kind, break_speed, edible, mass in LIVE:
        src = bpy.data.objects.get(source)
        if not src:
            print("MISSING LIVE SOURCE", source)
            continue
        obj = src.copy()
        obj.data = src.data.copy()
        bpy.context.scene.collection.objects.link(obj)
        obj.matrix_world = src.matrix_world.copy()
        obj.name = game_id
        make_live(obj, game_id)
        records[-1].update({"grip": grip, "material": material, "kind": kind,
                            "breakSpeed": break_speed, "edible": edible, "mass": mass})

    # Added props from the hidden base-model prototypes.
    for game_id, base_name, location, rot, grip, material, kind, break_speed, edible, mass in ADDED:
        src = bpy.data.objects.get(base_name)
        if not src:
            print("MISSING BASE", base_name)
            continue
        obj = src.copy()
        obj.data = src.data.copy()
        bpy.context.scene.collection.objects.link(obj)
        obj.location = location
        obj.rotation_euler = (0, 0, rot)
        obj.scale = src.scale.copy()
        obj.name = game_id
        bpy.context.view_layer.update()
        make_live(obj, game_id)
        records[-1].update({"grip": grip, "material": material, "kind": kind,
                            "breakSpeed": break_speed, "edible": edible, "mass": mass})

    # A static cruet holder on the player's table.
    support = bpy.data.objects.get("Galheteiro_Suporte")
    if support:
        holder = support.copy()
        holder.data = support.data.copy()
        bpy.context.scene.collection.objects.link(holder)
        holder.location = (-3.78, -1.60, TABLE_TOP)
        holder.rotation_euler = (0, 0, 0)
        holder.scale = support.scale.copy()
        holder.name = "CantinaCruetHold"
        bpy.context.view_layer.update()
        apply_world(holder)
        # Add to the static flat bucket by returning it.
        return records, holder
    return records, None


# ---------------------------------------------------------------------------
# export + layout


def export_glb(path, objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_animations=False,
        export_morph=False,
        export_skins=False,
        export_cameras=False,
        export_lights=False,
        export_materials="EXPORT",
        export_vertex_color="MATERIAL",
        export_all_vertex_colors=False,
        export_image_format="AUTO",
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_unused_images=False,
        export_unused_textures=False,
        export_extras=True,
    )
    size = os.path.getsize(path)
    print(f"EXPORT {name}: {path} {size} bytes")


def triangle_count(objects):
    total = 0
    for obj in objects:
        if obj.type != "MESH":
            continue
        total += sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)
    return total


def capture_layout_objects():
    tables = []
    for name in TABLE_NAMES:
        obj = bpy.data.objects.get(name)
        if not obj:
            continue
        min_corner, max_corner = world_bbox(obj)
        width = max_corner[0] - min_corner[0]
        depth = max_corner[1] - min_corner[1]
        center_x = (min_corner[0] + max_corner[0]) / 2
        center_y = (min_corner[1] + max_corner[1]) / 2
        tables.append({
            "id": name,
            "position": game_pos(center_x, center_y, 0),
            "size": [round(width, 3), 0.767, round(depth, 3)],
            "top": 0.767,
            "kind": "main" if name == "Mesa_Jogador" else "guest",
        })
    chairs = []
    for obj in bpy.data.objects:
        if not obj.name.startswith(CHAIR_PREFIX):
            continue
        if "_Mesa_" not in obj.name and "Mesa_" not in obj.name:
            continue
        yaw = obj.rotation_euler.z
        position = game_pos(obj.location.x, obj.location.y, 0)
        chairs.append({
            "id": obj.name,
            "position": [position[0], 0, position[2]],
            "yaw": round(yaw % (2 * math.pi), 4),
            "size": [0.49, 0.98, 0.51],
        })
    return tables, chairs


def main():
    prepare()
    table_data, chair_data = capture_layout_objects()
    static = build_static()
    live, holder = build_live_props()

    # Add the cruet holder to the static room (it is part of the table set).
    if holder:
        static.append(holder)

    static_tris = triangle_count(static)
    live_tris = triangle_count([r["obj"] for r in live])
    print("STATIC TRIS", static_tris)
    print("LIVE TRIS", live_tris)
    print("STATIC OBJECTS", [(o.name, triangle_count([o])) for o in static])
    print("LIVE OBJECTS", [(r["id"], triangle_count([r["obj"]])) for r in live])

    export_glb(OUT_DIR / "cantina-room.glb", static, "room")
    export_glb(OUT_DIR / "cantina-props.glb", [r["obj"] for r in live], "props")

    # Extract the menu textures for the in-game book.
    for image_name, file_name in [("cardapio_capa.png", "cardapio_capa.png"),
                                  ("cardapio_dentro.png", "cardapio_dentro.png")]:
        image = bpy.data.images.get(image_name)
        if image:
            image.filepath_raw = str(OUT_DIR / file_name)
            image.file_format = "PNG"
            image.scale(360, 520)
            image.save()
            print("MENU IMAGE", file_name)

    # Layout data ---------------------------------------------------------
    tables = table_data
    chairs = chair_data

    def chair(name):
        return next((c for c in chairs if c["id"] == name), None)

    seat_defs = [
        ("player_seat", "Cadeira_Mesa_Jogador_1", "player"),
        ("date_seat", "Cadeira_Mesa_Jogador_2", "date"),
        ("chat_near", "Cadeira_Mesa_Centro_1_1", "patron"),
        ("chat_far", "Cadeira_Mesa_Centro_1_3", "patron"),
        ("entry_guest", "Cadeira_Mesa_Centro_2_1", "patron"),
        ("spare_1", "Cadeira_Mesa_Janela_2_1", "spare"),
        ("spare_2", "Cadeira_Mesa_Janela_3_1", "spare"),
    ]
    seats = []
    for seat_id, chair_name, role in seat_defs:
        c = chair(chair_name)
        if not c:
            print("MISSING CHAIR", chair_name)
            continue
        seats.append({"id": seat_id, "position": c["position"], "yaw": c["yaw"],
                      "chair": chair_name, "role": role})
    seats.append({"id": "restroom_guest", "position": [0.31, 0, -2.64],
                  "yaw": 0.0, "chair": None, "role": "restroom"})
    seats.append({"id": "spare_3", "position": [2.35, 0, -5.9], "yaw": 0.0,
                  "chair": None, "role": "spare"})

    routes = {
        "serviceHome": [2.9, 0, -5.9],
        "serviceEnd": [-3.58, 0, 1.99],
        "service": [[2.9, 0, -5.9], [2.9, 0, 1.0], [-2.6, 0, 1.0], [-2.6, 0, 1.6], [-2.9, 0, 2.6], [-3.66, 0, 2.38], [-3.58, 0, 1.99]],
        "arrival": [[2.6, 0, 7.45], [2.6, 0, 6.1], [2.6, 0, 4.8], [-3.0, 0, 4.8],
                    [-3.0, 0, 0.2], [-4.04, 0, 0.2], [-4.04, 0, 0.66]],
        "guest": [[2.6, 0, 7.45], [2.6, 0, 6.1], [2.6, 0, 4.8], [-3.0, 0, 4.8],
                  [-3.0, 0, 0.85], [-1.743, 0, 0.85], [-1.743, 0, 0.30]],
        "visitor": [[2.6, 0, 7.45], [2.6, 0, 6.1], [2.6, 0, 4.8], [-3.0, 0, 4.8],
                    [-3.0, 0, 0.2], [-3.42, 0, 0.45]],
        "restroom": [[0.31, 0, -2.64], [1.8, 0, -1.6], [2.9, 0, -1.0], [2.9, 0, 4.0],
                     [2.9, 0, 4.9], [4.4, 0, 4.9], [4.8, 0, 5.65]],
        "entrance": [[2.6, 0, 7.45], [2.6, 0, 6.1], [2.6, 0, 4.8], [-3.0, 0, 4.8],
                     [-3.0, 0, 0.85], [-1.743, 0, 0.85], [-1.743, 0, 0.30]],
    }

    player_seat = next(s for s in seats if s["id"] == "player_seat")
    date_seat = next(s for s in seats if s["id"] == "date_seat")

    # Place-setting tweaks: give the player's dinner plate a real >=2 cm gap
    # from the napkin/cutlery on both sides (and keep fork on napkin, knife
    # clear of spoon) so the served plate can rest centred without overlap.
    prop_offsets = {
        "cantina-napkin-1": (-.03, 0),
        "cantina-fork-1": (-.03, 0),
    }
    prop_records = []
    for record in live:
        obj = record["obj"]
        mn, mx = record["min"], record["max"]
        size = [round(mx[0] - mn[0], 4), round(mx[2] - mn[2], 4), round(mx[1] - mn[1], 4)]
        prop_position = game_pos(record["base_blender"][0], record["base_blender"][1],
                                 record["base_blender"][2])
        offset = prop_offsets.get(record["id"])
        if offset:
            prop_position = [round(prop_position[0] + offset[0], 4), prop_position[1],
                             round(prop_position[2] + offset[1], 4)]
        prop_records.append({
            "id": record["id"],
            "node": record["id"],
            "position": prop_position,
            "size": size,
            "grip": record["grip"],
            "kind": record["kind"],
            "material": record["material"],
            "breakSpeed": record["breakSpeed"],
            "edible": record["edible"],
            "mass": record["mass"],
        })

    props_anchor = {
        "table": "Mesa_Jogador",
        "center": next(t for t in tables if t["id"] == "Mesa_Jogador")["position"],
        "top": 0.767,
        "menu": [-3.55, 0.771, 1.55],
        "menuSize": [0.21, 0.022, 0.30],
    }

    colliders = []
    for table in tables:
        x, _, z = table["position"]
        w, _, d = table["size"]
        colliders.append({"type": "table-top", "id": table["id"], "position": [x, .742, z],
                          "size": [w, .05, d]})
        for dx in (-1, 1):
            for dz in (-1, 1):
                colliders.append({"type": "table-leg", "id": table["id"],
                                  "position": [x + dx * (w / 2 - .09), .36, z + dz * (d / 2 - .09)],
                                  "size": [.055, .72, .055]})
    for c in chairs:
        x, _, z = c["position"]
        colliders.append({"type": "chair-pad", "id": c["id"],
                          "position": [x, .44, z], "yaw": c["yaw"],
                          "size": [.44, .05, .46]})
        colliders.append({"type": "chair-back", "id": c["id"],
                          "position": [x - math.sin(c["yaw"]) * .215, .76,
                                       z - math.cos(c["yaw"]) * .215],
                          "yaw": c["yaw"], "size": [.44, .4, .06]})
    colliders.extend([
        {"type": "wall", "id": "north", "position": [0, 1.7, -7.86], "size": [10.4, 3.4, .3]},
        {"type": "wall", "id": "south-left", "position": [-1.85, 1.7, 6.48], "size": [6.7, 3.4, .3]},
        {"type": "wall", "id": "south-right", "position": [4.45, 1.7, 6.48], "size": [1.5, 3.4, .3]},
        {"type": "wall", "id": "west", "position": [-5.14, 1.7, -.72], "size": [.3, 3.4, 14.4]},
        {"type": "wall", "id": "east", "position": [5.14, 1.7, -.72], "size": [.3, 3.4, 14.4]},
        {"type": "bar", "id": "bar", "position": [2.65, .55, -6.95], "size": [4.2, 1.1, 1.5]},
        {"type": "banquette", "id": "banquette", "position": [4.68, .49, 1.63], "size": [.62, .98, 6.22]},
    ])

    layout = {
        "schemaVersion": 1,
        "source": "assets/source/scenarios/restaurante.blend",
        "transform": {"x": 0, "z": Z_OFFSET, "rotationY": 0,
                      "note": "x_game=x_blend, z_game=-y_blend-0.72"},
        "tableTop": 0.767,
        "playerSeat": player_seat,
        "dateSeat": date_seat,
        "tables": tables,
        "chairs": chairs,
        "seats": seats,
        "routes": routes,
        "props": prop_records,
        "propAnchor": props_anchor,
        "colliders": colliders,
        "lights": [
            {"id": "player-pendant", "position": [-4.05, 2.3, 1.28], "color": 0xffb676, "intensity": .72, "distance": 3.0},
            {"id": "family-pendant", "position": [.9, 2.3, -3.32], "color": 0xffb676, "intensity": .62, "distance": 3.2},
            {"id": "bar", "position": [2.65, 2.25, -6.5], "color": 0xffc07a, "intensity": .55, "distance": 3.4},
            {"id": "window-fill", "position": [-4.9, 2.1, -3.0], "color": 0x9cb7dc, "intensity": .9, "distance": 5.5},
        ],
        "bounds": {"minX": -5.2, "maxX": 5.2, "minZ": -8.0, "maxZ": 6.5, "floorY": 0},
        "stats": {"staticTriangles": static_tris, "liveTriangles": live_tris},
    }
    CONTENT.write_text(json.dumps(layout, indent=2) + "\n")
    print("LAYOUT", CONTENT)
    # Lossless packing (dedup/prune/weld/reorder + meshopt codec, no quantization).
    import subprocess
    subprocess.run(["node", str(ROOT / "scripts" / "optimize-assets.mjs"), "venues"], check=True)


if __name__ == "__main__":
    main()
