"""Round-3 numeric verification of the wardrobe prop GLBs (Blender-side).

Run with:
  blender -b --python tools/bedroom-export/measure_round3_props.py

Measures, from the EXPORTED public/assets/bedroom/props/*.glb (welding the
glTF UV/normal seam vertex splits by position so connected components are
real geometry islands):
  * hanging shirts: cloth bbox + height:width ratio, torso width/height,
    shirt-tail hem rise, flat-panel depth, fabric thickness, shoulder slope,
    sleeve outward angle, sleeve depth, cuff-to-body air gap, hanger bar
    envelope/inset, wood-vs-cloth BVH overlap count and minimum clearance,
    hook legacy_anchor rail-axis consistency;
  * storage boxes: max local strap-to-wood gap (binned along the surface,
    body and lid-bend regions), minimum gap, penetration vertices and
    wood-vs-strap BVH overlap pairs.
Writes tools/bedroom-export/round3-props-report.json and prints a summary.
"""
import bpy
import json
import math
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PROPS = ROOT / 'public/assets/bedroom/props'
OUT = HERE / 'round3-props-report.json'
REPORT = {}
META = json.loads((PROPS / 'props.json').read_text())


def load(pid):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(PROPS / f'{pid}.glb'))
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    assert len(objs) == 1, objs
    o = objs[0]
    mw = o.matrix_world
    me = o.data
    mats = [m.name if m else '' for m in me.materials]
    V0 = [mw @ v.co for v in me.vertices]
    # weld by position (glTF splits verts at UV/normal seams)
    key = {}
    V = []
    remap = {}
    for i, v in enumerate(V0):
        k = (round(v.x * 1e5), round(v.y * 1e5), round(v.z * 1e5))
        if k not in key:
            key[k] = len(V)
            V.append(v.copy())
        remap[i] = key[k]
    faces = []
    for p in me.polygons:
        suf = mats[p.material_index].rsplit('_', 1)[-1] if mats else ''
        faces.append((suf, [remap[i] for i in p.vertices], p.use_smooth))
    return V, faces


def mat_faces(faces, suffix):
    return [f for f in faces if f[0] == suffix]


def bbox_pts(pts):
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def bbox(V, idxs):
    return bbox_pts([V[i] for i in idxs])


def components(faces, suffix):
    parent = {}

    def find(a):
        parent.setdefault(a, a)
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    fl = [(idx, sm) for s, idx, sm in faces if s == suffix]
    for idx, _ in fl:
        for i in range(1, len(idx)):
            union(idx[0], idx[i])
    groups = {}
    for idx, sm in fl:
        groups.setdefault(find(idx[0]), []).append((idx, sm))
    out = []
    for items in groups.values():
        vi = sorted({i for idx, _ in items for i in idx})
        tris = sum(len(idx) - 2 for idx, _ in items)
        out.append((tris, vi, items))
    out.sort(key=lambda t: -t[0])
    return out


def bvh(faces, V, suffix):
    fs = [idx for s, idx, _ in faces if s == suffix]
    return BVHTree.FromPolygons([tuple(p) for p in V], [tuple(f) for f in fs], all_triangles=False)


