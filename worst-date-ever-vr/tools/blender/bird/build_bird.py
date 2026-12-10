"""Build the Worst Date Ever opening-cinematic bird.

    blender -b --python tools/blender/bird/build_bird.py [-- --no-export]

Input : tools/blender/bird/source/American_Robin_Mesh.blend (Soltorch Games,
        fetched by fetch_source.py; see docs/opening-cinematic/bird.md).
Output: tools/blender/bird/bird.blend  (authored source, local only)
        tools/blender/bird/build/bird.raw.glb (exporter output; optimize_bird.mjs -> public/assets/bird/bird.glb)
        public/assets/bird/bird.clips.json (clip timing metadata used by the runtime)

The robin is re-tinted as a sabia-laranjeira (Turdus rufiventris, same genus,
Brazil's national bird) and gets the cinematic clip set. Every clip is
composed from poses sampled out of Soltorch's hand-keyed source clips plus
armature-space offsets, so the original feather/body motion survives.

Armature space (Blender): +X = bird's left, -Y = forward (beak), +Z = up.
The rig is mirror-symmetric: a positive *flap* angle raises both wings,
while *sweep* (tips backward) and *twist* (leading edge up) flip sign on .R.
"""
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Quaternion, Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SRC = HERE / 'source' / 'American_Robin_Mesh.blend'
OUT_BLEND = HERE / 'bird.blend'
OUT_DIR = ROOT / 'public' / 'assets' / 'bird'
FPS = 24
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

bpy.ops.wm.open_mainfile(filepath=str(SRC))
scene = bpy.context.scene
scene.render.fps = FPS
arm = bpy.data.objects['Armature']
mesh = next(o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm)
mesh.name = 'Bird_Mesh'
arm.name = 'Bird'
for o in list(bpy.data.objects):
    if o not in (arm, mesh):
        bpy.data.objects.remove(o)
if mesh.animation_data:
    mesh.animation_data.action = None
for ad in (arm.animation_data, mesh.data.shape_keys.animation_data):
    if ad:
        for t in list(ad.nla_tracks):
            ad.nla_tracks.remove(t)
        ad.action = None
bpy.data.actions.remove(bpy.data.actions['Cube.001Action'])
BONES = [b.name for b in arm.data.bones]
REST = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}
SHAPE = 'Wings_Folded'

# ---------------------------------------------------------------- texture
def retint():
    image = mesh.active_material.node_tree.nodes['Image Texture'].image if 'Image Texture' in mesh.active_material.node_tree.nodes \
        else next(n.image for n in mesh.active_material.node_tree.nodes if n.type == 'TEX_IMAGE')
    image.filepath = str(HERE / 'source' / 'American_Robin_Tex.png')
    image.source = 'FILE'
    image.reload()
    w, h = image.size
    px = list(image.pixels[:])

    def lerp(a, b, t):
        return [a[i] + (b[i] - a[i]) * t for i in range(3)]

    for y in range(h):
        for x in range(w):
            i = (y * w + x) * 4
            r, g, b = px[i:i + 3]
            u = x / w
            if u < 24 / 256:            # head/back/wings: grey-black -> olive-brown
                lum = max(0.0, min(1.0, (r - .04) / .27))
                c = lerp((.27, .225, .165), (.56, .48, .355), lum)
            elif 51 / 256 <= u < 102 / 256:  # breast: robin orange -> rufous
                m = (r + g + b) / 3
                c = [m + (r - m) * .82, m + (g - m) * .80, m + (b - m) * .85]
                c = [c[0] * .96, c[1] * .92, c[2] * .9]
            elif 192 / 256 <= u < 229 / 256:  # beak: bright yellow -> olive-yellow
                c = lerp((r, g, b), (.62, .52, .24), .45)
            else:
                continue
            px[i:i + 3] = c
    image.pixels[:] = px
    image.name = 'bird_sabia_tex'
    image.filepath_raw = str(HERE / 'bird_sabia_tex.png')
    image.file_format = 'PNG'
    image.save()
    image.pack()
    mesh.active_material.name = 'Bird_Mat'


retint()

