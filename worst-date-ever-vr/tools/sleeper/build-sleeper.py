"""Bake the opening's sleeper: an in-game character curled up on the bedroom
bed with a blanket dropped over it by a cloth simulation, frozen at rest.

    node tools/sleeper/decode-glb.mjs public/assets/bedroom/Characters/Tiago.glb /tmp/sleeper-tiago.glb
    blender --factory-startup -b --python tools/sleeper/build-sleeper.py -- /tmp/sleeper-tiago.glb \
        public/assets/bedroom/sleeper-blanket.glb [preview.png]

Only the blanket is exported (the person stays hidden underneath: nobody is
visible, only a body's shape under the covers). Coordinates are game metres
(x east, y up, z toward the headboard); Blender works in (x, -z, y).
The bed boxes come from the live bedroom (Colchao, Edredom, Manta_Rosa,
the two pillow props wde_37/wde_40 and the headboard Cama_2).
"""
import math
import sys

import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
CHARACTER, OUT = argv[0], argv[1]
PREVIEW = argv[2] if len(argv) > 2 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
# The cloth has draped over the body by ~frame 30; later it slowly slides
# down the room side of the bed, so it is frozen there.
scene.frame_start, scene.frame_end = 1, 30


def B(x, y, z):
    """Game (x, y up, z) -> Blender (x, -z, y up)."""
    return Vector((x, -z, y))


def box(name, gmin, gmax, bevel=0.0, collide=True, thickness=0.004):
    a, b = B(*gmin), B(*gmax)
    lo = Vector((min(a.x, b.x), min(a.y, b.y), min(a.z, b.z)))
    hi = Vector((max(a.x, b.x), max(a.y, b.y), max(a.z, b.z)))
    bpy.ops.mesh.primitive_cube_add(size=1, location=(lo + hi) / 2)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = hi - lo
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        mod = obj.modifiers.new('bevel', 'BEVEL')
        mod.width, mod.segments = bevel, 3
    if collide:
        obj.modifiers.new('collision', 'COLLISION')
        obj.collision.thickness_outer = thickness
        obj.collision.cloth_friction = 8
    return obj


# --- the bed (game metres, from the live bedroom) -----------------------------
MATTRESS = ((.65, .35, .465), (1.65, .55, 2.37))
box('mattress', *MATTRESS, bevel=.03)
box('duvet', (.583, .44, .381), (1.724, .635, 1.912), bevel=.06)        # Edredom (draped, top ~.625)
box('throw', (.575, .46, .499), (1.728, .675, .995), bevel=.05)         # Manta_Rosa at the foot
box('pillow-white', (.686, .555, 2.026), (1.134, .685, 2.354), bevel=.05)
box('pillow-green', (1.166, .555, 2.026), (1.614, .685, 2.354), bevel=.05)
box('headboard', (.645, .5, 2.371), (1.655, .98, 2.449))
box('frame', (.6, .18, .40), (1.70, .36, 2.45), bevel=.02)
box('floor', (-1, -.05, -1), (3, 0, 4))

# --- the person ------------------------------------------------------------------
bpy.ops.import_scene.gltf(filepath=CHARACTER)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.parent is None and o.name.startswith('Icosphere'):
        bpy.data.objects.remove(o)
if arm.animation_data:
    arm.animation_data.action = None
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
    pb.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()


def turn(name, axis, degrees):
    """Rotate a pose bone about an armature-space axis through its head."""
    pb = arm.pose.bones.get(name)
    if not pb:
        return
    head = pb.head.copy()
    rot = Matrix.Translation(head) @ Matrix.Rotation(math.radians(degrees), 4, Vector(axis)) @ Matrix.Translation(-head)
    pb.matrix = rot @ pb.matrix
    bpy.context.view_layer.update()


