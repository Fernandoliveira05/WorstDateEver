"""Cloth-simulation helpers for the upgraded bedroom fabrics (Blender 5.3).

Used by upgrade.py to bake the duvet and throw over the bed: build temporary
proxy colliders, run a deterministic Blender cloth bake, then decimate the
mid-surface, solidify it with real loft, bevel the hems and swap the result
into the existing node mesh.  Nothing here is saved as a modifier stack.
"""
import bpy
import bmesh
import math
from mathutils import Vector


def rounded_box_local(sx, sy, sz, radius, nx, ny, nz, rot_z=0.0, centre=(0, 0, 0)):
    """Rounded-box mesh (verts, quads) centered at origin."""
    a, b, c = sx / 2, sy / 2, sz / 2
    r = min(radius, a - 1e-4, b - 1e-4, c - 1e-4)
    ia, ib, ic = a - r, b - r, c - r
    verts, quads, cache = [], [], {}

    def vid(p):
        key = (round(p[0], 6), round(p[1], 6), round(p[2], 6))
        if key not in cache:
            q = Vector((min(max(p[0], -ia), ia), min(max(p[1], -ib), ib), min(max(p[2], -ic), ic)))
            d = Vector(p) - q
            if d.length > 1e-9:
                d.normalize()
            cache[key] = len(verts)
            verts.append(q + d * r)
        return cache[key]

    def face_grid(axis, sign, nu, nv):
        for i in range(nu):
            for j in range(nv):
                u0, u1 = -1 + 2 * i / nu, -1 + 2 * (i + 1) / nu
                v0, v1 = -1 + 2 * j / nv, -1 + 2 * (j + 1) / nv
                pts = []
                for (uu, vv) in [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]:
                    if axis == 2:
                        p = [uu * a, vv * b, sign * c]
                    elif axis == 0:
                        p = [sign * a, uu * b, vv * c]
                    else:
                        p = [uu * a, sign * b, vv * c]
                    pts.append(vid(p))
                if axis == 2:
                    order = pts if sign > 0 else pts[::-1]
                elif axis == 0:
                    order = pts if sign > 0 else pts[::-1]
                else:
                    order = pts if sign < 0 else pts[::-1]
                quads.append(tuple(order))

    face_grid(2, 1, nx, ny)
    face_grid(2, -1, nx, ny)
    face_grid(0, 1, ny, nz)
    face_grid(0, -1, ny, nz)
    face_grid(1, 1, nx, nz)
    face_grid(1, -1, nx, nz)
    ca, sa = math.cos(rot_z), math.sin(rot_z)
    out = []
    for p in verts:
        x = p.x * ca - p.y * sa + centre[0]
        y = p.x * sa + p.y * ca + centre[1]
        out.append((x, y, p.z + centre[2]))
    return out, quads


def make_proxy_collider(scene, name, verts, faces, thickness, friction=6.0, damping=0.35):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    scene.collection.objects.link(obj)
    mod = obj.modifiers.new('Collision', 'COLLISION')
    st = mod.settings
    st.use = True
    st.thickness_outer = thickness
    st.thickness_inner = thickness
    try:
        st.cloth_friction = friction
    except Exception:
        pass
    try:
        st.damping = damping
    except Exception:
        pass
    return obj


def add_box_proxy(scene, name, centre, size, thickness, rot_z=0.0, radius=0.004,
                  friction=6.0, damping=0.35):
    v, q = rounded_box_local(size[0], size[1], size[2], radius, 2, 2, 2,
                             rot_z=rot_z, centre=centre)
    return make_proxy_collider(scene, name, v, q, thickness, friction, damping)


def apply_modifier(obj, mod_name):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    with bpy.context.temp_override(object=obj, active_object=obj,
                                   selected_objects=[obj], selected_editable_objects=[obj]):
        bpy.ops.object.modifier_apply(modifier=mod_name)


