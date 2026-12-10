"""Measure foot contact against the z=0 plane for perched frames.
    blender -b tools/blender/bird/bird.blend --python tools/blender/bird/check_contact.py
Prints min/max height of toe vertices; penetration < -2 mm fails."""
import bpy, json, sys
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
groups = {g.index for g in mesh.vertex_groups if g.name.startswith(('Toe', 'Thumb', 'Foot'))}
feet = [v.index for v in mesh.data.vertices if any(g.group in groups and g.weight > .5 for g in v.groups)]
sc = bpy.context.scene
report, failed = {}, False
for name, frames in (('Landing', range(21, 54, 4)), ('Perch_Idle', range(1, 122, 10)),
                     ('Head_Turn', range(1, 122, 10)), ('Hop_In', (1, 3, 40, 45, 51))):
    A = bpy.data.actions[name]
    for ad, k in ((arm.animation_data_create(), 'OB'), (mesh.data.shape_keys.animation_data_create(), 'KE')):
        for t in list(ad.nla_tracks):
            ad.nla_tracks.remove(t)
        ad.action = A
        ad.action_slot = next(s for s in A.slots if s.identifier.startswith(k))
    rows = []
    for f in frames:
        sc.frame_set(f)
        me = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        zs = [(mesh.matrix_world @ me.vertices[i].co).z for i in feet]
        allz = min((mesh.matrix_world @ v.co).z for v in me.vertices)
        rows.append((f, round(min(zs) * 1000, 2), round(allz * 1000, 2)))
        if min(zs) < -.002:
            failed = True
    report[name] = rows
print('CONTACT', json.dumps(report))
print('CONTACT_OK' if not failed else 'CONTACT_FAIL')