# Rig: Z up, facing -Y, left = +X. Lying on the back, turned a little toward
# the wall, one knee raised: under a blanket the head, chest and the knee
# tent read as a person (a side curl with these wide-shouldered characters
# stood half a metre tall and read as a mound).
X = (1, 0, 0)
turn('Neck', X, 10)
turn('Head', X, 6)
turn('UpperLeg.L', X, -52)
turn('LowerLeg.L', X, 100)
turn('UpperLeg.R', X, -8)
turn('LowerLeg.R', X, 12)
# Arms down along the body (on the back, bending an elbow "forward" points
# the forearm at the ceiling and tents the blanket). Bring them in a little
# from the A-pose so they rest on the mattress beside the hips.
turn('UpperArm.L', (0, 1, 0), 10)
turn('UpperArm.R', (0, 1, 0), -10)
# The rig's rest pose holds the right forearm out in front (it carries a cup):
# lower it along the body.
turn('LowerArm.R', X, 88)
# The characters are stylised with big heads; under a blanket that read as a
# balloon. The body is only a hidden shape proxy, so shrink the head.
arm.pose.bones['Head'].scale = (.78, .78, .78)
bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')

# Lay it down on the back: head toward the headboard (game +z = Blender -Y),
# face up, rolled ~20 degrees toward the wall (game +x).
arm.rotation_mode = 'XYZ'
arm.rotation_euler = (0, 0, 0)
arm.matrix_world = (Matrix.Rotation(math.radians(-20), 4, 'Y') @ Matrix.Rotation(math.pi, 4, 'Z')
                    @ Matrix.Rotation(math.radians(-90), 4, 'X'))
bpy.context.view_layer.update()
head = arm.matrix_world @ arm.pose.bones['Head'].head
# Head on the white pillow, a little toward the wall.
want = B(1.12, .685 + .06, 2.12)
arm.matrix_world = Matrix.Translation(want - head) @ arm.matrix_world
bpy.context.view_layer.update()
# Keep the body inside the mattress footprint and resting on it.
deps = bpy.context.evaluated_depsgraph_get()
ev = body.evaluated_get(deps)
pts = [body.matrix_world @ v.co for v in ev.to_mesh().vertices]
ev.to_mesh_clear()
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
shift = Vector((0, 0, 0))
mat_lo, mat_hi = B(*MATTRESS[0]), B(*MATTRESS[1])
if hi.x > max(mat_lo.x, mat_hi.x) - .05:
    shift.x = max(mat_lo.x, mat_hi.x) - .05 - hi.x
if lo.x + shift.x < min(mat_lo.x, mat_hi.x) + .05:
    shift.x = min(mat_lo.x, mat_hi.x) + .05 - lo.x
# Rest the lowest point on the duvet/mattress top (game y .61).
shift.z = .60 - lo.z
arm.matrix_world = Matrix.Translation(shift) @ arm.matrix_world
bpy.context.view_layer.update()
print('body bounds (blender)', tuple(round(v, 3) for v in lo + shift), tuple(round(v, 3) for v in hi + shift))
# Collide against a soft proxy of the posed body: the low-poly character's
# sharp head and hands snagged the cloth into jagged crumples. A voxel remesh
# plus smoothing gives the rounded volume a body under a blanket reads as.
deps = bpy.context.evaluated_depsgraph_get()
proxy_mesh = bpy.data.meshes.new_from_object(body.evaluated_get(deps))
proxy_mesh.transform(body.matrix_world)
# Drop the prop the character carries (a cup floating above the hand once
# the arm is lowered): nothing of a person lying on the bed is this high.
import bmesh
bm = bmesh.new()
bm.from_mesh(proxy_mesh)
spine_z = (arm.matrix_world @ arm.pose.bones['Chest'].head).z
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > spine_z + .22], context='VERTS')
bm.to_mesh(proxy_mesh)
bm.free()
proxy = bpy.data.objects.new('body-proxy', proxy_mesh)
scene.collection.objects.link(proxy)
remesh = proxy.modifiers.new('remesh', 'REMESH')
remesh.mode, remesh.voxel_size = 'VOXEL', .03
soft = proxy.modifiers.new('smooth', 'SMOOTH')
soft.factor, soft.iterations = 1.0, 24
bpy.context.view_layer.objects.active = proxy
for mod in list(proxy.modifiers):
    bpy.ops.object.modifier_apply(modifier=mod.name)
proxy.modifiers.new('collision', 'COLLISION')
proxy.collision.thickness_outer = .015
proxy.collision.cloth_friction = 12
body.hide_viewport = True
chest = arm.matrix_world @ arm.pose.bones['Chest'].head

