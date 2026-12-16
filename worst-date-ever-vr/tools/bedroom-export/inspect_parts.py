import bpy, bmesh, sys
from mathutils import Vector
bpy.context.view_layer.update()

def islands(o):
    bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    # union-find by shared verts (consider merge by distance 1e-5?)
    parent={v.index:v.index for v in bm.verts}
    def find(a):
        while parent[a]!=a:
            parent[a]=parent[parent[a]]; a=parent[a]
        return a
    def union(a,b):
        ra,rb=find(a),find(b)
        if ra!=rb: parent[rb]=ra
    for e in bm.edges: union(e.verts[0].index, e.verts[1].index)
    groups={}
    for f in bm.faces:
        r=find(f.verts[0].index)
        groups.setdefault(r,[]).append(f)
    out=[]
    mw=o.matrix_world
    for r,faces in groups.items():
        vs=set()
        mats=set()
        for f in faces:
            mats.add(o.data.materials[f.material_index].name if f.material_index<len(o.data.materials) and o.data.materials[f.material_index] else '?')
            for v in f.verts: vs.add(v.index)
        pts=[mw @ bm.verts[i].co for i in vs]
        mn=[round(min(p[k] for p in pts),4) for k in range(3)]
        mx=[round(max(p[k] for p in pts),4) for k in range(3)]
        tris=sum(len(f.verts)-2 for f in faces)
        out.append(dict(nfaces=len(faces), tris=tris, verts=len(vs), mats=sorted(mats), mn=mn, mx=mx,
            dims=[round(mx[k]-mn[k],4) for k in range(3)],
            c=[round((mn[k]+mx[k])/2,4) for k in range(3)]))
    bm.free()
    out.sort(key=lambda d:-d['nfaces'])
    return out

names = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
if not names:
    names=['Comoda','Criado_Mudo','Escrivaninha','Guarda_Roupa','Comoda_Gaveta_1','Comoda_Gaveta_2','Criado_Mudo_Gaveta','Escrivaninha_Gaveta_1','Guarda_Roupa_Gaveta','Guarda_Roupa_Porta_Esq','Guarda_Roupa_Porta_Dir','Ventilador_Corpo','Ventilador_Lampada','Ventilador_Pas','Ventilador_Cordinha','Janela_Moldura','Peitoral','Porta','Cama']
for n in names:
    o=bpy.data.objects.get(n)
    if not o: print("MISSING",n); continue
    parts=islands(o)
    print(f"### {n} parts={len(parts)} tris={sum(len(p.vertices)-2 for p in o.data.polygons)} verts={len(o.data.vertices)}")
    for p in parts[:40]:
        print("  ", {k:p[k] for k in ('nfaces','tris','verts','mats','mn','mx','dims','c')})
    if len(parts)>40: print("   ... +",len(parts)-40,"more")
