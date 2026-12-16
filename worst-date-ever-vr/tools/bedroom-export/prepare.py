"""Build the clean working copy of Pietra's bedroom.

Reads  : <repo>/quarto_v1.blend            (read-only source, never saved)
Writes : <repo>/assets/source/scenarios/bedroom.blend

Run with:
  blender -b --python tools/bedroom-export/prepare.py

What it does (see docs/pietra-bedroom/MAPPING.md for the full list):
  * applies modifiers, bakes rotations/scales into world-space meshes
  * fixes misplaced objects (Ventilador_Lampada, Mouse, beat-up Notebook)
  * trims wall/furniture interpenetrations and floating props
  * hollows Comoda / Criado_Mudo / Escrivaninha / Guarda_Roupa plinth so every
    drawer sits in a real cavity with clearance and can slide out
  * fixes the broken Guarda_Roupa shelf and adds a second short rail in the
    left bay so the 11 old wardrobe contents have somewhere to live
  * swaps the two Guarda_Roupa door handles back onto their own leaves
  * sets origins (drawers: front-centre; doors: hinge edge; rest: bbox centre)
  * stores the mean linear colour of every QT_* procedural material on the
    material as custom properties (export.py flattens them for glTF; the
    blend keeps the procedural look)
  * removes doubles, recalculates outward normals, optional lossless decimate
"""
import bpy
import bmesh
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from materials_lib import material_mean, srgb  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'quarto_v1.blend'
DST = ROOT / 'assets/source/scenarios/bedroom.blend'
DST.parent.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.open_mainfile(filepath=str(SRC))
scene = bpy.context.scene
view_layer = bpy.context.view_layer


def deselect_all():
    for o in bpy.context.selected_objects:
        o.select_set(False)


def apply_modifier(obj, mod_name):
    deselect_all()
    obj.select_set(True)
    view_layer.objects.active = obj
    with bpy.context.temp_override(object=obj, active_object=obj,
                                   selected_objects=[obj],
                                   selected_editable_objects=[obj]):
        bpy.ops.object.modifier_apply(modifier=mod_name)


def bake_world(obj):
    """Bake the full world transform into the mesh; object becomes identity."""
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    me = obj.data
    me.transform(obj.matrix_world)
    obj.parent = None
    obj.matrix_world.identity()
    obj.location = (0, 0, 0)
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)
    obj.delta_location = (0, 0, 0)
    obj.delta_rotation_euler = (0, 0, 0)
    obj.delta_scale = (1, 1, 1)
    me.update()


def bbox_of_verts(me, indices=None):
    if indices is None:
        indices = range(len(me.vertices))
    xs = [me.vertices[i].co.x for i in indices]
    ys = [me.vertices[i].co.y for i in indices]
    zs = [me.vertices[i].co.z for i in indices]
    return [min(xs), min(ys), min(zs)], [max(xs), max(ys), max(zs)]


def bbox(obj):
    return bbox_of_verts(obj.data)


def translate_obj(obj, dx=0, dy=0, dz=0):
    for v in obj.data.vertices:
        v.co.x += dx
        v.co.y += dy
        v.co.z += dz
    obj.data.update()


def remap_bbox(obj, xmin=None, xmax=None, ymin=None, ymax=None, zmin=None, zmax=None,
               indices=None):
    me = obj.data
    mn, mx = bbox_of_verts(me, indices)
    fx = fy = fz = None
    if xmin is not None or xmax is not None:
        a = mn[0] if xmin is None else xmin
        b = mx[0] if xmax is None else xmax
        fx = lambda x, a=a, b=b, lo=mn[0], hi=mx[0]: a + (x - lo) * (b - a) / (hi - lo)
    if ymin is not None or ymax is not None:
        a = mn[1] if ymin is None else ymin
        b = mx[1] if ymax is None else ymax
        fy = lambda y, a=a, b=b, lo=mn[1], hi=mx[1]: a + (y - lo) * (b - a) / (hi - lo)
    if zmin is not None or zmax is not None:
        a = mn[2] if zmin is None else zmin
        b = mx[2] if zmax is None else zmax
        fz = lambda z, a=a, b=b, lo=mn[2], hi=mx[2]: a + (z - lo) * (b - a) / (hi - lo)
    rng = range(len(me.vertices)) if indices is None else indices
    for i in rng:
        co = me.vertices[i].co
        if fx: co.x = fx(co.x)
        if fy: co.y = fy(co.y)
        if fz: co.z = fz(co.z)
    me.update()