# ---------------------------------------------------------------- pose io
def channelbag(action, kind):
    slot = next((s for s in action.slots if s.identifier.startswith(kind)), None)
    if slot is None:
        return None
    for layer in action.layers:
        for strip in layer.strips:
            cb = strip.channelbag(slot)
            if cb:
                return cb
    return None


class Pose:
    def __init__(self):
        self.loc = {b: Vector() for b in BONES}
        self.rot = {b: Quaternion() for b in BONES}
        self.scale = {b: Vector((1, 1, 1)) for b in BONES}
        self.shape = 0.0

    def copy(self):
        p = Pose()
        p.loc = {k: v.copy() for k, v in self.loc.items()}
        p.rot = {k: v.copy() for k, v in self.rot.items()}
        p.scale = {k: v.copy() for k, v in self.scale.items()}
        p.shape = self.shape
        return p

    # armature-space helpers (valid while the parent chain is near rest)
    def turn(self, bone, axis, degrees):
        local = (REST[bone].inverted() @ Vector(axis)).normalized()
        self.rot[bone] = Quaternion(local, math.radians(degrees)) @ self.rot[bone]
        return self

    def move(self, bone, delta):
        self.loc[bone] += REST[bone].inverted() @ Vector(delta)
        return self

    def take(self, other, bones):
        for b in bones:
            self.loc[b] = other.loc[b].copy()
            self.rot[b] = other.rot[b].copy()
            self.scale[b] = other.scale[b].copy()
        return self


def sample(action_name, frame):
    action = bpy.data.actions[action_name]
    p = Pose()
    cb = channelbag(action, 'OB')
    for fc in cb.fcurves:
        if '"' not in fc.data_path:
            continue
        bone = fc.data_path.split('"')[1]
        prop = fc.data_path.rsplit('.', 1)[1]
        v = fc.evaluate(frame)
        if prop == 'location':
            p.loc[bone][fc.array_index] = v
        elif prop == 'rotation_quaternion':
            p.rot[bone][fc.array_index] = v
        elif prop == 'scale':
            p.scale[bone][fc.array_index] = v
    for q in p.rot.values():
        q.normalize()
    kb = channelbag(action, 'KE')
    if kb:
        for fc in kb.fcurves:
            if SHAPE in fc.data_path:
                p.shape = fc.evaluate(frame)
    return p


def mix(a, b, t):
    p = a.copy()
    for k in BONES:
        p.loc[k] = a.loc[k].lerp(b.loc[k], t)
        p.rot[k] = a.rot[k].slerp(b.rot[k], t)
        p.scale[k] = a.scale[k].lerp(b.scale[k], t)
    p.shape = a.shape + (b.shape - a.shape) * t
    return p


def write(name, keys, loop=False):
    """keys: list of (frame, Pose). Writes one layered action with an armature
    slot and a shape-key slot so the glTF exporter emits one clip."""
    if name in bpy.data.actions:
        bpy.data.actions.remove(bpy.data.actions[name])
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    s_arm = action.slots.new(id_type='OBJECT', name=arm.name)
    s_key = action.slots.new(id_type='KEY', name=mesh.data.shape_keys.name)
    strip = action.layers.new('Layer').strips.new(type='KEYFRAME')
    cb = strip.channelbag(s_arm, ensure=True)
    kb = strip.channelbag(s_key, ensure=True)
    keys = sorted(keys, key=lambda k: k[0])
    prev = {}
    for b in BONES:
        g = cb.groups.new(b)
        curves = {}
        for prop, n in (('location', 3), ('rotation_quaternion', 4), ('scale', 3)):
            for i in range(n):
                fc = cb.fcurves.new(f'pose.bones["{b}"].{prop}', index=i)
                fc.group = g
                curves[(prop, i)] = fc
        for frame, pose in keys:
            q = pose.rot[b].copy()
            if b in prev and prev[b].dot(q) < 0:
                q.negate()
            prev[b] = q
            for i in range(3):
                curves[('location', i)].keyframe_points.insert(frame, pose.loc[b][i], options={'FAST'})
                curves[('scale', i)].keyframe_points.insert(frame, pose.scale[b][i], options={'FAST'})
            for i in range(4):
                curves[('rotation_quaternion', i)].keyframe_points.insert(frame, q[i], options={'FAST'})
    fs = kb.fcurves.new(f'key_blocks["{SHAPE}"].value', index=0)
    for frame, pose in keys:
        fs.keyframe_points.insert(frame, max(0.0, min(1.0, pose.shape)), options={'FAST'})
    for fc in list(cb.fcurves) + list(kb.fcurves):
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
            kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
        fc.update()
    action.frame_range = (keys[0][0], keys[-1][0])
    action.use_frame_range = True
    action.use_cyclic = loop
    return action


