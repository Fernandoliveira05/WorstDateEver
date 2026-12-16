import bpy, json
from mathutils import Vector
sc = bpy.context.scene
print("=== OBJECTS TSV ===")
print("name\tcoll\ttype\tloc\trot\tscale\tdims\tbbmin\tbbmax\ttris\tverts\tmats\tprops\tmods\tparent")
for o in sorted(bpy.data.objects, key=lambda o:(o.users_collection[0].name if o.users_collection else '', o.name)):
    if o.type != 'MESH': 
        print(f"{o.name}\t{o.users_collection[0].name if o.users_collection else ''}\t{o.type}\t{[round(v,3) for v in o.location]}\t-\t-\t-\t-\t-\t-\t-\t-\t{list(o.keys()) if o.keys() else ''}\t-\t-")
        continue
    pts=[o.matrix_world @ Vector(c) for c in o.bound_box]
    mn=[round(min(p[i] for p in pts),4) for i in range(3)]
    mx=[round(max(p[i] for p in pts),4) for i in range(3)]
    tris=sum(len(p.vertices)-2 for p in o.data.polygons)
    props={k:o[k] for k in o.keys() if k not in ('_RNA_UI',)}
    print(f"{o.name}\t{o.users_collection[0].name if o.users_collection else ''}\t{o.type}\t{[round(v,4) for v in o.location]}\t{[round(v,4) for v in o.rotation_euler]}\t{[round(v,4) for v in o.scale]}\t{[round(v,4) for v in o.dimensions]}\t{mn}\t{mx}\t{tris}\t{len(o.data.vertices)}\t{[m.name for m in o.data.materials]}\t{props}\t{[m.type for m in o.modifiers]}\t{o.parent.name if o.parent else ''}")

print("=== MATERIAL NODES ===")
for m in sorted(bpy.data.materials, key=lambda m:m.name):
    print(f"--- {m.name} props={dict(m.items()) if m.keys() else {}}")
    nt = m.node_tree
    if nt:
        for n in nt.nodes:
            ins=[]
            for i in n.inputs:
                if i.is_linked:
                    ins.append(f"{i.name}<-{i.links[0].from_node.name}.{i.links[0].from_socket.name}")
                elif i.name in ('Base Color','Metallic','Roughness','Alpha','Emission Color','Emission Strength','Color','Strength','A','B','Factor','Fac'):
                    try: ins.append(f"{i.name}={list(i.default_value) if hasattr(i.default_value,'__len__') else round(i.default_value,4)}")
                    except: pass
            extra=''
            if n.type=='VERTEX_COLOR' or n.type=='ATTRIBUTE': extra=f" layer={getattr(n,'layer_name',None)} attr={getattr(n,'attribute_name',None)}"
            if n.type=='RGB': extra=f" label={n.label}"
            print(f"  node {n.type} '{n.name}' label='{n.label}' {extra} :: {ins}")

print("=== VERTEX COLORS / ATTRIBUTES ===")
for o in sorted(bpy.data.objects, key=lambda o:o.name):
    if o.type=='MESH':
        ca = [(a.name, a.domain, a.data_type) for a in o.data.color_attributes]
        at = [(a.name, a.domain, a.data_type) for a in o.data.attributes if a.name not in ('position','sharp_face','material_index','.select_vert','.select_edge','.select_poly')]
        if ca or at:
            print(o.name, "color_attrs=", ca, "attrs=", at)