def rounded_rect_param(cx, cy, w, h, r):
    """Map (u, v) in [0,1]^2 onto a rounded rectangle (corner radius r)."""
    hw, hh = w / 2, h / 2
    r = min(r, hw * 0.95, hh * 0.95)
    irx, iry = hw - r, hh - r

    def f(u, v):
        px = (u - 0.5) * w
        py = (v - 0.5) * h
        ax = abs(px) - irx
        ay = abs(py) - iry
        if ax > 0 and ay > 0:
            ux, uy = min(1.0, ax / r), min(1.0, ay / r)
            ax2 = ax * math.sqrt(max(0.0, 1.0 - 0.5 * uy * uy))
            ay2 = ay * math.sqrt(max(0.0, 1.0 - 0.5 * ux * ux))
            sx = 1.0 if px >= 0 else -1.0
            sy = 1.0 if py >= 0 else -1.0
            px = sx * (irx + ax2)
            py = sy * (iry + ay2)
        return cx + px, cy + py
    return f


def simulate_sheet(scene, name, xs, ys, z_fn, frames=36, quality=7, mass=0.4,
                   tension=12.0, compression=12.0, shear=5.0, bending=0.35,
                   air_damping=2.5, gravity=1.0, xy_fn=None):
    """Create a subdivided sheet in world coords, run a fresh cloth bake and
    return an unmodified mesh object holding the final simulated mid-surface."""
    nx, ny = len(xs), len(ys)
    verts = []
    for r in range(ny):
        v = r / (ny - 1)
        for c in range(nx):
            u = c / (nx - 1)
            if xy_fn is not None:
                x, y = xy_fn(u, v)
            else:
                x, y = xs[c], ys[r]
            z = z_fn(x, y, c, r)
            verts.append((x, y, z))
    faces = []
    for r in range(ny - 1):
        for c in range(nx - 1):
            a = r * nx + c
            faces.append((a, a + 1, a + nx + 1, a + nx))
    me = bpy.data.meshes.new(name + '_sim')
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new(name + '_sim', me)
    scene.collection.objects.link(obj)
    mod = obj.modifiers.new('Cloth', 'CLOTH')
    s = mod.settings
    s.quality = quality
    s.mass = mass
    s.tension_stiffness = tension
    s.compression_stiffness = compression
    s.shear_stiffness = shear
    s.bending_stiffness = bending
    s.tension_damping = 5.0
    s.compression_damping = 5.0
    s.shear_damping = 5.0
    s.bending_damping = 0.5
    s.air_damping = air_damping
    s.effector_weights.gravity = gravity
    mod.point_cache.frame_start = 1
    mod.point_cache.frame_end = frames

    prev_start, prev_end = scene.frame_start, scene.frame_end
    prev_fps = scene.render.fps
    scene.render.fps = 24
    scene.frame_start = 1
    scene.frame_end = frames
    scene.frame_set(1)
    for f in range(1, frames + 1):
        scene.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    ev_me = ev.to_mesh()
    coords = [obj.matrix_world @ v.co for v in ev_me.vertices]
    ev.to_mesh_clear()
    # fresh object with the final coordinates (no modifiers/cache)
    me2 = bpy.data.meshes.new(name + '_baked')
    me2.from_pydata([tuple(p) for p in coords], [], faces)
    me2.update()
    out = bpy.data.objects.new(name + '_baked', me2)
    scene.collection.objects.link(out)
    bpy.data.objects.remove(obj, do_unlink=True)
    scene.frame_start, scene.frame_end = prev_start, prev_end
    scene.render.fps = prev_fps
    return out, nx, ny


def boundary_loops(me):
    """Return ordered boundary polylines (lists of Vector) of a mesh."""
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bedges = [e for e in bm.edges if len(e.link_faces) == 1]
    adj = {}
    for e in bedges:
        a, b = e.verts[0].index, e.verts[1].index
        adj.setdefault(a, []).append(b)
        adj.setdefault(b, []).append(a)
    loops = []
    visited = set()
    for start in list(adj.keys()):
        if start in visited:
            continue
        loop = [start]
        visited.add(start)
        cur = start
        prev = None
        while True:
            nxts = [n for n in adj[cur] if n != prev]
            if not nxts:
                break
            nxt = nxts[0]
            if nxt == start:
                break
            if nxt in visited:
                # pick the other
                options = [n for n in adj[cur] if n not in visited]
                if not options:
                    break
                nxt = options[0]
            loop.append(nxt)
            visited.add(nxt)
            prev, cur = cur, nxt
        if len(loop) >= 3:
            loops.append([Vector(me.vertices[i].co) for i in loop])
    bm.free()
    return loops