# ---------------------------------------------------------------- building blocks
LEG = [b for b in BONES if b.startswith(('Hip', 'Thigh', 'Shin', 'Foot', 'Toe', 'Thumb', 'IK_'))]
WING_L = [b for b in BONES if b.endswith('.L') and b.startswith(('Shoulder', 'Wing', 'Feathers'))]
WING_R = [b for b in BONES if b.endswith('.R') and b.startswith(('Shoulder', 'Wing', 'Feathers'))]
TOES = [b for b in BONES if b.startswith(('Toe', 'Thumb'))]
REST_POSE = Pose()                          # bind pose: wings fully spread
FOLDED = sample('A_Idle_01', 1)             # perched, wings folded (shape 1)
FLY = [sample('A_Fly_01', f) for f in range(1, 17)]
TUCK = FLY[0].copy()                        # flight leg tuck from the source clip


def tuck(p):
    return p.take(TUCK, LEG)


def wings(p, flap=0.0, sweep=0.0, twist=0.0, mid=0.0, tip=0.0, fan=0.0, side='LR'):
    """Armature-space wing offsets in degrees. flap>0 raises, sweep>0 moves the
    tips backward, twist>0 raises the leading edge, mid/tip bend the outer
    segments upward, fan spreads the feather groups (primaries open)."""
    for s, sign in (('L', 1), ('R', -1)):
        if s not in side:
            continue
        up = -1 if s == 'L' else 1             # rotation about +Y raising this wing
        p.turn(f'WingBase.{s}', (0, 1, 0), up * flap)
        p.turn(f'WingBase.{s}', (0, 0, 1), sign * sweep)
        p.turn(f'WingBase.{s}', (1, 0, 0), -twist)
        p.turn(f'WingMid.{s}', (0, 1, 0), up * mid)
        p.turn(f'WingTip.{s}', (0, 1, 0), up * tip)
        for i, k in enumerate((1, 2, 3, 4, 5)):
            p.turn(f'Feathers{k}.{s}', (0, 0, 1), -sign * fan * (0.3 + 0.18 * i))
    return p


def tail(p, lift=0.0, fan=0.0, twist=0.0):
    p.turn('Tail_Base', (1, 0, 0), lift)
    p.turn('Tail_Base', (0, 1, 0), twist)
    p.turn('Tail.L', (0, 0, 1), -fan)
    p.turn('Tail.R', (0, 0, 1), fan)
    return p


def body_pitch(p, nose_up, bone='Root'):
    return p.turn(bone, (1, 0, 0), -nose_up)


def roll(p, left_down, bone='Root'):
    return p.turn(bone, (0, 1, 0), left_down)


def head(p, yaw=0.0, tilt=0.0, pitch=0.0):
    """yaw>0 looks to the bird's left; distributed over neck and head."""
    for bone, w in (('Neck2', .2), ('Neck3', .3), ('Head', .5)):
        p.turn(bone, (0, 0, 1), yaw * w)
    p.turn('Head', (0, 1, 0), tilt)
    p.turn('Head', (1, 0, 0), -pitch)
    return p


import os
GRIP = tuple(float(v) for v in os.environ.get('BIRD_GRIP', '-12,14,-10,14').split(','))