def islands(obj):
    """Connected components of vertices -> list of sorted vertex index lists."""
    me = obj.data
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
    groups = {}
    for i in range(len(me.vertices)):
        groups.setdefault(find(i), []).append(i)
    return list(groups.values())


def island_info(obj, idxs):
    me = obj.data
    pts = [me.vertices[i].co for i in idxs]
    mn = [min(p[k] for p in pts) for k in range(3)]
    mx = [max(p[k] for p in pts) for k in range(3)]
    # material(s) of polygons touching these vertices
    vset = set(idxs)
    mats = set()
    for p in me.polygons:
        if p.vertices[0] in vset:
            if p.material_index < len(me.materials) and me.materials[p.material_index]:
                mats.add(me.materials[p.material_index].name)
    return mn, mx, mats


def find_island(obj, pred):
    out = []
    for idxs in islands(obj):
        mn, mx, mats = island_info(obj, idxs)
        if pred(mn, mx, mats):
            out.append((idxs, mn, mx, mats))
    return out


# ---------------------------------------------------------------------------
# 1. Apply modifiers and bake world transforms
# ---------------------------------------------------------------------------
for o in list(bpy.data.objects):
    if o.type == 'MESH':
        for mod in list(o.modifiers):
            apply_modifier(o, mod.name)
view_layer.update()
for o in list(bpy.data.objects):
    if o.type == 'MESH':
        bake_world(o)
view_layer.update()

# ---------------------------------------------------------------------------
# 2. Geometry fixes (all coordinates are now world-space, Z up, metres)
# ---------------------------------------------------------------------------

# --- misplaced objects -----------------------------------------------------
# Ceiling-fan lamp was sitting at the origin on the floor; hang it under the
# fan body (Ventilador_Corpo at 0.25, -0.1, 2.30; its local top touches 2.30).
translate_obj(bpy.data.objects['Ventilador_Lampada'], 0.25, -0.10, 2.228)
# Mouse had its mesh data pre-offset to (-world) so it landed at the origin;
# put it back on the desk top (z = 0.77) next to the keyboard.
mouse = bpy.data.objects['Mouse']
mn, mx = bbox(mouse)
center = [(mn[i] + mx[i]) / 2 for i in range(3)]
translate_obj(mouse, -0.58 - center[0], 2.12 - center[1], 0.78575 - center[2])
# Notebook was floating 18.5 mm above the dresser top (0.8545).
translate_obj(bpy.data.objects['Notebook'], 0, 0, -0.0185)
# Second biscuit floated above the plate and intersected the first one.
translate_obj(bpy.data.objects['Biscoito_2'], 0.02, 0.015, -0.008)
# Potted plant poked through the left curtain (move it to the middle of the
# clear sill span, still on the sill top).
translate_obj(bpy.data.objects['Planta_Vaso'], 0.10, -0.05, 0)
# Lava lamp sits on the sill too: pull it 15 mm away from the window frame.
translate_obj(bpy.data.objects['Luminaria_Lava'], 0, -0.015, 0)
# Fan pull cord ran through the glass lamp bowl (lamp radius 0.09 m around
# x=0.25): slide it 40 mm outward so it hangs clear of the bowl, still under
# the motor housing rim.
translate_obj(bpy.data.objects['Ventilador_Cordinha'], 0.04, 0, 0)

# --- desk / window sill clearance -----------------------------------------
# The 25 cm deep sill runs through the monitor screen; move the monitor and
# keyboard toward the user so everything tall stays in front of y = 2.25.
translate_obj(bpy.data.objects['Monitor'], 0, -0.16, 0)
translate_obj(bpy.data.objects['Teclado'], 0, -0.065, 0)
# Notebook stack cleared the plate at the plate's right edge (+65 mm X).
for name in ('Caderno_1', 'Caderno_2', 'Caderno_3'):
    translate_obj(bpy.data.objects[name], 0.065, 0, 0)
# Green folder overlapped the keyboard and notebook stack; put it front-right.
translate_obj(bpy.data.objects['Pasta_Verde'], 0.68, -0.10, 0)

