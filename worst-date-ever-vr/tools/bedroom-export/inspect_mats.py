import bpy
from mathutils import Vector
bpy.context.view_layer.update()
print("=== UPDATED POSITIONS CHECK ===")
for n in ['Mouse','Ventilador_Lampada','Ventilador_Cas','Ventilador_Pas','Ventilador_Corpo','Ventilador_Cordinha','Teto','Ventilador_Lampada']:
    o=bpy.data.objects.get(n)
    if o:
        pts=[o.matrix_world @ Vector(c) for c in o.bound_box]
        mn=[round(min(p[i] for p in pts),4) for i in range(3)]
        mx=[round(max(p[i] for p in pts),4) for i in range(3)]
        print(n,'loc',[round(v,4) for v in o.location],'mworld_t',[round(v,4) for v in o.matrix_world.translation],'bb',mn,mx,'delta',[round(v,4) for v in o.delta_location], 'props', list(o.keys()))

print("=== MAT DETAIL ===")
def srgb(c):
    def f(x): return 12.92*x if x<=0.0031308 else 1.055*(x**(1/2.4))-0.055
    return [round(f(x),4) for x in c[:3]]

def dump_nodes(nt, n, depth=0, seen=None):
    if seen is None: seen=set()
    pad='  '*depth
    if n.type=='BSDF_PRINCIPLED':
        bc=n.inputs['Base Color']
        if bc.is_linked:
            print(pad+'PRINCIPLED BaseColor <-')
            dump_nodes(nt, bc.links[0].from_node, depth+1, seen)
        else:
            print(pad+f"PRINCIPLED BaseColor={[round(v,4) for v in bc.default_value[:3]]} srgb={srgb(bc.default_value)}")
        for k in ('Metallic','Roughness','Alpha','Emission Strength','Smoothness','Specular IOR Level'):
            if k in n.inputs: print(pad+f"  {k}={round(n.inputs[k].default_value,4)}")
        if 'Emission Color' in n.inputs:
            ec=n.inputs['Emission Color']
            print(pad+f"  EmissionColor={[round(v,4) for v in ec.default_value[:3]]} linked={ec.is_linked} strength={round(n.inputs['Emission Strength'].default_value,4)}")
        return
    if n.type=='VALTORGB':
        print(pad+f"RAMP interp={n.color_ramp.interpolation} mode={n.color_ramp.color_mode}")
        for e in n.color_ramp.elements:
            print(pad+f"  stop pos={round(e.position,3)} color={[round(v,4) for v in e.color[:3]]} srgb={srgb(e.color)}")
        return
    if n.type=='MIX' or n.type=='MIX_RGB':
        print(pad+f"MIX type={getattr(n,'data_type',None)} blend={getattr(n,'blend_type',None)}")
        for i in n.inputs:
            if i.name in ('A','B') and i.type=='RGBA':
                if i.is_linked:
                    print(pad+f" {i.name} <- {i.links[0].from_node.name} ({i.links[0].from_node.type})")
                else:
                    print(pad+f" {i.name} const={[round(v,4) for v in i.default_value[:3]]} srgb={srgb(i.default_value)}")
        return
    if n.type=='RGB':
        print(pad+f"RGB const={[round(v,4) for v in n.outputs[0].default_value[:3]]} srgb={srgb(n.outputs[0].default_value)}")
        return
    print(pad+f"node {n.type} '{n.name}' (procedural)")
for m in sorted(bpy.data.materials, key=lambda m:m.name):
    if not m.name.startswith('QT_'): continue
    nt=m.node_tree
    bsdf=[n for n in nt.nodes if n.type=='BSDF_PRINCIPLED'][0]
    print(f"### {m.name}")
    dump_nodes(nt, bsdf)
    # surface render settings
    for p in ('surface_render_method','use_backface_culling','use_transparency_overlap'):
        if hasattr(m,p): print('   ',p,getattr(m,p))