def render(path, eye, look, hide):
    cam_data = bpy.data.cameras.new('cam')
    cam_data.lens = 28
    cam = bpy.data.objects.new('cam', cam_data)
    scene.collection.objects.link(cam)
    cam.location = B(*eye)
    cam.rotation_euler = (B(*look) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    for o in scene.objects:
        o.hide_render = o.name in hide
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x, scene.render.resolution_y = 960, 540
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


# --- the blanket --------------------------------------------------------------------
# From the headboard over the pillows to past the foot, wide enough to fold
# down both sides of the bed.
length = (2.37 - .465) + .30
width = 1.0 + 2 * .45
centre_z = 2.36 - length / 2
bpy.ops.mesh.primitive_grid_add(x_subdivisions=72, y_subdivisions=96, size=1, location=B(1.15, 1.34, centre_z))
blanket = bpy.context.active_object
blanket.name = 'Cobertor do sono'
blanket.scale = (width, length, 1)
bpy.ops.object.transform_apply(scale=True)
cloth = blanket.modifiers.new('cloth', 'CLOTH')
s = cloth.settings
s.quality = 12
s.mass = .6
s.air_damping = 4
s.tension_stiffness = s.compression_stiffness = 30
s.shear_stiffness = 15
s.bending_stiffness = 2.5
s.tension_damping = s.compression_damping = s.shear_damping = 10
cloth.collision_settings.collision_quality = 4
cloth.collision_settings.distance_min = .006
# Self-collision crumpled the hem into zig-zags; the body and bed carry the shape.
cloth.collision_settings.use_self_collision = False
cloth.point_cache.frame_start, cloth.point_cache.frame_end = 1, scene.frame_end
DEBUG_FRAMES = set()
for frame in range(1, scene.frame_end + 1):
    scene.frame_set(frame)
    if frame in DEBUG_FRAMES:
        render(PREVIEW.replace('.png', f'-f{frame}.png'), (-.35, 1.55, .6), (1.15, .6, 1.55), {body.name, 'body-proxy', 'floor'})

# Freeze the settled cloth into a plain mesh.
deps = bpy.context.evaluated_depsgraph_get()
frozen = bpy.data.meshes.new_from_object(blanket.evaluated_get(deps))
frozen.transform(blanket.matrix_world)
result = bpy.data.objects.new('Cobertor do sono', frozen)
scene.collection.objects.link(result)
for poly in frozen.polygons:
    poly.use_smooth = True
# Soften the collision jaggies (low-poly head and hands) a little.
smooth = result.modifiers.new('smooth', 'SMOOTH')
smooth.factor, smooth.iterations = .45, 3
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
smoothed = bpy.data.meshes.new_from_object(result.evaluated_get(deps))
result.modifiers.clear()
result.data = smoothed
frozen = smoothed
for poly in frozen.polygons:
    poly.use_smooth = True
result['chest'] = [round(chest.x, 4), round(chest.z, 4), round(-chest.y, 4)]   # game coords for breathing
mat = bpy.data.materials.new('Cobertor do sono')
mat.use_backface_culling = False
frozen.materials.append(mat)

if PREVIEW:
    others = {'floor', 'Cobertor do sono'}
    render(PREVIEW.replace('.png', '-room.png'), (-.35, 1.55, .6), (1.15, .6, 1.55), {blanket.name, body.name, 'body-proxy', 'floor'})
    render(PREVIEW.replace('.png', '-top.png'), (1.15, 3.2, 1.45), (1.15, .5, 1.42), {blanket.name, body.name, 'body-proxy', 'floor'})
    result.hide_render = True
    render(PREVIEW.replace('.png', '-pose.png'), (-.35, 1.55, .6), (1.15, .6, 1.55), {blanket.name, result.name, body.name, 'floor'})
    render(PREVIEW.replace('.png', '-posetop.png'), (1.15, 3.2, 1.45), (1.15, .5, 1.42), {blanket.name, result.name, 'floor'})

bpy.ops.object.select_all(action='DESELECT')
result.select_set(True)
bpy.context.view_layer.objects.active = result
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_yup=True,
                          export_extras=True, export_normals=True, export_texcoords=True,
                          export_materials='EXPORT', export_animations=False)
print('sleeper blanket', len(frozen.vertices), 'verts', len(frozen.polygons), 'faces ->', OUT)