# Sill: butt against the wall (was buried 5 cm into the north wall).
remap_bbox(bpy.data.objects['Peitoril'], ymin=2.25, ymax=2.50)
# Generic helper: replace a mesh by a union of beveled boxes (same material).
def rebuild_box_mesh(obj, boxes, mat_name, bevel_width=0.008, bevel_segments=2):
    verts, faces = [], []
    for (x0, x1, y0, y1, z0, z1) in boxes:
        o = len(verts)
        verts += [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                  (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        faces += [(o, o + 3, o + 2, o + 1), (o + 4, o + 5, o + 6, o + 7),
                  (o, o + 1, o + 5, o + 4), (o + 1, o + 2, o + 6, o + 5),
                  (o + 2, o + 3, o + 7, o + 6), (o + 3, o, o + 4, o + 7)]
    me = bpy.data.meshes.new(obj.name + '_clean')
    me.from_pydata(verts, [], faces)
    me.update()
    old = obj.data
    obj.data = me
    obj.data.materials.append(bpy.data.materials[mat_name])
    bpy.data.meshes.remove(old)
    mod = obj.modifiers.new(name='Bevel', type='BEVEL')
    mod.width = bevel_width
    mod.segments = bevel_segments
    mod.limit_method = 'ANGLE'
    apply_modifier(obj, mod.name)
    obj.data.update()


# Window frame: rebuilt as front casing (y 2.44..2.50, in front of the wall)
# + 15 mm rebate liner inside the wall opening (y 2.50..2.60) + mullions.
# The original frame boxes were 90 mm wide and 100 mm deep, so they buried
# 75 mm into the wall around the opening and dipped into the sill.
rebuild_box_mesh(bpy.data.objects['Janela_Moldura'], [
    # front casing ring (proud of the interior wall face y = 2.50)
    (-1.780, -0.220, 2.440, 2.500, 2.185, 2.275),   # head
    (-1.780, -0.220, 2.440, 2.500, 1.000, 1.055),   # sill rail (sits on sill)
    (-1.775, -1.685, 2.440, 2.500, 1.000, 2.250),   # left casing
    (-0.315, -0.225, 2.440, 2.500, 1.000, 2.250),   # right casing
    # rebate liner inside the wall opening x -1.7..-0.3, z 1.0..2.2
    (-1.700, -0.300, 2.500, 2.600, 2.185, 2.200),   # head liner
    (-1.700, -0.300, 2.500, 2.600, 1.000, 1.055),   # sill liner
    (-1.700, -1.685, 2.500, 2.600, 1.000, 2.200),   # left liner
    (-0.315, -0.300, 2.500, 2.600, 1.000, 2.200),   # right liner
    # mullions inside the opening
    (-1.030, -0.970, 2.490, 2.590, 1.000, 2.200),   # vertical
    (-1.700, -0.300, 2.490, 2.590, 1.725, 1.775),   # horizontal
], 'QT_Madeira_Escura', bevel_width=0.008, bevel_segments=2)

# Entrance door casing (Porta_Batente): the original jambs were 160 mm deep
# boxes that buried 80 mm into the wall around the opening. Keep the visible
# room-side casing (y 2.42..2.50): head + two jambs.
rebuild_box_mesh(bpy.data.objects['Porta_Batente'], [
    (1.070, 2.130, 2.420, 2.500, 2.100, 2.180),   # head casing
    (1.070, 1.150, 2.420, 2.500, 0.000, 2.180),   # left jamb
    (2.050, 2.130, 2.420, 2.500, 0.000, 2.180),   # right jamb
], 'QT_Creme', bevel_width=0.008, bevel_segments=2)

# Skirting boards: trim to butt against the door casing / side skirting and
# cut the south skirting behind the wardrobe plinth (it ran through the plinth).
remap_bbox(bpy.data.objects['Rodape_Norte_A'], xmin=-2.23, xmax=1.07)
remap_bbox(bpy.data.objects['Rodape_Norte_B'], xmin=2.13, xmax=2.23)
rebuild_box_mesh(bpy.data.objects['Rodape_Sul'], [
    (-2.230, -1.450, -2.500, -2.480, 0.0, 0.1),
    (-0.250, 2.230, -2.500, -2.480, 0.0, 0.1),
], 'QT_Rodape', bevel_width=0.004, bevel_segments=2)

# Curtains: raise bottom hem to just above the sill top (z = 1.005) so the
# curtain no longer passes through the sill; top stays on the rod rings.
for name in ('Cortina_Esq', 'Cortina_Dir'):
    o = bpy.data.objects[name]
    mn, mx = bbox(o)
    for v in o.data.vertices:
        v.co.z = 2.31 - (2.31 - v.co.z) * (2.31 - 1.005) / (2.31 - mn[2])
    o.data.update()

# --- walls / flush mounted pieces -----------------------------------------
for name, dx, dy in [
    ('Quadro_Lua', +0.125, -0.005),     # was 5 mm off south wall + collided with shelf
    ('Quadro_Por_do_Sol', +0.05, -0.005),
    ('Quadro_Gato', +0.06, +0.005),     # was 5 mm into south wall + overlapped Lua
    ('Quadro_Paisagem', -0.005, 0),     # 5 mm off west wall
    ('Quadro_Paisagem_Grande', +0.005, 0),
    ('Mural_Cortica', +0.0035, 0),      # 3.5 mm into west wall
    ('Espelho', +0.0035, 0),            # 3.5 mm off east wall
]:
    translate_obj(bpy.data.objects[name], dx, dy, 0)

# Comoda: pull it 20 mm off the wall so the carcass/legs stand in front of
# the north skirting (same depth as the baseboard) instead of cutting through
# it; its top slab poked 10 mm into the wall, so trim it to y = 2.48 too.
comoda = bpy.data.objects['Comoda']
translate_obj(comoda, 0, -0.02, 0)
translate_obj(bpy.data.objects['Notebook'], 0, -0.02, 0)
for idxs, mn, mx, mats in find_island(comoda, lambda mn, mx, m: mn[2] > 0.80):
    for i in idxs:
        co = comoda.data.vertices[i].co
        if co.y > 2.48:
            co.y = 2.48
    comoda.data.update()

# --- bed + bedding ---------------------------------------------------------
# Shift the whole bed assembly 10 mm off the south wall (in front of the
# skirting, 20 mm deep) instead of biting into the baseboard; then make the
# mattress/bedding stack rest exactly.
for name in ('Cama', 'Colchao', 'Edredom', 'Manta_Rosa',
             'Travesseiro_Branco', 'Travesseiro_Verde'):
    translate_obj(bpy.data.objects[name], 0, +0.01, 0)
# Mattress fits between headboard cushion (front -2.37) and footboard (-0.465),
# between the side rails (x 0.65..1.65), resting on the slats (z 0.35).
remap_bbox(bpy.data.objects['Colchao'], xmin=0.65, xmax=1.65,
           ymin=-2.37, ymax=-0.465, zmin=0.35, zmax=0.55)
remap_bbox(bpy.data.objects['Edredom'], zmin=0.55, zmax=0.60)
remap_bbox(bpy.data.objects['Manta_Rosa'], zmin=0.60, zmax=0.66)
for name in ('Travesseiro_Branco', 'Travesseiro_Verde'):
    mn, mx = bbox(bpy.data.objects[name])
    translate_obj(bpy.data.objects[name], 0, 0, 0.55 - mn[2])

# --- nightstand pushed back to the wall (was 4 cm off) --------------------
for name in ('Criado_Mudo', 'Criado_Mudo_Gaveta', 'Abajur', 'Celular', 'Despertador'):
    translate_obj(bpy.data.objects[name], 0, -0.04, 0)

# --- Guarda_Roupa: wall trims, shelf fix, extra rail ----------------------
gr = bpy.data.objects['Guarda_Roupa']
# top slab (z 2.03..2.07) and cap (z 2.07..2.09) overhung into the south wall
for idxs, mn, mx, mats in find_island(gr, lambda mn, mx, m: mn[2] > 2.0):
    for i in idxs:
        co = gr.data.vertices[i].co
        if co.y < -2.5:
            co.y = -2.5
    gr.data.update()
# plinth base started 10 mm off the wall; extend its back to -2.5
for idxs, mn, mx, mats in find_island(gr, lambda mn, mx, m: mx[2] < 0.2 and mn[0] < -1.4):
    for i in idxs:
        co = gr.data.vertices[i].co
        if co.y < -2.48:
            co.y = -2.5
    gr.data.update()
# broken shelf: 1.14 m wide centred at x=-1.15 so it stuck out of the left
# side by 27 cm and cut through the divider. It belongs to the left bay
# (x -1.42..-0.86): scale x to 0.558 m centred at x=-1.14.
for idxs, mn, mx, mats in find_island(
        gr, lambda mn, mx, m: 1.53 < mn[2] < 1.57 and mn[0] < -1.6 and 'QT_Madeira_Clara' in m):
    for i in idxs:
        co = gr.data.vertices[i].co
        co.x = -1.14 + (co.x + 1.15) * (0.558 / 1.14)
    gr.data.update()

# Extra short hanging rail in the left bay (part of Guarda_Roupa mesh,
# material QT_Latao) at z=1.48, y=-2.20, spanning x -1.42..-0.86.
bm = bmesh.new()
bm.from_mesh(gr.data)
mat_index = [m.name for m in gr.data.materials].index('QT_Latao')
segments = 16
radius = 0.012
x0, x1, cy, cz = -1.42, -0.86, -2.20, 1.48
ring0, ring1 = [], []
for k in range(segments):
    a = 2 * math.pi * k / segments
    dy, dz = radius * math.cos(a), radius * math.sin(a)
    ring0.append(bm.verts.new((x0, cy + dy, cz + dz)))
    ring1.append(bm.verts.new((x1, cy + dy, cz + dz)))
bm.verts.ensure_lookup_table()
for k in range(segments):
    k2 = (k + 1) % segments
    f = bm.faces.new((ring0[k], ring0[k2], ring1[k2], ring1[k]))
    f.material_index = mat_index
cap0 = bm.faces.new(list(reversed(ring0)))
cap0.material_index = mat_index
cap1 = bm.faces.new(ring1)
cap1.material_index = mat_index
bm.normal_update()
bm.to_mesh(gr.data)
bm.free()
gr.data.update()

# --- wardrobe doors: handles were swapped between leaves + floating -------
def fix_door_handles():
    esq = bpy.data.objects['Guarda_Roupa_Porta_Esq']
    dr = bpy.data.objects['Guarda_Roupa_Porta_Dir']
    for obj, dx in ((esq, -0.12), (dr, +0.12)):
        for idxs, mn, mx, mats in find_island(
                obj, lambda mn, mx, m: 'QT_Latao' in m and 0.9 < mn[2] < 1.1 and mx[2] < 1.4):
            for i in idxs:
                obj.data.vertices[i].co.x += dx
        obj.data.update()
    # handle depth: seat on door front face y = -1.8755 (was 5.5 mm proud)
    for obj in (esq, dr):
        for idxs, mn, mx, mats in find_island(
                obj, lambda mn, mx, m: 'QT_Latao' in m and 0.9 < mn[2] < 1.1 and mx[2] < 1.4):
            for i in idxs:
                obj.data.vertices[i].co.y -= 0.0055
        # shorten decorative strip so it no longer runs behind the handle
        for idxs, mn, mx, mats in find_island(
                obj, lambda mn, mx, m: 'QT_Verde_Escuro' in m and mn[2] > 1.15 and mx[2] < 1.25):
            for i in idxs:
                co = obj.data.vertices[i].co
                if obj is esq:
                    if co.x > -0.925:
                        co.x = -0.925
                else:
                    if co.x < -0.775:
                        co.x = -0.775
        obj.data.update()

fix_door_handles()

# ---------------------------------------------------------------------------
# 3. Hollow carcasses (boolean cavities for every drawer)
# ---------------------------------------------------------------------------
def make_box(name, x0, x1, y0, y1, z0, z1):
    me = bpy.data.meshes.new(name)
    verts = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
             (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5),
             (2, 3, 7, 6), (3, 0, 4, 7)]
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def cut_boxes(obj, boxes):
    for i, (x0, x1, y0, y1, z0, z1) in enumerate(boxes):
        cutter = make_box(f'_cut_{obj.name}_{i}', x0, x1, y0, y1, z0, z1)
        mod = obj.modifiers.new(name=f'Cavity{i}', type='BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.solver = 'EXACT'
        mod.object = cutter
        apply_modifier(obj, mod.name)
        bpy.data.objects.remove(cutter, do_unlink=True)
    obj.data.update()


def cut_carcass_island(obj, pred, boxes):
    """Cut cavities only in the matching island; leave every other island of
    the multi-part mesh untouched (the Boolean modifier rewrites the whole
    evaluated mesh and drops/topology-merges unrelated overlapping islands)."""
    found = find_island(obj, pred)
    assert len(found) == 1, f'{obj.name}: expected 1 matching island, got {len(found)}'
    iset = set(found[0][0])
    island_mat = sorted(found[0][3])[0]
    mat_idx = [m.name for m in obj.data.materials].index(island_mat)

    # temp object with just the target island
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(v.index in iset for v in f.verts)],
                     context='FACES')
    tmp_me = bpy.data.meshes.new(f'_island_{obj.name}')
    bm.to_mesh(tmp_me)
    bm.free()
    for m in obj.data.materials:
        tmp_me.materials.append(m)
    tmp = bpy.data.objects.new(f'_island_{obj.name}', tmp_me)
    scene.collection.objects.link(tmp)

    # remove the island from the original
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.index in iset for v in f.verts)],
                     context='FACES')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

    cut_boxes(tmp, boxes)

    # append the cut island back into obj
    bm_dst = bmesh.new()
    bm_dst.from_mesh(obj.data)
    bm_src = bmesh.new()
    bm_src.from_mesh(tmp.data)
    vmap = {}
    for v in bm_src.verts:
        vmap[v.index] = bm_dst.verts.new(v.co)
    bm_dst.verts.ensure_lookup_table()
    for f in bm_src.faces:
        nf = bm_dst.faces.new([vmap[v.index] for v in f.verts])
        nf.material_index = mat_idx
        nf.smooth = f.smooth
    bm_src.free()
    bm_dst.normal_update()
    bm_dst.to_mesh(obj.data)
    bm_dst.free()
    obj.data.update()
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.meshes.remove(tmp_me)