def measure_shirt(pid):
    V, faces = load(pid)
    cloth = mat_faces(faces, 'Cloth')
    wood = mat_faces(faces, 'Wood')
    brass = mat_faces(faces, 'Brass')
    r = {}
    all_idx = sorted({i for _, idx, _ in cloth for i in idx})
    mn, mx = bbox(V, all_idx)
    r['cloth_bbox_size_m'] = [round(mx[i] - mn[i], 4) for i in range(3)]
    r['cloth_width_m'] = round(mx.x - mn.x, 4)
    r['cloth_length_incl_collar_m'] = round(mx.z - mn.z, 4)
    r['height_width_ratio'] = round((mx.z - mn.z) / (mx.x - mn.x), 3)
    r['cloth_tris'] = sum(len(idx) - 2 for s, idx, _ in faces if s == 'Cloth')
    r['total_tris'] = sum(len(idx) - 2 for s, idx, _ in faces)
    r['bbox_size_all_m'] = [round(bbox_pts(V)[1][i] - bbox_pts(V)[0][i], 4) for i in range(3)]

    comps = components(faces, 'Cloth')
    r['cloth_components'] = [t for t, _, _ in comps]
    torso_tris, tV, tItems = comps[0]
    sleeve_comps = comps[1:3]
    tmn, tmx = bbox(V, tV)
    r['torso_tris'] = torso_tris
    r['torso_z_min_m'] = round(tmn.z, 4)
    r['torso_z_max_m'] = round(tmx.z, 4)
    tpts = [V[i] for i in tV]
    shoulder = max(tpts, key=lambda p: p.x)
    y_seam = shoulder.y
    r['shoulder_point_m'] = [round(shoulder.x, 4), round(shoulder.z, 4)]
    # shoulder slope: fit the straight tailored yoke-side seam (same y as the
    # outer shoulder point, between neck rim and shoulder point)
    slope_pts = [p for p in tpts if abs(p.y - y_seam) < 1e-4 and 0.045 < abs(p.x) < 0.11
                 and shoulder.z + 0.004 < p.z < shoulder.z + 0.028]
    if len(slope_pts) >= 2:
        xs = [abs(p.x) for p in slope_pts]
        zs = [p.z for p in slope_pts]
        mx = sum(xs) / len(xs)
        mz = sum(zs) / len(zs)
        sxx = sum((x - mx) ** 2 for x in xs)
        sxz = sum((x - mx) * (z - mz) for x, z in zip(xs, zs))
        slope_dzdx = sxz / sxx
        r['shoulder_slope_deg'] = round(math.degrees(math.atan2(-slope_dzdx, 1.0)), 2)
    else:
        r['shoulder_slope_deg'] = None
    # neck rim vertex (collar base at the neck side): |x|~0.026, y~0, below stand top
    neck_cands = [p for p in tpts if abs(p.y - y_seam) < 1e-4 and 0.02 < abs(p.x) < 0.032
                  and shoulder.z + 0.02 < p.z < shoulder.z + 0.045]
    if neck_cands:
        nk = max(neck_cands, key=lambda p: p.z)
    else:
        nk = max((p for p in tpts if abs(p.y - y_seam) < 1e-3 and abs(p.x) < 0.04), key=lambda p: p.z)
    r['neck_side_point_m'] = [round(nk.x, 4), round(nk.z, 4)]
    # torso body height (neck rim -> hem centre) and chest / hem widths
    chest_w = max(p.x for p in tpts) - min(p.x for p in tpts)
    r['torso_shoulder_span_m'] = round(chest_w, 4)
    hem_pts = [p for p in tpts if p.z <= tmn.z + 0.030]
    hem_half = max(abs(p.x) for p in hem_pts)
    r['hem_width_m'] = round(2 * hem_half, 4)
    r['torso_body_height_m'] = round(nk.z - tmn.z, 4)
    # hem tail rise: centre-min z vs side-seam z of the bottom hem row
    z_center = min(p.z for p in hem_pts if abs(p.x) < 0.015)
    z_side = min(p.z for p in hem_pts if abs(p.x) > 0.90 * hem_half)
    r['hem_tail_rise_mm'] = round(1000 * (z_side - z_center), 2)

    # flat-panel depth below the hanger (mid-lower torso, |x|<0.02 slices)
    z_lo, z_hi = tmn.z + 0.07, tmn.z + 0.20
    depths = []
    for k in range(60):
        zc = z_lo + (z_hi - z_lo) * (k + 0.5) / 60
        ys = [p.y for p in tpts if abs(p.z - zc) < 0.004 and abs(p.x) < 0.025]
        if len(ys) >= 2:
            depths.append(max(ys) - min(ys))
    if depths:
        r['panel_depth_min_mm'] = round(1000 * min(depths), 2)
        r['panel_depth_max_mm'] = round(1000 * max(depths), 2)
        r['panel_depth_mean_mm'] = round(1000 * sum(depths) / len(depths), 2)
    else:
        r['panel_depth_min_mm'] = r['panel_depth_max_mm'] = r['panel_depth_mean_mm'] = None

    # fabric thickness: ray from slightly inside an outer front torso vertex along inward normal
    cb = bvh(faces, V, 'Cloth')
    vert_n = {}
    for idx, _ in tItems:
        if len(idx) == 4:
            tris = [(idx[0], idx[1], idx[2]), (idx[0], idx[2], idx[3])]
        else:
            tris = [tuple(idx)]
        for tri in tris:
            a, b_, c = (V[tri[0]], V[tri[1]], V[tri[2]])
            n = (b_ - a).cross(c - a)
            if n.length < 1e-12:
                continue
            n.normalize()
            for i in tri:
                vert_n[i] = vert_n.get(i, Vector()) + n
    thick = []
    zc_mid = 0.5 * (tmn.z + tmx.z) - 0.01
    for i in tV:
        p = V[i]
        n = vert_n.get(i)
        if n is None or n.length < 1e-9:
            continue
        n = n.normalized()
        if n.y < 0.75 or abs(p.z - zc_mid) > 0.07 or not (0.018 < abs(p.x) < 0.06):
            continue
        origin = p - n * 0.0002
        loc, nrm, idx, dist = cb.ray_cast(origin, -n, 0.02)
        if loc is not None and 0.0005 < dist < 0.008:
            thick.append(dist + 0.0002)
    r['fabric_thickness_mm'] = round(1000 * sum(thick) / len(thick), 2) if thick else None
    r['fabric_thickness_samples'] = len(thick)

    # sleeves
    sleeves = []
    for tris, sV, sItems in sleeve_comps:
        spts = [V[i] for i in sV]
        smn, smx = bbox_pts(spts)
        zs = sorted(p.z for p in spts)
        z_top_lim = smx.z - 0.08 * (smx.z - smn.z)
        z_bot_lim = smn.z + 0.08 * (smx.z - smn.z)
        top_pts = [p for p in spts if p.z > z_top_lim]
        bot_pts = [p for p in spts if p.z < z_bot_lim]
        cx_top = sum(p.x for p in top_pts) / len(top_pts)
        cz_top = sum(p.z for p in top_pts) / len(top_pts)
        cx_bot = sum(p.x for p in bot_pts) / len(bot_pts)
        cz_bot = sum(p.z for p in bot_pts) / len(bot_pts)
        ang = math.degrees(math.atan2(abs(cx_bot) - abs(cx_top), cz_top - cz_bot))
        side = 1 if cx_top > 0 else -1
        cuff_z = smn.z
        z_band = cuff_z + 0.007
        band = [p for p in spts if abs(p.z - z_band) < 0.006]
        cuff_depth = max(p.y for p in band) - min(p.y for p in band) if band else None
        sleeves.append(dict(
            tris=tris,
            bbox_min=[round(v, 4) for v in smn],
            bbox_max=[round(v, 4) for v in smx],
            outward_deg=round(ang, 2),
            depth_max_mm=round(1000 * (smx.y - smn.y), 2),
            cuff_depth_mm=round(1000 * cuff_depth, 2) if cuff_depth else None,
            cuff_bottom_z=round(cuff_z, 4),
            side=side,
            _sV=sV,
            _items=sItems,
        ))
    sleeves.sort(key=lambda s: s['side'])
    if len(sleeves) == 2:
        r['sleeve_outward_deg_avg'] = round(sum(s['outward_deg'] for s in sleeves) / 2, 2)
        r['sleeve_depth_max_mm'] = max(s['depth_max_mm'] for s in sleeves)
        r['sleeve_cuff_depth_mm'] = [s['cuff_depth_mm'] for s in sleeves]
        # cuff-to-body horizontal air gap at the cuff band, measured by
        # horizontal BVH rays through the hollow torso and the sleeve
        tb = BVHTree.FromPolygons([tuple(p) for p in V],
                                  [tuple(idx) for idx, _ in tItems], all_triangles=False)
        gaps = []
        for s in sleeves:
            z_band = s['cuff_bottom_z'] + 0.009
            sgn = s['side']
            sb = BVHTree.FromPolygons([tuple(p) for p in V],
                                      [tuple(idx) for idx, _ in s['_items']], all_triangles=False)
            origin = Vector((0.0, y_seam, z_band))
            d = Vector((sgn, 0.0, 0.0))
            o = origin.copy()
            left = 1.0
            t_hits = []
            for _ in range(6):
                loc, nrm, idx, dist = tb.ray_cast(o, d, left)
                if loc is None:
                    break
                t_hits.append(loc.copy())
                step = dist + 1e-5
                o = loc + d * 1e-5
                left -= step
                if left <= 1e-4:
                    break
            sloc, snrm, sidx, sdist = sb.ray_cast(origin, d, 1.0)
            if t_hits and sloc is not None:
                x_t = t_hits[-1].x
                gaps.append(abs(sloc.x - x_t))
        if gaps:
            r['cuff_to_body_gap_mm'] = [round(1000 * g, 2) for g in gaps]
            r['cuff_to_body_gap_min_mm'] = round(1000 * min(gaps), 2)
    for s in sleeves:
        s.pop('_sV', None)
        s.pop('_items', None)
    r['sleeves'] = sleeves

    # hanger bar + BVH penetration against the cloth shell
    wV = sorted({i for _, idx, _ in wood for i in idx})
    wmn, wmx = bbox(V, wV)
    r['hanger_bar_size_m'] = [round(wmx[i] - wmn[i], 4) for i in range(3)]
    r['hanger_bar_tip_x_m'] = round(max(abs(wmn.x), abs(wmx.x)), 4)
    r['hanger_shoulder_inset_mm'] = round(1000 * (abs(shoulder.x) - max(abs(wmn.x), abs(wmx.x))), 2)
    wb = bvh(faces, V, 'Wood')
    pairs = cb.overlap(wb)
    r['wood_cloth_overlap_pairs'] = len(pairs)
    clear = []
    for i in wV:
        loc, nrm, idx, dist = cb.find_nearest(V[i])
        if loc is not None:
            clear.append(dist)
    r['hanger_bar_min_cloth_clearance_mm'] = round(1000 * min(clear), 2) if clear else None
    # also check torso/sleeve/collar materials only? cloth includes buttons? no buttons separate mat
    bV = sorted({i for _, idx, _ in brass for i in idx})
    bmn, bmx = bbox(V, bV)
    r['brass_hook_top_z_m'] = round(bmx.z, 4)
    # hook loop centre (authoring z=0.050, R=0.022, tube r=0.0032)
    hook_center_z_local = (bmx.z - 0.0032) - 0.022
    la = META['props'][pid].get('legacy_anchor', {})
    off = la.get('local_offset', [0, 0, 0])
    # local Blender z == local glTF Y
    rail_axis_z = off[1] + 0.05
    r['hook_center_local_z_m'] = round(hook_center_z_local, 4)
    r['legacy_anchor_local_offset'] = off
    r['legacy_anchor_rail_axis_local_z_m'] = round(rail_axis_z, 4)
    r['legacy_anchor_rail_axis_error_mm'] = round(1000 * abs(hook_center_z_local - rail_axis_z), 2)
    r['mass_kg'] = META['props'][pid].get('mass_kg')
    r['collider_shapes'] = len(META['props'][pid]['collider']['shapes'])
    REPORT[pid] = r


