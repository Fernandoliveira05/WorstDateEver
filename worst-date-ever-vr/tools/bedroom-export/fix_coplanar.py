"""Eliminate coplanar face overlaps / face-to-face contacts in bedroom.blend.

Run with:
  blender -b --python tools/bedroom-export/fix_coplanar.py

Reads/writes assets/source/scenarios/bedroom.blend (run after upgrade.py).
What it does:
  1. Rebuilds the room shell (walls, floor, ceiling) as non-overlapping boxes
     (wall corners tiled, floor/ceiling inset, 0.8 mm floor/ceiling gaps).
  2. Rebuilds window frame / entrance casing / skirting as clean, non-
     overlapping parts with 0.8 mm clearances from walls, floor and each
     other; rebuilds window glass inset in the liner.
  3. Applies explicit micro-gaps (0.8-2.7 mm) for wall-mounted / resting
     props (art frames & mirror already carry a 0.8 mm gap from upgrade.py).
  4. Runs an island-level coplanar-overlap solver on the remaining
     multi-island source meshes (wardrobe, drawers, bed, chair, basket,
     corkboard, small props): any two islands whose faces are coplanar within
     0.5 mm and overlap are separated by a 0.9 mm shift of the smaller island
     along the contact normal (iterated until zero conflicts).
  5. Re-centres node origins to the AABB centre for non-pivot nodes.
"""
import bpy
import bmesh
import importlib.util
import math
import sys
from pathlib import Path
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BLEND = ROOT / 'assets/source/scenarios/bedroom.blend'

spec = importlib.util.spec_from_file_location('audit_zfight', str(HERE / 'audit_zfight.py'))
az = importlib.util.module_from_spec(spec)
spec.loader.exec_module(az)

bpy.ops.wm.open_mainfile(filepath=str(BLEND))
scene = bpy.context.scene
view_layer = bpy.context.view_layer

GAP = 0.0008          # gap for structural edges / resting props
ISLAND_GAP = 0.0009   # micro shift for coplanar island conflicts
DIST_TOL = 0.0005


def deselect_all():
    for o in bpy.context.selected_objects:
        o.select_set(False)


def apply_modifier(obj, mod_name):
    deselect_all()
    obj.select_set(True)
    view_layer.objects.active = obj
    with bpy.context.temp_override(object=obj, active_object=obj,
                                   selected_objects=[obj], selected_editable_objects=[obj]):
        bpy.ops.object.modifier_apply(modifier=mod_name)