# Criado_Mudo (shifted -0.04 Y): body x 0.08..0.52, y -2.48..-2.10, z 0.42..0.62
cut_carcass_island(
    bpy.data.objects['Criado_Mudo'],
    lambda mn, mx, m: abs(mn[0] - 0.08) < 1e-3 and abs(mx[2] - 0.62) < 1e-3 and 'QT_Verde_Pintado' in m,
    [(0.110, 0.490, -2.425, -2.00, 0.446, 0.574)])
# Comoda body x 0.15..0.95, y 2.05..2.5, z 0.08..0.82
cut_carcass_island(
    bpy.data.objects['Comoda'],
    lambda mn, mx, m: abs(mn[0] - 0.15) < 1e-3 and abs(mx[2] - 0.82) < 1e-3 and 'QT_Verde_Pintado' in m,
    [(0.190, 0.910, 1.980, 2.420, 0.486, 0.734),   # upper drawer (Gaveta_1)
     (0.190, 0.910, 1.980, 2.420, 0.166, 0.414)])  # lower drawer (Gaveta_2)
# Escrivaninha pedestal x -1.74..-1.28, y 1.85..2.46, z 0.01..0.72
cut_carcass_island(
    bpy.data.objects['Escrivaninha'],
    lambda mn, mx, m: abs(mn[0] + 1.74) < 1e-3 and abs(mx[2] - 0.72) < 1e-3 and 'QT_Verde_Pintado' in m,
    [(-1.710, -1.310, 1.800, 2.402, 0.511, 0.669),  # Gaveta_1 (top)
     (-1.710, -1.310, 1.800, 2.402, 0.291, 0.449),  # Gaveta_2 (middle)
     (-1.710, -1.310, 1.800, 2.402, 0.061, 0.219)])  # Gaveta_3 (bottom)