def measure_strap(pid):
    V, faces = load(pid)
    strap_comps = [c for c in components(faces, 'Strap') if c[0] > 60]
    r = {'strap_components': len(strap_comps)}
    wb = bvh(faces, V, 'Wood')
    sb = bvh(faces, V, 'Strap')
    r['wood_strap_overlap_pairs'] = len(wb.overlap(sb))
    wV = sorted({i for _, idx, _ in mat_faces(faces, 'Wood') for i in idx})
    wmn, wmx = bbox(V, wV)
    r['wood_z_range_m'] = [round(wmn.z, 4), round(wmx.z, 4)]
    z_split = wmn.z + 0.80 * (wmx.z - wmn.z)
    pen = 0
    for _, sV, _ in strap_comps:
        for i in sV:
            p = V[i]
            loc, nrm, idx, dist = wb.find_nearest(p)
            if loc is not None and (p - loc).dot(nrm) < -0.0001:
                pen += 1
    r['strap_penetration_vertices'] = pen
    # sample the outer wood surface along the strap run (radial raycasts at the
    # strap planes, taking the last hit = outer union boundary) and measure
    # the nearest distance to the strap mesh at every sample.
    sV_all = sorted({i for _, sV, _ in strap_comps for i in sV})
    spts = [V[i] for i in sV_all]
    z_min_s = min(p.z for p in spts)
    z_max_s = max(p.z for p in spts)
    z_center = 0.5 * (wmn.z + wmx.z)
    y_front, _, _, _ = wb.ray_cast((0.078, 1.0, z_min_s + 0.001), (0, -1, 0), 2.0)
    yd = min(0.078, wmx.x - 0.004)
    y_front, _, _, _ = wb.ray_cast((yd, 1.0, z_min_s + 0.001), (0, -1, 0), 2.0)
    y_back, _, _, _ = wb.ray_cast((yd, -1.0, z_min_s + 0.001), (0, 1, 0), 2.0)
    yc = 0.0
    a0 = math.atan2((z_min_s + 0.001) - z_center, y_front.y - yc)
    a1 = math.atan2((z_min_s + 0.001) - z_center, y_back.y - yc)
    if a1 < a0:
        a1 += 2 * math.pi
    N = 1600
    gaps = []
    gaps_lid = []
    gaps_body = []
    for k in range(N + 1):
        a = a0 + (a1 - a0) * k / N
        d = Vector((0, math.cos(a), math.sin(a)))
        o = Vector((yd, yc, z_center))
        left = 1.0
        hit = None
        for _ in range(10):
            loc, nrm, idx, dist = wb.ray_cast(o, d, left)
            if loc is None:
                break
            hit = loc
            step = dist + 1e-5
            o = loc + d * 1e-5
            left -= step
            if left <= 1e-4:
                break
        if hit is None:
            continue
        sl, sn, si, sd = sb.find_nearest(hit)
        if sl is None:
            continue
        gaps.append(sd)
        if hit.z >= z_split:
            gaps_lid.append(sd)
        else:
            gaps_body.append(sd)
    if gaps:
        sg = sorted(gaps)
        r['wood_surface_samples'] = len(gaps)
        r['strap_max_local_gap_mm'] = round(1000 * max(gaps), 3)
        r['strap_mean_gap_mm'] = round(1000 * sum(gaps) / len(gaps), 3)
        r['strap_min_local_gap_mm'] = round(1000 * min(gaps), 3)
        r['strap_p95_gap_mm'] = round(1000 * sg[int(0.95 * (len(sg) - 1))], 3)
        r['strap_max_gap_body_mm'] = round(1000 * max(gaps_body), 3) if gaps_body else None
        r['strap_max_gap_lid_mm'] = round(1000 * max(gaps_lid), 3) if gaps_lid else None
        worst_i = max(range(len(gaps)), key=lambda i: gaps[i])
        # recompute worst point location for the report
        a = a0 + (a1 - a0) * worst_i / N
        d = Vector((0, math.cos(a), math.sin(a)))
        o = Vector((yd, yc, z_center))
        left = 1.0
        hit = None
        for _ in range(10):
            loc, nrm, idx, dist = wb.ray_cast(o, d, left)
            if loc is None:
                break
            hit = loc
            step = dist + 1e-5
            o = loc + d * 1e-5
            left -= step
            if left <= 1e-4:
                break
        if hit is not None:
            r['strap_max_gap_at_m'] = [round(c, 4) for c in hit]
    REPORT[pid] = r


for pid in ('wardrobe-hanging-shirt-1', 'wardrobe-hanging-shirt-2', 'wardrobe-hanging-shirt-3'):
    measure_shirt(pid)
for pid in ('wardrobe-storage-box-1', 'wardrobe-storage-box-2'):
    measure_strap(pid)

OUT.write_text(json.dumps(REPORT, indent=2))
print(json.dumps(REPORT, indent=2))