def finalize_cloth(target_obj, baked_obj, decimate_ratio, thickness, mat_name,
                   bevel_width=0.010, bevel_angle=58.0, rim=True, return_mid=False,
                   smooth_iters=0):
    """Decimate the simulated sheet, give it real loft + bevelled rounded hems
    and swap the resulting world-space mesh into target_obj."""
    scene = bpy.context.scene
    obj = baked_obj
    mat = bpy.data.materials[mat_name]
    if not obj.data.materials:
        obj.data.materials.append(mat)
    # decimate first
    if decimate_ratio < 0.999:
        m = obj.modifiers.new('Decimate', 'DECIMATE')
        m.decimate_type = 'COLLAPSE'
        m.ratio = decimate_ratio
        m.use_collapse_triangulate = True
        apply_modifier(obj, 'Decimate')
    if smooth_iters > 0:
        sm = obj.modifiers.new('Smooth', 'SMOOTH')
        sm.factor = 0.5
        sm.iterations = smooth_iters
        apply_modifier(obj, 'Smooth')
    obj.data.update()
    # capture mid-surface boundary info before solidify (for fringe anchors)
    mid_me = obj.data.copy()
    mid_loops = boundary_loops(mid_me)
    # solidify (closed solid with real loft + rim)
    s = obj.modifiers.new('Solidify', 'SOLIDIFY')
    s.thickness = thickness
    s.offset = 0.0
    s.use_rim = rim
    s.use_rim_only = False
    s.use_even_offset = False
    apply_modifier(obj, 'Solidify')
    # bevel the sharp hem edges into rounded hems
    if bevel_width > 0:
        bv = obj.modifiers.new('Bevel', 'BEVEL')
        bv.width = bevel_width
        bv.segments = 2
        bv.limit_method = 'ANGLE'
        bv.angle_limit = math.radians(bevel_angle)
        try:
            bv.use_clamp_overlap = True
        except Exception:
            pass
        apply_modifier(obj, 'Bevel')
    final_me = obj.data
    final_me.materials.clear()
    final_me.materials.append(mat)
    for p in final_me.polygons:
        p.use_smooth = True
    final_me.update()
    old = target_obj.data
    target_obj.data = final_me.copy()
    target_obj.data.name = target_obj.name + '_cloth'
    target_obj.parent = None
    target_obj.matrix_world.identity()
    target_obj.rotation_euler = (0, 0, 0)
    target_obj.scale = (1, 1, 1)
    if old and old.users == 0:
        bpy.data.meshes.remove(old)
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(final_me)
    if old:
        pass
    return mid_loops, mid_me


def _resample_polyline(pts, count, trim=0.04):
    # cumulative arc length
    cum = [0.0]
    for i in range(1, len(pts)):
        cum.append(cum[-1] + (pts[i] - pts[i - 1]).length)
    total = cum[-1]
    out = []
    for j in range(count):
        target = total * (trim + (1 - 2 * trim) * (j / (count - 1) if count > 1 else 0.5))
        for i in range(1, len(pts)):
            if cum[i] >= target:
                seg = cum[i] - cum[i - 1]
                f = (target - cum[i - 1]) / seg if seg > 1e-9 else 0.0
                out.append(pts[i - 1].lerp(pts[i], f))
                break
        else:
            out.append(pts[-1])
    return out