# Guarda_Roupa plinth x -1.45..-0.25, y -2.5..-1.91, z 0..0.18
cut_carcass_island(
    gr,
    lambda mn, mx, m: abs(mn[0] + 1.45) < 1e-3 and abs(mx[2] - 0.18) < 1e-3 and 'QT_Verde_Pintado' in m,
    [(-1.410, -0.290, -2.415, -1.85, 0.031, 0.129)])

# ---------------------------------------------------------------------------
# 4. Mesh cleanup: remove doubles, recalc normals outward
# ---------------------------------------------------------------------------
SKIP_RECALC = {'Cortina_Esq', 'Cortina_Dir'}  # single-sided cloth sheets
for o in list(bpy.data.objects):
    if o.type != 'MESH':
        continue
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if o.name not in SKIP_RECALC:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.update()

# ---------------------------------------------------------------------------
# 5. Optional lossless decimation of hidden-detail heavy meshes
# ---------------------------------------------------------------------------
DECIMATE = {
    'Varao_Cortina': 0.30,   # 12 tiny curtain rings (768 tris each) + finials
    'Teclado': 0.35,         # 48 keycaps (188 tris each) on a 42 cm keyboard
    'Planta_Vaso': 0.50,     # 7 smooth leaf blobs + pot on the sill
}
for name, ratio in DECIMATE.items():
    o = bpy.data.objects[name]
    mod = o.modifiers.new(name='Decimate', type='DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    apply_modifier(o, mod.name)
    o.data.update()

# Curtain rod brackets (part of Varao_Cortina mesh, material QT_Preto):
# the 1.9 m rod floated ~10 cm off the north wall with no supports.
vc = bpy.data.objects['Varao_Cortina']
bm = bmesh.new()
bm.from_mesh(vc.data)
preto_idx = [m.name for m in vc.data.materials].index('QT_Preto')
for (x0, x1) in ((-1.866, -1.854), (-0.146, -0.134)):
    y0, y1, z0, z1 = 2.392, 2.500, 2.318, 2.342
    vs = [bm.verts.new(c) for c in (
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1))]
    for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
              (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        face = bm.faces.new([vs[i] for i in f])
        face.material_index = preto_idx
bm.normal_update()
bm.to_mesh(vc.data)
bm.free()
vc.data.update()

# ---------------------------------------------------------------------------
# 6. Set object origins
# ---------------------------------------------------------------------------
OPENABLE_PIVOTS = {
    # drawers: front-centre (outer face of drawer front, handle attach plane)
    'Criado_Mudo_Gaveta': (0.30, -2.08, 0.52),
    'Comoda_Gaveta_1': (0.55, 2.01, 0.62),
    'Comoda_Gaveta_2': (0.55, 2.01, 0.30),
    'Escrivaninha_Gaveta_1': (-1.51, 1.83, 0.60),
    'Escrivaninha_Gaveta_2': (-1.51, 1.83, 0.38),
    'Escrivaninha_Gaveta_3': (-1.51, 1.83, 0.15),
    'Guarda_Roupa_Gaveta': (-0.85, -1.89, 0.09),
    # doors: vertical hinge edge at mid height (leaf thickness centre)
    'Guarda_Roupa_Porta_Esq': (-1.445, -1.888, 1.115),
    'Guarda_Roupa_Porta_Dir': (-0.255, -1.888, 1.115),
    # entrance door: hinge edge (left jamb), mid height
    'Porta': (1.155, 2.47, 1.05),
}


def set_origin(obj, p):
    me = obj.data
    for v in me.vertices:
        v.co.x -= p[0]
        v.co.y -= p[1]
        v.co.z -= p[2]
    me.update()
    obj.location = p
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)