def grip(p, amount=1.0):
    """Toes conform to a flat sill: front toes press down at the tips, hallux
    presses back/down. Small angles keep tips at the contact plane."""
    mid, tip, tmid, ttip = GRIP
    for s in 'LR':
        p.turn(f'ToeMid.{s}', (1, 0, 0), mid * amount)
        p.turn(f'ToeTip.{s}', (1, 0, 0), tip * amount)
        p.turn(f'ThumbMid.{s}', (1, 0, 0), -tmid * amount)
        p.turn(f'ThumbTip.{s}', (1, 0, 0), -ttip * amount)
    return p


def open_toes(p, amount=1.0):
    for s in 'LR':
        p.turn(f'ToeBase.{s}', (1, 0, 0), -25 * amount)
        p.turn(f'ToeMid.{s}', (1, 0, 0), -10 * amount)
        p.turn(f'ThumbBase.{s}', (1, 0, 0), 25 * amount)
    return p


def legs_forward(p, fwd=0.0, down=0.0, spread=0.0):
    for s, x in (('L', 1), ('R', -1)):
        p.move(f'IK_Leg.{s}', (x * spread, -fwd, -down))
    return p


def glide_pose(t=0.0):
    """Near-full extension; t in [0,1) drives a slow breathing undulation."""
    w = math.sin(t * 2 * math.pi)
    p = tuck(REST_POSE.copy())
    wings(p, flap=9 + 2.5 * w, sweep=6, twist=3, mid=-1 + 1.5 * w, tip=3 - 2 * w, fan=1)
    tail(p, lift=2 + 1.5 * math.sin(t * 2 * math.pi + 1), fan=4, twist=1.2 * math.sin(t * 4 * math.pi))
    p.move('Root', (0, 0, .003 * w))
    head(p, pitch=-3)
    return p


# ---------------------------------------------------------------- clips
CLIPS = {}


def clip(name, keys, loop, **meta):
    write(name, keys, loop)
    CLIPS[name] = {'frames': keys[-1][0] - keys[0][0], 'seconds': round((keys[-1][0] - keys[0][0]) / FPS, 4),
                   'loop': loop, **meta}


# Idle: source ground idle, unchanged (subtle breathing and looking around).
idle_src = 'A_Idle_01'
clip('Idle', [(f, sample(idle_src, f)) for f in range(1, 121, 4)] + [(121, sample(idle_src, 1))], True)

# Fly_Flap: the source flap cycle with the clip's own leg tuck, keyed every frame.
clip('Fly_Flap', [(f, tuck(FLY[(f - 1) % 16].copy())) for f in range(1, 18)], True)

# Fly_Glide: wings almost fully extended, 2 s breathing loop.
clip('Fly_Glide', [(1 + i * 6, glide_pose(i / 8)) for i in range(9)], True)


def bank(left):
    keys = []
    s = 1 if left else -1
    for i in range(9):
        t = i / 8
        p = glide_pose(t)
        roll(p, s * 18)
        inner, outer = ('L', 'R') if left else ('R', 'L')
        wings(p, sweep=8, mid=-4, flap=-3, side=inner)        # inner wing tucks slightly
        wings(p, sweep=-4, tip=4, side=outer)                 # outer wing reaches
        tail(p, twist=-s * 10, fan=4)
        head(p, yaw=s * 9, tilt=-s * 16)                     # head stays level, looks into the turn
        keys.append((1 + i * 6, p))
    return keys


clip('Bank_Left', bank(True), True, left_wing_down_deg=18)
clip('Bank_Right', bank(False), True, left_wing_down_deg=-18)


def descend_pose(t):
    p = glide_pose(t)
    body_pitch(p, -12)
    wings(p, flap=10, sweep=16, mid=-6, tip=-4)
    tail(p, lift=6, fan=-2)
    head(p, pitch=10)                                       # looks down at the street
    return p


clip('Descend', [(1 + i * 6, descend_pose(i / 8)) for i in range(9)], True, nose_up_deg=-12)