def set_mesh(obj, verts, faces, mat_name=None, pivot=None, bevel=0.0, bevel_segs=2):
    me = bpy.data.meshes.new(obj.name + '_fix')
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.update()
    mat = bpy.data.materials.get(mat_name) if mat_name else (obj.data.materials[0] if obj.data.materials else None)
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = False
    old = obj.data
    obj.data = me
    obj.matrix_world.identity()
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)
    if old and old.users == 0:
        bpy.data.meshes.remove(old)
    if bevel > 0:
        mod = obj.modifiers.new('Bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = bevel_segs
        mod.limit_method = 'ANGLE'
        mod.angle_limit = math.radians(40)
        apply_modifier(obj, mod.name)
    me = obj.data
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
    obj.parent = None
    return obj


def boxes_mesh(boxes):
    verts, faces = [], []
    for (x0, x1, y0, y1, z0, z1) in boxes:
        assert x1 > x0 and y1 > y0 and z1 > z0, (x0, x1, y0, y1, z0, z1)
        o = len(verts)
        verts += [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                  (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        faces += [(o + 0, o + 3, o + 2, o + 1), (o + 4, o + 5, o + 6, o + 7),
                  (o + 0, o + 1, o + 5, o + 4), (o + 1, o + 2, o + 6, o + 5),
                  (o + 2, o + 3, o + 7, o + 6), (o + 6, o + 7, o + 4, o + 5)[:0] or (o + 3, o + 0, o + 4, o + 7)]
    return verts, faces


def rebuild_boxes(name, boxes, mat_name=None, bevel=0.0, pivot=None):
    verts, faces = boxes_mesh(boxes)
    return set_mesh(bpy.data.objects[name], verts, faces, mat_name=mat_name, pivot=pivot,
                    bevel=bevel)


def prism_bar(name, axis, lo, hi, u0, u1, v0, v1, chamfer, mat_name='QT_Rodape'):
    """Extruded octagonal (chamfered) bar. axis 'x': (u,v)=(y,z); 'y': (u,v)=(x,z)."""
    c = chamfer
    sec = [(u0 + c, v0), (u1 - c, v0), (u1, v0 + c), (u1, v1 - c),
           (u1 - c, v1), (u0 + c, v1), (u0, v1 - c), (u0, v0 + c)]
    verts = []
    for a in (lo, hi):
        for (u, v) in sec:
            verts.append((a, u, v) if axis == 'x' else (u, a, v))
    n = len(sec)
    faces = []
    # end caps (fan-less n-gon; Blender triangulates)
    faces.append(tuple(range(n)))                       # lo cap
    faces.append(tuple(range(2 * n - 1, n - 1, -1)))    # hi cap
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    obj = bpy.data.objects[name]
    set_mesh(obj, verts, faces, mat_name=mat_name)
    # make sure normals point outward
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return obj


# ---------------------------------------------------------------------------
# 1. Room shell (non-overlapping boxes, interior envelope, 0.8 mm gaps)
# ---------------------------------------------------------------------------
SHELL = {
    'Parede_Leste':            [(2.25, 2.37, -2.50, 2.50, 0.0, 2.70)],
    'Parede_Oeste':            [(-2.37, -2.25, -2.50, 2.50, 0.0, 2.70)],
    'Parede_Sul':              [(-2.25, 2.25, -2.62, -2.50, 0.0, 2.70)],
    'Parede_Norte_A':          [(-2.25, -1.7008, 2.50, 2.62, 0.0, 2.70)],
    'Parede_Norte_B':          [(-0.30, 1.1492, 2.50, 2.62, 0.0, 2.70)],
    'Parede_Norte_C':          [(2.05, 2.25, 2.50, 2.62, 0.0, 2.70)],
    'Parede_Norte_SobJanela':  [(-1.70, -0.3008, 2.50, 2.62, 0.0, 1.00)],
    'Parede_Norte_SobreJanela': [(-1.70, -0.3008, 2.50, 2.62, 2.20, 2.70)],
    'Parede_Norte_SobrePorta': [(1.15, 2.0492, 2.50, 2.62, 2.10, 2.70)],
    'Piso':                    [(-2.25, 2.25, -2.50, 2.50, -0.1008, -0.0008)],
    'Teto':                    [(-2.25, 2.25, -2.50, 2.50, 2.7008, 2.8008)],
}
for name, boxes in SHELL.items():
    rebuild_boxes(name, boxes, mat_name='QT_Parede_Lilas' if name.startswith('Parede') else
                  ('QT_Piso' if name == 'Piso' else 'QT_Teto'))
    # keep the source file's smooth-shaded shell look (the 8-vertex source
    # boxes were smooth-shaded, giving the authored soft wall/ceiling gradient)
    for p in bpy.data.objects[name].data.polygons:
        p.use_smooth = True


# ---------------------------------------------------------------------------
# 1b. Extend the Comoda cavities 22 mm further back (prepare.py cut ended at
#     y=2.420, 16 mm short of the drawer tray back board at y=2.436; the next
#     back wall is now at y=2.445 giving 9 mm real clearance, matching the
#     other carcasses).  Done before the island solver.
# ---------------------------------------------------------------------------
def make_cutter(name, x0, x1, y0, y1, z0, z1):
    me = bpy.data.meshes.new(name)
    verts = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
             (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def boolean_cut(obj, boxes, prefix):
    for i, (x0, x1, y0, y1, z0, z1) in enumerate(boxes):
        cutter = make_cutter(f'_cut_{prefix}_{i}', x0, x1, y0, y1, z0, z1)
        mod = obj.modifiers.new(name=f'{prefix}{i}', type='BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.solver = 'EXACT'
        mod.object = cutter
        apply_modifier(obj, mod.name)
        bpy.data.objects.remove(cutter, do_unlink=True)
    obj.data.update()


comoda = bpy.data.objects['Comoda']
boolean_cut(comoda, [
    (0.190, 0.910, 2.400, 2.445, 0.486, 0.734),
    (0.190, 0.910, 2.400, 2.445, 0.166, 0.414),
], 'ComodaCavity')
print('COMODA cavity extended to y=2.445')


# ---------------------------------------------------------------------------
# 2. Window frame, glass, entrance casing, skirting
# ---------------------------------------------------------------------------
WIN_BOXES = [
    # front casing ring (room side, 0.8 mm off wall face y=2.50, 0.8 mm part gaps)
    (-1.780, -0.220, 2.440, 2.4992, 2.185, 2.275),    # head
    (-1.780, -0.220, 2.440, 2.4992, 1.0008, 1.055),   # sill rail
    (-1.780, -1.685, 2.440, 2.4992, 1.0558, 2.1842),  # left casing
    (-0.315, -0.220, 2.440, 2.4992, 1.0558, 2.1842),  # right casing
    # rebate liner inside the wall opening (0.8 mm off reveals)
    (-1.6992, -0.3008, 2.5008, 2.600, 2.185, 2.1992),
    (-1.6992, -0.3008, 2.5008, 2.600, 1.0008, 1.055),
    (-1.6992, -1.685, 2.5008, 2.600, 1.0558, 2.1842),
    (-0.315, -0.3008, 2.5008, 2.600, 1.0558, 2.1842),
    # mullions in front of the glass (0.8 mm clearances)
    (-1.028, -0.972, 2.4908, 2.5442, 1.0558, 2.1842),   # vertical
    (-1.6842, -1.0288, 2.4908, 2.5442, 1.724, 1.776),  # horizontal left
    (-0.9712, -0.3158, 2.4908, 2.5442, 1.724, 1.776),  # horizontal right
]
rebuild_boxes('Janela_Moldura', WIN_BOXES, mat_name='QT_Madeira_Escura', bevel=0.003)
# glass inset 1.5 mm from reveals, 0.8 mm behind the mullions
rebuild_boxes('Janela_Vidro', [(-1.6985, -0.3015, 2.545, 2.555, 1.0015, 2.1985)],
              mat_name='QT_Vidro', pivot=(-1.0, 2.55, 1.6))

DOOR_CASING = [
    (1.070, 2.130, 2.420, 2.4992, 2.100, 2.180),   # head
    (1.070, 1.150, 2.420, 2.4992, 0.000, 2.0992),  # left jamb
    (2.050, 2.130, 2.420, 2.4992, 0.000, 2.0992),  # right jamb
]
rebuild_boxes('Porta_Batente', DOOR_CASING, mat_name='QT_Creme', bevel=0.003)

# skirting: 19 mm thick, 0.8 mm clear of walls/floor/casings/each other/furniture
# east skirting split around the mirror (mirror Blender y 0.02..0.68, 0.8 mm gaps)
sv_e, sf_e = [], []
for (ya, yb) in [(-2.4992, 0.0192), (0.6808, 2.4992)]:
    v, f = [], []
    c = 0.003
    sec = [(2.2308 + c, 0 + c), (2.2492 - c, 0 + c), (2.2492, 0 + c * 2), (2.2492, 0.1 - c),
           (2.2492 - c, 0.1), (2.2308 + c, 0.1), (2.2308, 0.1 - c), (2.2308, 0 + c * 2)]
    for yy in (ya, yb):
        for (xx, zz) in sec:
            v.append((xx, yy, zz))
    n = len(sec)
    f.append(tuple(range(n)))
    f.append(tuple(range(2 * n - 1, n - 1, -1)))
    for i in range(n):
        j = (i + 1) % n
        f.append((i, j, n + j, n + i))
    o = len(sv_e)
    sv_e += v
    sf_e += [tuple(o + i for i in face) for face in f]
set_mesh(bpy.data.objects['Rodape_Leste'], sv_e, sf_e, mat_name='QT_Rodape')
bm = bmesh.new()
bm.from_mesh(bpy.data.objects['Rodape_Leste'].data)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(bpy.data.objects['Rodape_Leste'].data)
bm.free()
prism_bar('Rodape_Oeste', 'y', -2.4992, 2.4992, -2.2492, -2.2308, 0.0, 0.1, 0.003)
prism_bar('Rodape_Norte_A', 'x', -2.2300, 1.0692, 2.4808, 2.4992, 0.0, 0.1, 0.003)
prism_bar('Rodape_Norte_B', 'x', 2.1308, 2.2300, 2.4808, 2.4992, 0.0, 0.1, 0.003)
# south skirting split around wardrobe plinth (x -1.45..-0.25)
sv, sf = [], []
for (xa, xb) in [(-2.2300, -1.4508), (-0.2492, 2.2300)]:
    v, f = [], []
    c = 0.003
    sec = [(-2.4992 + c, 0 + c), (-2.4808 - c, 0 + c), (-2.4808, 0 + c * 2), (-2.4808, 0.1 - c),
           (-2.4808 - c, 0.1), (-2.4992 + c, 0.1), (-2.4992, 0.1 - c), (-2.4992, 0 + c * 2)]
    # cross-section in (y,z) -> use prism_bar-like construction along x
    for x in (xa, xb):
        for (yy, zz) in sec:
            v.append((x, yy, zz))
    n = len(sec)
    f.append(tuple(range(n)))
    f.append(tuple(range(2 * n - 1, n - 1, -1)))
    for i in range(n):
        j = (i + 1) % n
        f.append((i, j, n + j, n + i))
    o = len(sv)
    sv += v
    sf += [tuple(o + i for i in face) for face in f]
set_mesh(bpy.data.objects['Rodape_Sul'], sv, sf, mat_name='QT_Rodape')
bm = bmesh.new()
bm.from_mesh(bpy.data.objects['Rodape_Sul'].data)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(bpy.data.objects['Rodape_Sul'].data)
bm.free()

# peitoril: 0.8 mm off the north wall into the room (-Y Blender)
bpy.data.objects['Peitoril'].location.y -= GAP


# ---------------------------------------------------------------------------
# 4. Island-level coplanar-overlap solver for remaining source meshes
# ---------------------------------------------------------------------------
SKIP_SOLVER = {
    'Exterior_Ceu', 'Piso', 'Teto', 'Janela_Moldura', 'Janela_Vidro', 'Porta_Batente',
    'Rodape_Leste', 'Rodape_Oeste', 'Rodape_Norte_A', 'Rodape_Norte_B', 'Rodape_Sul',
    'Quadro_Gato', 'Quadro_Lua', 'Quadro_Paisagem', 'Quadro_Paisagem_Grande',
    'Quadro_Por_do_Sol', 'Espelho', 'Colchao', 'Edredom', 'Manta_Rosa',
    'Travesseiro_Branco', 'Travesseiro_Verde', 'Cortina_Esq', 'Cortina_Dir', 'Tapete',
    'Ventilador_Pas', 'Ventilador_Cordinha',
}


def object_triangles(obj):
    me = obj.data
    me.calc_loop_triangles()
    mw = obj.matrix_world
    R = mw.to_3x3()
    t = mw.translation
    nt = len(me.loop_triangles)
    if nt == 0:
        return None
    coords = [mw @ v.co for v in me.vertices]
    tris = []
    for lt in me.loop_triangles:
        a, b, c = [coords[i] for i in lt.vertices]
        tris.append((a, b, c))
    return tris


def solver_islands(obj, max_passes=18, max_total_shift=0.020):
    me = obj.data
    n_v = len(me.vertices)
    if n_v == 0:
        return 0, 0
    parent = list(range(n_v))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for e in me.edges:
        a, b = find(e.vertices[0]), find(e.vertices[1])
        if a != b:
            parent[b] = a
    comp = {}
    for i in range(n_v):
        comp.setdefault(find(i), []).append(i)
    roots = sorted(comp.keys())
    if len(roots) < 2:
        return 0, 0
    root_to_idx = {r: i for i, r in enumerate(roots)}
    vert_island = [0] * n_v
    for r, idxs in comp.items():
        ii = root_to_idx[r]
        for i in idxs:
            vert_island[i] = ii
    me.calc_loop_triangles()
    tri_isl = []
    for lt in me.loop_triangles:
        tri_isl.append(vert_island[lt.vertices[0]])
    built = obj.data
    mw = obj.matrix_world.copy()
    R = mw.to_3x3()
    Rinv = R.inverted()
    t = mw.translation
    n_isl = len(roots)
    total_shift = [0.0] * n_isl
    total_conflicts = 0
    passes_used = 0

    for p in range(max_passes):
        coords = [mw @ v.co for v in built.vertices]
        isl_tris = [[] for _ in range(n_isl)]
        for lt, ii in zip(built.loop_triangles, tri_isl):
            a, b, c = [coords[i] for i in lt.vertices]
            va, vb, vc = Vector(a), Vector(b), Vector(c)
            nrm = (vb - va).cross(vc - va)
            ln = nrm.length
            if ln < 1e-12:
                continue
            nrm = nrm / ln
            isl_tris[ii].append((va, vb, vc, nrm))
        # numpy per-island arrays
        isl_data = []
        for ii in range(n_isl):
            ts = isl_tris[ii]
            if not ts:
                isl_data.append(None)
                continue
            A = np.array([[[t_[0].x, t_[0].y, t_[0].z], [t_[1].x, t_[1].y, t_[1].z],
                           [t_[2].x, t_[2].y, t_[2].z]] for t_ in ts], dtype=np.float64)
            N = np.array([[t_[3].x, t_[3].y, t_[3].z] for t_ in ts], dtype=np.float64)
            isl_data.append((A, N, A.reshape(-1, 3).min(axis=0), A.reshape(-1, 3).max(axis=0),
                             A.mean(axis=1), len(comp[roots[ii]])))
        # island sizes (surface area proxy) for choosing the movable island
        isl_area = []
        for ii in range(n_isl):
            d = isl_data[ii]
            if d is None:
                isl_area.append(0.0)
                continue
            A = d[0]
            ar = 0.5 * np.linalg.norm(np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]), axis=1).sum()
            isl_area.append(ar)

        shifts = {}
        conflicts = 0
        for i in range(n_isl):
            di = isl_data[i]
            if di is None:
                continue
            Ai, Ni, bmin_i, bmax_i, cen_i, _ = di
            for j in range(i + 1, n_isl):
                dj = isl_data[j]
                if dj is None:
                    continue
                Aj, Nj, bmin_j, bmax_j, cen_j, _ = dj
                if (bmax_i < bmin_j - 1e-9).any() or (bmax_j < bmin_i - 1e-9).any():
                    continue
                # triangle AABB overlap candidates
                amin = Ai.min(axis=1)
                amax = Ai.max(axis=1)
                bmin = Aj.min(axis=1)
                bmax = Aj.max(axis=1)
                ov = np.all((amax[:, None, :] >= bmin[None, :, :] - 1e-9) &
                            (bmax[None, :, :] >= amin[:, None, :] - 1e-9), axis=2)
                if not ov.any():
                    continue
                ai_idx, bj_idx = np.nonzero(ov)
                best = None
                for a_i, b_j in zip(ai_idx, bj_idx):
                    dot = float(np.dot(Ni[a_i], Nj[b_j]))
                    if abs(dot) < 0.998:
                        continue
                    p0 = Ai[a_i, 0]
                    # plane distance
                    if abs(float(np.dot(Ni[a_i], Aj[b_j, 0] - p0))) >= DIST_TOL:
                        continue
                    n1 = Ni[a_i]
                    u, v = plane_basis(n1)
                    t1 = np.stack([Ai[a_i] @ u, Ai[a_i] @ v], axis=1)
                    t2 = np.stack([Aj[b_j] @ u, Aj[b_j] @ v], axis=1)
                    if (t1.max(axis=0) < t2.min(axis=0) - 1e-9).any() or \
                       (t2.max(axis=0) < t1.min(axis=0) - 1e-9).any():
                        continue
                    area = az.tri_overlap_area(t1, t2)
                    if area > 1e-6:
                        if best is None or area > best[0]:
                            best = (area, Ni[a_i], Nj[b_j],
                                    (Ai[a_i].mean(axis=0) + Aj[b_j].mean(axis=0)) / 2)
                if best is None:
                    continue
                conflicts += 1
                area, nAi, nBj, p = best
                # choose movable island: smaller surface area (tie -> j)
                move_i = isl_area[i] <= isl_area[j] * 0.999
                if move_i:
                    M, O = i, j
                    nM, nO = nAi, nBj
                    cenM, cenO = cen_i.mean(axis=0), cen_j.mean(axis=0)
                else:
                    M, O = j, i
                    nM, nO = nBj, nAi
                    cenM, cenO = cen_j.mean(axis=0), cen_i.mean(axis=0)
                if M in shifts:
                    continue
                if total_shift[M] >= max_total_shift:
                    continue
                if float(np.dot(nM, nO)) > 0.0:
                    # same-facing: push the movable face outward along its normal
                    vec = nM * ISLAND_GAP
                else:
                    # opposite-facing: move away from the other island (behind its own face)
                    vec = -nM * ISLAND_GAP
                # avoid moving a huge structural island in the wrong direction:
                # (the surface-area test already picks the small part)
                shifts[M] = vec
        if not shifts:
            break
        passes_used += 1
        total_conflicts += conflicts
        inv3 = Rinv
        for M, vec in shifts.items():
            vloc = inv3 @ Vector((vec[0], vec[1], vec[2]))
            for vi in comp[roots[M]]:
                built.vertices[vi].co += vloc
            total_shift[M] += ISLAND_GAP
        built.update()
        mw = obj.matrix_world.copy()
        R = mw.to_3x3()
        Rinv = R.inverted()
    return total_conflicts, passes_used


def plane_basis(n):
    if abs(n[2]) < 0.9:
        u = np.cross(n, np.array([0.0, 0.0, 1.0]))
    else:
        u = np.cross(n, np.array([0.0, 1.0, 0.0]))
    u /= np.linalg.norm(u)
    v = np.cross(n, u)
    return u, v


import numpy as np  # noqa: E402


def pre_offset_chair_arms():
    """The 5 metal star-base arms are identical plates intersecting at the
    hub with coplanar top/bottom faces.  Give each arm a distinct 0.9 mm
    vertical offset so no two arms share a plane."""
    obj = bpy.data.objects['Cadeira_Escritorio']
    me = obj.data
    mw = obj.matrix_world.copy()
    inv = mw.inverted()
    n_v = len(me.vertices)
    parent = list(range(n_v))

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
    for i in range(n_v):
        comps.setdefault(find(i), []).append(i)
    mats = [m.name for m in me.materials]
    arms = []
    for idxs in comps.values():
        if len(idxs) != 96:
            continue
        pts = [mw @ me.vertices[i].co for i in idxs]
        mn = [min(p[k] for p in pts) for k in range(3)]
        mx = [max(p[k] for p in pts) for k in range(3)]
        vset = set(idxs)
        ms = {mats[p.material_index] for p in me.polygons if p.vertices[0] in vset}
        if ms == {'QT_Metal_Lilas'} and mx[2] < 0.12 and (mx[0] - mn[0] > 0.12 or mx[1] - mn[1] > 0.12):
            cen = sum(pts, Vector((0, 0, 0))) / len(pts)
            arms.append((math.atan2(cen.y - 1.55, cen.x + 0.75), idxs))
    arms.sort()
    if len(arms) < 2:
        return
    n = len(arms)
    for k, (_, idxs) in enumerate(arms):
        dz = (k - (n - 1) / 2.0) * 0.0009
        for i in idxs:
            w = mw @ me.vertices[i].co
            w.z += dz
            me.vertices[i].co = inv @ w
    me.update()
    print('CHAIR_ARMS pre-offset', n)


pre_offset_chair_arms()

for obj in sorted([o for o in bpy.data.objects if o.type == 'MESH'], key=lambda o: o.name):
    if obj.name in SKIP_SOLVER or obj.name.startswith('Parede_'):
        continue
    conflicts, passes = solver_islands(obj)
    if conflicts:
        print(f'ISLAND_SOLVER {obj.name:26s} conflicts={conflicts} passes={passes}')


# ---------------------------------------------------------------------------
# 4b. Explicit micro-gap offsets for wall-mounted / resting props
# ---------------------------------------------------------------------------
def shift_obj(name, dx=0.0, dy=0.0, dz=0.0):
    o = bpy.data.objects[name]
    o.location.x += dx
    o.location.y += dy
    o.location.z += dz


# south wall furniture / boards (room side = +Y Blender)
for name in ('Guarda_Roupa', 'Guarda_Roupa_Gaveta', 'Guarda_Roupa_Porta_Esq',
             'Guarda_Roupa_Porta_Dir'):
    shift_obj(name, dy=GAP)
for name in ('Caixa_Rosa', 'Caixa_Roxa'):
    shift_obj(name, dy=GAP, dz=2 * ISLAND_GAP)
for name in ('Criado_Mudo', 'Criado_Mudo_Gaveta'):
    shift_obj(name, dy=GAP)
for name in ('Abajur', 'Celular', 'Despertador'):
    shift_obj(name, dy=GAP, dz=2 * ISLAND_GAP)
# shelf + items on south wall
shift_obj('Prateleira_Parede', dy=GAP)
for name in ('Livro_1', 'Livro_2', 'Livro_3', 'Livro_4', 'Livro_5', 'Vasinho_Cacto'):
    shift_obj(name, dy=GAP, dz=ISLAND_GAP)
# corkboard off west wall (+X into room)
shift_obj('Mural_Cortica', dx=GAP)
# desk items resting on Escrivaninha top (z = 0.77)
for name in ('Pasta_Verde', 'Prato', 'Caneca', 'Monitor', 'Teclado', 'Mouse'):
    shift_obj(name, dz=ISLAND_GAP)
for name in ('Biscoito_1', 'Biscoito_2'):
    shift_obj(name, dz=2 * ISLAND_GAP)
shift_obj('Caderno_1', dz=ISLAND_GAP)
shift_obj('Caderno_2', dz=2 * ISLAND_GAP)
shift_obj('Caderno_3', dz=3 * ISLAND_GAP)
# notebook on Comoda top
shift_obj('Notebook', dz=ISLAND_GAP)
# sill occupants
for name in ('Luminaria_Lava', 'Planta_Vaso'):
    shift_obj(name, dz=2 * ISLAND_GAP)

view_layer.update()


# curtain-rod brackets: 0.8 mm off the north wall (was flush at y = 2.50)
vc = bpy.data.objects['Varao_Cortina']
vmw = vc.matrix_world.copy()
for v in vc.data.vertices:
    wy = (vmw @ v.co).y
    if wy > 2.4992:
        v.co.y -= (wy - 2.4992)
vc.data.update()


# ---------------------------------------------------------------------------
# 5. Re-centre node origins to AABB centre for non-pivot nodes
# ---------------------------------------------------------------------------
KEEP_PIVOT = {
    'Criado_Mudo_Gaveta', 'Comoda_Gaveta_1', 'Comoda_Gaveta_2',
    'Escrivaninha_Gaveta_1', 'Escrivaninha_Gaveta_2', 'Escrivaninha_Gaveta_3',
    'Guarda_Roupa_Gaveta', 'Guarda_Roupa_Porta_Esq', 'Guarda_Roupa_Porta_Dir',
    'Porta', 'Ventilador_Pas', 'Ventilador_Cordinha', 'Janela_Vidro',
}
view_layer.update()
for obj in bpy.data.objects:
    if obj.type != 'MESH' or obj.name == 'Exterior_Ceu' or obj.name in KEEP_PIVOT:
        continue
    me = obj.data
    mw = obj.matrix_world.copy()
    pts = [mw @ v.co for v in me.vertices]
    mn = [min(p[k] for p in pts) for k in range(3)]
    mx = [max(p[k] for p in pts) for k in range(3)]
    centre = Vector(((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2))
    cur = obj.matrix_world.translation.copy()
    delta = centre - cur
    if delta.length < 1e-7:
        continue
    # keep world geometry fixed: local_new = local_old + cur - centre
    for v in me.vertices:
        v.co -= delta
    me.update()
    obj.matrix_world.identity()
    obj.location = centre
view_layer.update()

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(BLEND))
print('SAVED', BLEND)
print('TRIS_TOTAL', sum(sum(len(p.vertices) - 2 for p in o.data.polygons)
                       for o in bpy.data.objects if o.type == 'MESH'))
