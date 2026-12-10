"""Workbench filmstrip of one action for review.
    blender -b tools/blender/bird/bird.blend --python tools/blender/bird/filmstrip.py -- CLIP N OUT.png [q|back|side|front|top] [ortho_scale]
"""
import bpy,sys,mathutils,os
a=sys.argv[sys.argv.index('--')+1:]
act,N,out,view=a[0],int(a[1]),a[2],a[3] if len(a)>3 else 'q'
scale=float(a[4]) if len(a)>4 else .5
sc=bpy.context.scene
arm=next(o for o in bpy.data.objects if o.type=='ARMATURE'); mesh=[o for o in bpy.data.objects if o.type=='MESH' and o.parent==arm][0]
for o in bpy.data.objects:
    if o not in (arm,mesh): o.hide_render=True
A=bpy.data.actions[act]
ad=arm.animation_data_create()
for t in list(ad.nla_tracks): ad.nla_tracks.remove(t)
ad.action=A
ad.action_slot=next(s for s in A.slots if s.identifier.startswith('OB'))
sk=mesh.data.shape_keys
if sk:
    kad=sk.animation_data_create()
    for t in list(kad.nla_tracks): kad.nla_tracks.remove(t)
    ks=[s for s in A.slots if s.identifier.startswith('KE')]
    if ks:
        kad.action=A; kad.action_slot=ks[0]
    else:
        kad.action=None; sk.key_blocks['Wings_Folded'].value=0
sc.render.engine='BLENDER_WORKBENCH'; sc.display.shading.color_type='TEXTURE'; sc.display.shading.light='STUDIO'
sc.display.shading.show_object_outline=False
sc.render.image_settings.media_type='IMAGE' if hasattr(sc.render.image_settings,'media_type') else None; sc.render.image_settings.file_format='PNG'; sc.render.resolution_x=480; sc.render.resolution_y=360; sc.render.film_transparent=False
cam=bpy.data.objects.new('cam',bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera=cam
cam.data.type='ORTHO'; cam.data.ortho_scale=scale
views={'q':(.5,-.6,.35),'back':(0,.8,.25),'side':(.8,0,.05),'front':(0,-.8,.15),'top':(0,.05,.8)}
tgt=mathutils.Vector((0,scale*.6 if scale>.6 else 0,.08+(scale*.2 if scale>.6 else 0))); cam.location=tgt+mathutils.Vector(views[view])
cam.rotation_euler=(tgt-cam.location).to_track_quat('-Z','Y').to_euler()
fs,fe=A.frame_range; imgs=[]
import tempfile
d=tempfile.mkdtemp()
for i in range(N):
    f=fs+(fe-fs)*i/max(1,N-1)
    sc.frame_set(int(f),subframe=f-int(f)); sc.render.filepath=f'{d}/{i:02d}.png'; bpy.ops.render.render(write_still=True); imgs.append(sc.render.filepath)
# compose
cols=min(N,6); rows=(N+cols-1)//cols
W=bpy.data.images.new('grid',480*cols,360*rows); import numpy as np
px=np.zeros((360*rows,480*cols,4),dtype=np.float32)
for i,p in enumerate(imgs):
    im=bpy.data.images.load(p); arr=np.array(im.pixels[:],dtype=np.float32).reshape(360,480,4)
    r=rows-1-i//cols; c=i%cols; px[r*360:(r+1)*360,c*480:(c+1)*480]=arr
W.pixels=px.ravel(); W.filepath_raw=out; W.file_format='PNG'; W.save()