def flare_pose(t=0.0, amount=1.0):
    """Braking: body up, wings forward with high angle of attack, tail fanned
    down, legs reaching forward, toes open."""
    w = math.sin(t * 2 * math.pi)
    p = REST_POSE.copy().take(TUCK, LEG)
    body_pitch(p, 32 * amount)
    wings(p, flap=(22 + 8 * w) * amount, sweep=-26 * amount, twist=34 * amount, mid=(8 - 6 * w) * amount,
          tip=(10 + 10 * w) * amount, fan=14 * amount)
    tail(p, lift=-26 * amount, fan=22 * amount)
    head(p, pitch=-30 * amount)                              # keep gaze level while body pitches
    stance = REST_POSE.copy()
    legs_forward(stance, fwd=.028, down=.004)
    open_toes(stance, 1)
    p.take(mix(TUCK, stance, amount), LEG)
    return p


def body_pivot(p):
    """Move a Root rotation onto Body so the bird pitches about its hips and
    the IK foot targets (children of Root) stay level."""
    p.rot['Body'] = p.rot['Root'] @ p.rot['Body']
    p.rot['Root'] = Quaternion()
    return p


clip('Brake_Flare', [(1 + i * 4, body_pivot(flare_pose(i / 4))) for i in range(5)], True, nose_up_deg=32)

# ---------------------------------------------------------------- Landing (root motion)
# Root starts LAND_OFFSET behind/above the contact point and eases into it.
LAND_CONTACT = 20
LAND_END = 52
LAND_OFFSET = Vector((0.0, 0.90, 0.34))     # Blender armature space: +Y behind, +Z up


def perch_base():
    p = FOLDED.copy()
    for b in LEG:          # feet pinned at the bind stance on the contact plane
        p.loc[b] = REST_POSE.loc[b].copy()
        p.rot[b] = REST_POSE.rot[b].copy()
    p.take(FOLDED, [b for b in LEG if b.startswith(('Hip', 'Thigh', 'IK_Pole'))])
    return grip(p, 1)


PERCH0 = perch_base()


def landing():
    keys = []
    for f in range(0, LAND_END + 1, 2):
        frame = f + 1
        if f <= LAND_CONTACT:
            t = f / LAND_CONTACT
            e = 1 - (1 - t) ** 2                       # decelerating approach
            k = 1 - (1 - t) ** 2.3
            # flare builds to full, then eases to 60% as the feet arrive so the
            # tail does not swing far below the sill at touchdown
            amount = 1.0 if t < .75 else 1 - .4 * (t - .75) / .25
            p = flare_pose(t * 2.5, amount)            # 2.5 braking beats
            off = LAND_OFFSET * 1.0
            p.move('Root', (0, off.y * (1 - e), off.z * (1 - k)))
            reach = .028 * (1 - t) + .006
            height = off.z * (1 - k)
            stance = REST_POSE.copy()
            legs_forward(stance, fwd=reach, down=min(.012, height) * (1 - t))
            open_toes(stance, 1 - t * .6)
            p.take(stance, LEG)
            if f >= LAND_CONTACT - 4:                  # wings go high just before contact
                u = (f - (LAND_CONTACT - 4)) / 4
                wings(p, flap=40 * u, sweep=10 * u, twist=-10 * u)
        else:
            t = (f - LAND_CONTACT) / (LAND_END - LAND_CONTACT)
            settle = flare_pose(0, .6 * max(0.0, 1 - t * 2.2))
            settle.take(PERCH0, LEG)
            # wings: up high -> fold into the folded rest pose (shape key 0 -> 1)
            fold = min(1.0, max(0.0, (t - .12) / .55))
            fold = fold * fold * (3 - 2 * fold)
            up = REST_POSE.copy()
            wings(up, flap=40 * (1 - fold), sweep=10)
            p = mix(settle, PERCH0, min(1.0, t * 1.6))
            wing_src = mix(up, PERCH0, fold)
            p.take(wing_src, WING_L + WING_R)
            p.shape = fold
            # contact absorption and a balance wobble (body only; feet stay locked)
            dip = math.sin(min(1.0, t * 3.2) * math.pi) * .009
            p.move('Body', (0, 0, -dip))
            wob = math.sin(t * math.pi * 3.0) * math.exp(-t * 3.5)
            p.turn('Body', (1, 0, 0), -14 * wob)
            p.turn('Body', (0, 1, 0), 5 * wob)
            tail(p, lift=18 * wob, fan=10 * (1 - fold))
            head(p, pitch=10 * wob)
        # Body pitches over the legs instead of the Root (Root also carries the
        # IK foot targets, so a Root pitch would rotate the toes into the sill).
        keys.append((frame, body_pivot(p)))
    keys[-1] = (keys[-1][0], PERCH0.copy())
    return keys