def side_hem_arcs(mid_loops, x_center, half_span, frac=0.35, count=14):
    """Return ordered points along the left (-1) and right (+1) draped side
    hems by selecting the outer boundary vertices per side and resampling."""
    all_pts = [p for loop in mid_loops for p in loop]
    if not all_pts:
        return {-1: [], 1: []}
    arcs = {}
    for side in (-1, 1):
        side_pts = [p for p in all_pts if side * (p.x - x_center) > frac * half_span]
        if len(side_pts) < 2:
            arcs[side] = []
            continue
        # keep the outermost envelope per y: sort by y and bucket near-duplicate y
        side_pts.sort(key=lambda p: p.y)
        # thin to monotonic y (keep extreme x if same y)
        cleaned = []
        for p in side_pts:
            if cleaned and abs(p.y - cleaned[-1].y) < 1e-4:
                if side * p.x > side * cleaned[-1].x:
                    cleaned[-1] = p
            else:
                cleaned.append(p)
        y0, y1 = cleaned[0].y, cleaned[-1].y
        out = []
        for j in range(count):
            yt = y0 + (y1 - y0) * (0.04 + 0.92 * j / (count - 1))
            for i in range(len(cleaned) - 1):
                a, b = cleaned[i], cleaned[i + 1]
                if a.y <= yt <= b.y or i == len(cleaned) - 2:
                    span = b.y - a.y
                    f = (yt - a.y) / span if span > 1e-9 else 0.0
                    f = max(0.0, min(1.0, f))
                    out.append(a.lerp(b, f))
                    break
        arcs[side] = out
    return arcs


def append_yarn_cords(target_obj, arcs, count=14, radius=0.0026, length=0.032,
                      side_out=1.0):
    """Append soft rounded yarn fringe cords to target_obj mesh (material 0)."""
    me = target_obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    sides = 5
    for side in (-1, 1):
        arc = arcs.get(side, [])
        if len(arc) < 2:
            continue
        pts = _resample_polyline(arc, count, trim=0.05)
        for j, p in enumerate(pts):
            out = Vector((side * 1.0, 0.0, 0.0))
            tang = Vector((0.0, 1.0, 0.0))
            L = length * (0.80 + 0.36 * (0.5 + 0.5 * math.sin(j * 2.1 + side * 0.8)))
            path = []
            for s_i in range(5):
                s = s_i / 4.0
                path.append(p - out * 0.0030
                            + out * (0.0025 * s + 0.0045 * (s ** 2))
                            + Vector((0.0, 0.0030 * math.sin(j * 1.9 + s * 2.4) * s, 0.0))
                            + Vector((0.0, 0.0, -L * (s ** 1.15))))
            # rings
            rings = []
            for si, c in enumerate(path):
                if si == 0:
                    t = path[1] - path[0]
                elif si == len(path) - 1:
                    t = path[-1] - path[-2]
                else:
                    t = path[si + 1] - path[si - 1]
                t.normalize()
                ref = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
                u = t.cross(ref).normalized()
                v = t.cross(u).normalized()
                sc = [1.0, 1.0, 0.96, 0.86, 0.55][si]
                ring = []
                for k in range(sides):
                    a = 2 * math.pi * k / sides
                    ring.append(bm.verts.new(c + (u * math.cos(a) + v * math.sin(a)) * radius * sc))
                rings.append(ring)
            for si in range(len(rings) - 1):
                for k in range(sides):
                    k2 = (k + 1) % sides
                    try:
                        f = bm.faces.new([rings[si][k], rings[si][k2], rings[si + 1][k2], rings[si + 1][k]])
                    except ValueError:
                        continue
                    f.smooth = True
                    f.material_index = 0
                    f.normal_update()
                    fc = f.calc_center_median()
                    cen = (path[si] + path[si + 1]) / 2
                    if f.normal.dot(fc - cen) < 0:
                        f.normal_flip()
            # rounded tip cap
            tip = path[-1] + (path[-1] - path[-2]).normalized() * radius * 0.6
            tv = bm.verts.new(tip)
            for k in range(sides):
                k2 = (k + 1) % sides
                try:
                    f = bm.faces.new([rings[-1][k], rings[-1][k2], tv])
                except ValueError:
                    continue
                f.smooth = True
                f.material_index = 0
                f.normal_update()
                if f.normal.dot(tip - path[-1]) < 0:
                    f.normal_flip()
    bm.to_mesh(me)
    bm.free()
    me.update()
