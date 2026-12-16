import bpy, json, sys
from mathutils import Vector

def bbox_world(o):
    if o.type != 'MESH':
        return None
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = [min(p[i] for p in pts) for i in range(3)]
    mx = [max(p[i] for p in pts) for i in range(3)]
    return [round(v,4) for v in mn], [round(v,4) for v in mx]

print("=== SCENE ===")
sc = bpy.context.scene
print("unit:", sc.unit_settings.system, sc.unit_settings.scale_length)
print("render:", sc.render.engine, sc.render.resolution_x, sc.render.resolution_y)
print("camera:", sc.camera.name if sc.camera else None)
print("world:", sc.world.name if sc.world else None)
print("=== COLLECTIONS ===")
def walk_col(c, d=0):
    print("  "*d + f"[{c.name}] objs={len(c.objects)}")
    for ch in c.children: walk_col(ch, d+1)
walk_col(sc.collection)

print("=== OBJECTS ===")
rows=[]
for o in bpy.data.objects:
    bb = bbox_world(o)
    mats = []
    if o.type=='MESH':
        mats = [m.name if m else None for m in o.data.materials]
        tris = sum(len(p.vertices)-2 for p in o.data.polygons)
        verts = len(o.data.vertices)
        polys = len(o.data.polygons)
        uv = len(o.data.uv_layers)
    else:
        tris=verts=polys=uv=0
    cols = [c.name for c in o.users_collection]
    parent = o.parent.name if o.parent else None
    rows.append(dict(name=o.name, type=o.type, coll=cols, parent=parent,
        loc=[round(v,4) for v in o.location], rot=[round(v,4) for v in o.rotation_euler],
        scale=[round(v,4) for v in o.scale], dims=[round(v,4) for v in o.dimensions],
        bb=bb, mats=mats, tris=tris, verts=verts, polys=polys, uv=uv,
        hide=o.hide_render, hide_vp=o.hide_viewport, hide_set=o.hide_get(),
        data=o.data.name if o.data else None))
for r in sorted(rows, key=lambda r:(r['coll'][0] if r['coll'] else '', r['name'])):
    print(json.dumps(r, ensure_ascii=False))

print("=== MATERIALS ===")
for m in bpy.data.materials:
    d = dict(name=m.name, use_nodes=m.use_nodes, blend=m.blend_method if hasattr(m,'blend_method') else None)
    if m.use_nodes:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                d['base'] = [round(v,4) for v in n.inputs['Base Color'].default_value]
                d['metallic'] = round(n.inputs['Metallic'].default_value,4)
                d['roughness'] = round(n.inputs['Roughness'].default_value,4)
                d['alpha'] = round(n.inputs['Alpha'].default_value,4)
                d['emission'] = [round(v,4) for v in n.inputs['Emission Color'].default_value] if 'Emission Color' in n.inputs else None
                d['em_strength'] = round(n.inputs['Emission Strength'].default_value,4) if 'Emission Strength' in n.inputs else None
            elif n.type == 'EMISSION':
                d['emission_node'] = [round(v,4) for v in n.inputs['Color'].default_value]
                d['em_strength'] = round(n.inputs['Strength'].default_value,4)
            elif n.type == 'TEX_IMAGE':
                d['tex'] = n.image.name if n.image else None
    print(json.dumps(d, ensure_ascii=False))

print("=== LIGHTS ===")
for o in bpy.data.objects:
    if o.type=='LIGHT':
        l=o.data
        print(json.dumps(dict(name=o.name, type=l.type, energy=l.energy, color=[round(v,4) for v in l.color],
            loc=[round(v,4) for v in o.location], rot=[round(v,4) for v in o.rotation_euler],
            size=getattr(l,'size',None), size_y=getattr(l,'size_y',None), shape=getattr(l,'shape',None),
            angle=getattr(l,'angle',None), spot_size=getattr(l,'spot_size',None), shadow=getattr(l,'use_shadow',None))))
print("=== CAMERAS ===")
for o in bpy.data.objects:
    if o.type=='CAMERA':
        print(o.name, o.location[:], o.rotation_euler[:], o.data.lens, o.data.type)
print("=== WORLD ===")
if sc.world and sc.world.use_nodes:
    for n in sc.world.node_tree.nodes:
        print(n.type, n.name, [ (i.name, list(i.default_value) if hasattr(i.default_value,'__len__') else i.default_value) for i in n.inputs if i.name in ('Color','Strength','Background')])
print("=== IMAGES ===")
for im in bpy.data.images:
    print(im.name, im.source, im.filepath, im.size[:])
print("=== COLLECTION INSTANCES / EMPTIES ===")
for o in bpy.data.objects:
    if o.type in ('EMPTY','FONT','CURVE'):
        print(o.name, o.type, o.location[:], o.dimensions[:])