clip('Landing', landing(), False, contact_frame=LAND_CONTACT, contact_seconds=round(LAND_CONTACT / FPS, 4),
     root_start_offset_gltf=[0.0, LAND_OFFSET.z, -LAND_OFFSET.y],
     entry_speed_mps=round(2 * LAND_OFFSET.length / (LAND_CONTACT / FPS), 3))

# ---------------------------------------------------------------- Perch_Idle
perch_src = 'A_Idle_03'


def perch_frame(f):
    p = sample(perch_src, f)
    p.take(PERCH0, LEG)
    return p


clip('Perch_Idle', [(f, perch_frame(f)) for f in range(1, 121, 4)] + [(121, perch_frame(1))], True)

# ---------------------------------------------------------------- Head_Turn
# Avian head moves: quick snaps between holds. Left = street side when the
# bird faces into the room, then right, then a long curious look inside.
HT = [(1, 0, 0, 0), (8, 0, 0, 0), (11, 62, 4, 0), (26, 66, 0, 0), (30, 0, 0, 0), (34, -70, -4, 0),
      (50, -66, 0, 2), (54, 0, 0, 0), (62, 0, 0, -8), (66, 0, 22, -10), (88, 4, 24, -10), (92, 0, -14, -6),
      (104, 0, -12, -6), (110, 0, 0, 0), (121, 0, 0, 0)]


def head_turn():
    keys = []
    for frame, yaw, tilt, pitch in HT:
        p = perch_frame(1)
        head(p, yaw=yaw, tilt=tilt, pitch=pitch)
        shift = math.sin(frame / 121 * math.pi * 2)
        p.turn('Body', (0, 0, 1), 4 * shift)
        keys.append((frame, p))
    return keys


clip('Head_Turn', head_turn(), False)

# ---------------------------------------------------------------- Takeoff (root motion)
TAKE_PUSH, TAKE_END = 10, 46


def takeoff():
    keys = []
    for f in range(0, TAKE_END + 1, 2):
        frame = f + 1
        if f <= TAKE_PUSH:
            t = f / TAKE_PUSH
            crouch = math.sin(t * math.pi * .85)
            p = PERCH0.copy()
            p.move('Body', (0, -.004 * crouch, -.01 * crouch))
            p.turn('Body', (1, 0, 0), 14 * crouch)          # lean forward
            open_w = max(0.0, (t - .35) / .65)
            up = REST_POSE.copy()
            wings(up, flap=45, sweep=6)
            p.take(mix(PERCH0, up, open_w), WING_L + WING_R)
            p.shape = 1 - open_w
            tail(p, lift=10 * crouch)
        else:
            t = (f - TAKE_PUSH) / (TAKE_END - TAKE_PUSH)
            p = FLY[int((f - TAKE_PUSH) * 1.3) % 16].copy()
            body_pitch(p, 18 * (1 - t))
            legs = mix(PERCH0, TUCK, min(1.0, t * 2.5))
            p.take(legs, LEG)
            e = t * t * (1.6 - .6 * t)
            p.move('Root', (0, -1.3 * e, .45 * math.sin(min(1.0, t * 1.3) * math.pi / 2)))
            p.shape = 0
        keys.append((frame, p))
    return keys


clip('Takeoff', takeoff(), False, liftoff_frame=TAKE_PUSH, root_end_offset_gltf=[0.0, .45, 1.3])

# ---------------------------------------------------------------- Hop_In (in place; runtime moves the bird)
HOP_LIFT, HOP_TOUCH, HOP_END = 6, 34, 50