view_layer.update()
for o in list(bpy.data.objects):
    if o.type != 'MESH':
        continue
    if o.name in OPENABLE_PIVOTS:
        set_origin(o, OPENABLE_PIVOTS[o.name])
    else:
        mn, mx = bbox(o)
        set_origin(o, tuple((mn[i] + mx[i]) / 2 for i in range(3)))

# ---------------------------------------------------------------------------
# 7. Materials: record mean colour, set single-sided where safe
# ---------------------------------------------------------------------------
DOUBLE_SIDED = {'QT_Vidro', 'QT_Cortina', 'QT_Ceu'}
for m in bpy.data.materials:
    if not m.name.startswith('QT_'):
        continue
    info = material_mean(m)
    m['qt_linear'] = info['linear']
    m['qt_srgb'] = info['srgb']
    m['qt_roughness'] = info['roughness']
    m['qt_metallic'] = info['metallic']
    m['qt_alpha'] = info['alpha']
    m['qt_emission'] = info['emission']
    m['qt_em_strength'] = info['em_strength']
    m.use_backface_culling = m.name not in DOUBLE_SIDED

# ---------------------------------------------------------------------------
# 8. Scene defaults for evidence renders (960x720 Eevee)
# ---------------------------------------------------------------------------
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 960
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
view_layer.update()

bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backup
bpy.ops.wm.save_as_mainfile(filepath=str(DST))
print('SAVED', DST)
print('OBJECTS', len([o for o in bpy.data.objects if o.type == 'MESH']))
tri_total = 0
for o in sorted(bpy.data.objects, key=lambda o: o.name):
    if o.type == 'MESH':
        t = sum(len(p.vertices) - 2 for p in o.data.polygons)
        tri_total += t
print('TRIS_TOTAL', tri_total)