def hop_in():
    keys = []
    for f in range(0, HOP_END + 1, 1):
        frame = f + 1
        if f <= HOP_LIFT:
            t = f / HOP_LIFT
            crouch = math.sin(t * math.pi * .9)
            p = PERCH0.copy()
            p.move('Body', (0, 0, -.009 * crouch))
            p.turn('Body', (1, 0, 0), 10 * crouch)
            up = REST_POSE.copy()
            wings(up, flap=40)
            p.take(mix(PERCH0, up, t), WING_L + WING_R)
            p.shape = 1 - t
        elif f <= HOP_TOUCH:
            t = (f - HOP_LIFT) / (HOP_TOUCH - HOP_LIFT)
            p = FLY[int((f - HOP_LIFT) * 1.35) % 16].copy()   # three short stabilising beats
            body_pitch(p, 10 + 22 * t)
            stance = REST_POSE.copy()
            legs_forward(stance, fwd=.02 * t, down=.004 * t)
            open_toes(stance, t)
            p.take(mix(TUCK, stance, min(1.0, t * 1.4)), LEG)
            if t > .8:
                wings(p, flap=40 * (t - .8) / .2)
            p.shape = 0
        else:
            t = (f - HOP_TOUCH) / (HOP_END - HOP_TOUCH)
            up = REST_POSE.copy()
            wings(up, flap=40 * (1 - t))
            p = mix(up, PERCH0, t * t * (3 - 2 * t))
            p.take(PERCH0, LEG)
            p.shape = min(1.0, t * 1.3)
            wob = math.sin(t * math.pi * 2.5) * math.exp(-t * 3)
            p.turn('Body', (1, 0, 0), -10 * wob)
            p.move('Body', (0, 0, -.007 * math.sin(min(1, t * 3) * math.pi)))
        keys.append((frame, p))
    return keys


clip('Hop_In', hop_in(), False, liftoff_frame=HOP_LIFT, touchdown_frame=HOP_TOUCH,
     liftoff_seconds=round(HOP_LIFT / FPS, 4), touchdown_seconds=round(HOP_TOUCH / FPS, 4))

# ---------------------------------------------------------------- save / export
for a in list(bpy.data.actions):
    if a.name.startswith('A_'):
        a.use_fake_user = True          # source clips stay in the .blend for reference
arm.animation_data_create()
mesh.data.shape_keys.animation_data_create()
arm.animation_data.action = bpy.data.actions['Perch_Idle']
arm.animation_data.action_slot = bpy.data.actions['Perch_Idle'].slots[0]
bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND), compress=True)

meta = {
    'fps': FPS,
    'source': 'Soltorch Games - Animated Low Poly Bird: American Robin (free sample), retinted as sabia-laranjeira',
    'axes': {'up': '+Y', 'forward': '+Z', 'left': '+X', 'units': 'meters', 'origin': 'between the feet on the contact plane'},
    'clips': CLIPS,
}
OUT_DIR.mkdir(parents=True, exist_ok=True)
(OUT_DIR / 'bird.clips.json').write_text(json.dumps(meta, indent=2) + '\n')
print('CLIPS', json.dumps(CLIPS))

if '--no-export' not in args:
    for a in list(bpy.data.actions):
        if a.name.startswith('A_'):
            bpy.data.actions.remove(a)
    (HERE / 'build').mkdir(exist_ok=True)
    arm.animation_data.action = None
    # One NLA track per clip on the armature and on the shape keys; the
    # exporter merges same-named tracks into one glTF animation (TRS + morph).
    key_ad = mesh.data.shape_keys.animation_data
    key_ad.action = None
    for name in CLIPS:
        action = bpy.data.actions[name]
        for ad, kind in ((arm.animation_data, 'OB'), (key_ad, 'KE')):
            track = ad.nla_tracks.new()
            track.name = name
            strip = track.strips.new(name, int(action.frame_range[0]), action)
            strip.action_slot = next(sl for sl in action.slots if sl.identifier.startswith(kind))
            track.mute = False
    bpy.ops.export_scene.gltf(
        filepath=str(HERE / 'build' / 'bird.raw.glb'), export_format='GLB',
        export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_anim_slide_to_zero=True,
        export_optimize_animation_size=True, export_def_bones=False, export_morph=True,
        export_morph_normal=False, export_skins=True, export_yup=True, export_apply=False,
        export_image_format='AUTO')
    print('EXPORTED', HERE / 'build' / 'bird.raw.glb')
