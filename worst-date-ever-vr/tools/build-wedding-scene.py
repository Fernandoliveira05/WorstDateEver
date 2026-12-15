"""Build and export the wedding pavilion. Run inside Blender, including via MCP."""
import math
import random
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix

OUTPUT = Path(__file__).resolve().parents[1] / "public/assets/date/wedding/altar.glb"
randomizer = random.Random(2408)
window = bpy.context.window
previous_scene = window.scene
scene = bpy.data.scenes.new("Wedding pavilion")
window.scene = scene
batches = {}
sphere_meshes = {}


def material(name, color, metallic=0, roughness=.8):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    batches[mat] = []
    return mat


ivory = material("Almond stone", (.94, .82, .68))
marble = material("Peach pavement", (.86, .66, .51))
linen = material("Vanilla linen", (1, .93, .77))
lilac = material("Lavender paving", (.55, .45, .78))
gold = material("Honey trim", (.95, .56, .18), .26, .42)
wine = material("Cranberry velvet", (.53, .033, .071))
red = material("Coral satin", (.94, .13, .21))
foliage = material("Mint hedge", (.062, .49, .30))
leaf_light = material("Lime topiary", (.28, .70, .36))
grass = material("Meadow", (.30, .63, .38))
hill = material("Blue-green hills", (.22, .58, .52))
cloud = material("Cloud white", (.97, .96, 1))
ribbon = material("Periwinkle ribbon", (.29, .35, .75))
seat = material("Iris seat fabric", (.30, .26, .60))
flowers = [
    material("Buttercream petals", (1, .89, .59)),
    material("Pink petals", (.96, .27, .51)),
    material("Coral petals", (.92, .22, .25)),
    material("Lilac petals", (.61, .41, .88)),
]
guest_skins = [
    material("Guest apricot", (.90, .60, .37)),
    material("Guest rosy beige", (.88, .45, .42)),
    material("Guest bronze", (.48, .25, .18)),
    material("Guest honey", (.68, .39, .20)),
]
guest_coats = [
    material("Guest plum", (.36, .15, .44)),
    material("Guest blue", (.19, .34, .60)),
    material("Guest teal", (.10, .45, .41)),
    material("Guest rose", (.74, .24, .40)),
    material("Guest amber", (.65, .37, .12)),
]
guest_hair = [
    material("Guest chestnut", (.22, .105, .074)),
    material("Guest espresso", (.09, .045, .063)),
    material("Guest caramel", (.56, .29, .11)),
    material("Guest silver", (.53, .48, .57)),
]
ink = material("Guest eyes", (.075, .041, .061))
cheek = material("Guest blush", (.91, .29, .33))


def adopt(mat, size, round_surface=False):
    obj = bpy.context.object
    obj.scale = (size[0], size[2], size[1])
    obj.data.materials.append(mat)
    if round_surface:
        for face in obj.data.polygons:
            face.use_smooth = True
    batches[mat].append(obj)
    return obj


def box(mat, x, y, z, width, height, depth):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -z, y))
    return adopt(mat, (width, height, depth))


def rounded_box(mat, x, y, z, width, height, depth, bevel):
    mesh = bpy.data.meshes.new(mat.name)
    model = bmesh.new()
    bmesh.ops.create_cube(model, size=1, matrix=Matrix.Diagonal((width, depth, height, 1)))
    bmesh.ops.bevel(model, geom=list(model.edges), offset=bevel, segments=3, affect='EDGES')
    model.to_mesh(mesh)
    model.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(mat.name, mesh)
    scene.collection.objects.link(obj)
    obj.location = (x, -z, y)
    batches[mat].append(obj)
    return obj


def orb(mat, x, y, z, width, height, depth):
    segments, rings = (8, 6) if max(width, height, depth) < .13 else (12, 8)
    key = (mat, segments, rings)
    if key not in sphere_meshes:
        mesh = bpy.data.meshes.new(mat.name)
        model = bmesh.new()
        bmesh.ops.create_uvsphere(model, u_segments=segments, v_segments=rings, radius=1)
        model.to_mesh(mesh)
        model.free()
        mesh.materials.append(mat)
        for face in mesh.polygons:
            face.use_smooth = True
        sphere_meshes[key] = mesh
    obj = bpy.data.objects.new(mat.name, sphere_meshes[key].copy())
    scene.collection.objects.link(obj)
    obj.location = (x, -z, y)
    obj.scale = (width, depth, height)
    batches[mat].append(obj)
    return obj


def pillar(mat, x, y, z, radius, height):
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=radius, depth=height,
                                        location=(x, -z, y))
    return adopt(mat, (1, 1, 1), True)


def arch(mat, x, y, z, radius, width):
    bpy.ops.mesh.primitive_torus_add(major_segments=72, minor_segments=8, location=(x, -z, y),
                                    major_radius=radius, minor_radius=width,
                                    rotation=(math.pi / 2, 0, 0))
    return adopt(mat, (1, 1, 1), True)


def bouquet(x, y, z, count, spread):
    for index in range(count):
        dx = randomizer.uniform(-spread, spread)
        dy = randomizer.uniform(-spread, spread)
        dz = randomizer.uniform(-spread * .4, spread * .4)
        size = randomizer.uniform(.055, .13)
        leaf = orb(foliage if index % 2 else leaf_light, x+dx, y+dy, z+dz, size*1.9, size*.47, size)
        leaf.rotation_euler.y = randomizer.uniform(-1.2, 1.2)
        if index % 2:
            color = randomizer.choice(flowers)
            for petal in range(5):
                angle = petal * math.tau / 5
                obj = orb(color, x+dx+math.cos(angle)*size*.48, y+dy+math.sin(angle)*size*.48,
                          z+dz-.045, size*.75, size*.75, size*.52)
                obj.rotation_euler.y = angle
            orb(linen, x+dx, y+dy, z+dz-.07, size*.45, size*.45, size*.3)


def blossom(x, y, z, radius, petal, center=gold):
    for index in range(6):
        angle = index * math.tau / 6
        shape = orb(petal, x + math.cos(angle) * radius * .66, y + math.sin(angle) * radius * .66,
                    z, radius * .57, radius * .37, radius * .23)
        shape.rotation_euler.y = -angle
    orb(center, x, y, z - radius * .20, radius * .45, radius * .45, radius * .24)


def topiary(x, z, height, petal):
    rounded_box(lilac, x, .23, z, .67, .45, .67, .10)
    rounded_box(linen, x, .47, z, .75, .16, .75, .055)
    orb(foliage, x, .76, z, .51, .43, .40)
    orb(leaf_light, x - .17, height - .31, z, .36, .32, .33)
    orb(foliage, x + .19, height - .26, z + .02, .34, .37, .37)
    orb(leaf_light, x, height, z + .04, .33, .29, .29)
    for index, (dx, dy) in enumerate(((-.23, -.13), (.12, .03), (.28, -.34))):
        blossom(x + dx, height + dy, z - .31, .13, petal if index != 1 else flowers[0])


def guest(x, z, palette, facing):
    skin, coat, hair, accessory, height = palette
    # The faces point toward the couple, including the two end seats.
    angle = math.atan2(facing, 1)
    def detail(mat, dx, y, dz, sx, sy, sz):
        item = orb(mat, x + dx * math.cos(angle) - dz * math.sin(angle), y,
                   z + dx * math.sin(angle) + dz * math.cos(angle), sx, sy, sz)
        item.rotation_euler.z = -angle
        return item

    detail(coat, 0, .73, .02, .195, .28, .145)
    detail(coat, -.118, .73, -.09, .089, .17, .086)
    detail(coat, .118, .72, -.092, .088, .16, .087)
    detail(skin, -.111, .62, -.153, .055, .056, .052)
    detail(skin, .122, .623, -.151, .056, .057, .052)
    detail(skin, 0, height - .145, .006, .070, .083, .066)
    detail(skin, 0, height, -.026, .146, .154, .132)
    for side in (-1, 1):
        detail(skin, .135 * side, height - .019, -.025, .035, .041, .037)
        detail(ink, .052 * side, height + .005, -.151, .015, .026, .009)
        detail(linen, .052 * side - .004, height + .015, -.159, .005, .007, .005)
        detail(cheek, .086 * side, height - .040, -.138, .023, .012, .008)
    for j in (-1, 0, 1):
        detail(ink, j * .014, height - .052 + abs(j) * .006, -.151, .015, .006, .006)
    if accessory == 0:  # swept hair and bow tie
        for j in (-1, 0, 1):
            tuft = detail(hair, j * .075, height + .116 - abs(j)*.018, -.020, .088, .070, .119)
            tuft.rotation_euler.y = -.35
        detail(gold, -.030, height - .188, -.138, .042, .020, .019)
        detail(gold, .030, height - .188, -.138, .042, .020, .019)
    elif accessory == 1:  # pillbox hat and pearl earrings
        detail(hair, 0, height + .077, .012, .152, .092, .136)
        detail(coat, -.041, height + .152, -.010, .105, .046, .105)
        detail(gold, -.051, height + .149, -.109, .072, .013, .016)
        for side in (-1, 1):
            detail(linen, .144 * side, height - .050, -.051, .015, .020, .013)
    elif accessory == 2:  # curls and a lapel flower
        for j in (-2, -1, 0, 1, 2):
            detail(hair, j * .066, height + .115 - abs(j)*.021, .008, .069, .068, .129)
        for dz in (.04, .062):
            detail(hair, -.123, height + .029, dz, .057, .102, .080)
            detail(hair, .123, height + .029, dz, .057, .102, .080)
        detail(flowers[1], -.082, height - .202, -.125, .035, .036, .023)
        detail(gold, -.082, height - .202, -.144, .014, .013, .011)
    else:  # low bun and scarf
        detail(hair, 0, height + .066, .003, .151, .109, .133)
        detail(hair, .117, height + .027, .075, .074, .076, .070)
        detail(ribbon, 0, height - .159, -.019, .092, .028, .090)
        detail(ribbon, .038, height - .193, -.109, .046, .053, .022)


def landscape():
    box(grass, 0, -.23, 0, 40, .30, 44)
    for side in (-1, 1):
        for index, z in enumerate((-11, -6.2, -.8, 4.0, 9.0)):
            x = side * (7.3 + (index % 2) * 1.4)
            width = 2.1 + .29 * (index % 3)
            orb(hill if index % 2 else leaf_light, x, -.23, z, width, 1.8 + (index % 3)*.5, 2.4)
            orb(grass, x + side*1.6, -.24, z + .6, 2.3, 1.8, 2.03)
        for z in (-7.8, -4, .1, 3.5, 7.7):
            x = side * (4.9 + randomizer.random()*.48)
            for dot in (-1, 0, 1):
                orb(foliage if dot else leaf_light, x+dot*.56, .48, z+dot*.19, .74, .76 - abs(dot)*.20, .59)
            blossom(x - side * .38, .71, z-.64, .30, flowers[int(z) % len(flowers)])
            blossom(x + side * .17, .49, z-.61, .22, flowers[(int(z)+1) % len(flowers)])
        for index, (z, height) in enumerate(((-12, 4.7), (-6, 5.7), (3, 5.1), (10, 5.6))):
            x = side * (6.3 + (index%2)*2.2)
            for j in (-1, 0, 1):
                orb(cloud, x+j*.63, height-abs(j)*.18, z+j*.04, .84, .48, .55)
    for x, y, z, radius in ((0, -.22, -11.3, 3.5), (-3.7, -.22, 10.9, 3.3), (3.7, -.22, 11.2, 3.8)):
        orb(hill, x, y, z, radius, 2.25, 2.1)


try:
    landscape()
    rounded_box(marble, 0, -.125, .12, 8.1, .24, 13.95, .12)
    for side in (-1, 1):
        for index in range(28):
            x = side * (1.32 + .04 * (index % 2))
            z = -6.42 + index * .476
            box(lilac if index%2 else linen, x, .003, z, .27, .012, .455)
            box(linen if index%2 else lilac, x + side*.32, .003, z, .27, .012, .455)

    for x in (-4.65, -1.52, 1.52, 4.65):
        box(gold, x, -.005, .1, .018, .014, 14)
    for z in (-7.5, -1.85, 6.6):
        box(gold, 0, -.005, z, 13, .014, .018)
    box(wine, 0, .008, 2.62, 2.12, .026, 8.04)
    for side in (-1, 1):
        box(red, side*.98, .024, 2.62, .12, .012, 8.04)
        box(gold, side*.89, .033, 2.62, .022, .01, 8.04)

    for tier in range(3):
        front = -1.40 - tier * .34
        height = (tier + 1) * .145
        back = -6.25
        box(lilac if tier % 2 else ivory, 0, height / 2, (front + back) / 2, 5.5 - tier*.28, height, front - back)
        box(gold, 0, height - .025, front + .008, 5.37 - tier*.28, .016, .025)
        box(wine, 0, height + .009, (front + back) / 2, 2.12, .024, front - back)
    box(ivory, 0, .92, -4.38, 1.52, .22, .64)
    box(linen, 0, .75, -4.40, 1.31, .66, .52)
    box(gold, 0, 1.045, -4.38, 1.55, .045, .67)
    orb(gold, -.13, 1.10, -4.20, .09, .055, .09)
    orb(gold, .13, 1.10, -4.20, .09, .055, .09)

    for x in (-3.7, 3.7):
        for z in (-5.45, -2.0, 2.60, 6.35):
            rounded_box(lilac, x, .12, z, .64, .24, .64, .085)
            pillar(marble, x, 1.98, z, .22, 3.55)
            pillar(gold, x, .38, z, .24, .055)
            pillar(gold, x, 3.56, z, .24, .055)
            rounded_box(lilac, x, 3.80, z, .63, .22, .63, .067)
            pillar(ribbon, x, 3.46, z, .238, .144)
        box(ivory, x, 4.02, .42, .40, .23, 13)
    box(ivory, 0, 4.02, -5.45, 7.8, .23, .42)
    box(ivory, 0, 4.02, 6.35, 7.8, .23, .42)
    arch(ribbon, 0, 2.06, -4.89, 1.68, .115)
    arch(linen, 0, 2.06, -4.83, 1.57, .040)
    arch(gold, 0, 2.06, -4.78, 1.69, .035)
    arch(gold, 0, 2.06, -4.93, 1.40, .016)
    for angle in (0.41, 0.62, 0.85, 1.10, 1.35, 1.56, 1.78, 2.04, 2.27, 2.48, 2.69, 2.9, 3.16, 5.81):
        bouquet(1.62*math.cos(angle), 2.06+1.62*math.sin(angle), -4.80, 8, .21)
    for side in (-1, 1):
        topiary(side * 2.40, -3.27, 1.29, flowers[1])
        topiary(side * 2.98, 6.18, 1.68, flowers[2 if side == 1 else 3])
        for row, z in enumerate((.88, 1.84, 2.80, 3.76, 4.72)):
            rounded_box(ivory, side*2.47, .343, z, 2.33, .19, .48, .075)
            rounded_box(seat, side*2.47, .46, z-.03, 2.23, .12, .43, .055)
            rounded_box(ivory, side*2.47, .683, z+.21, 2.33, .43, .105, .050)
            rounded_box(lilac, side*2.47, .724, z+.234, 2.13, .23, .092, .044)
            for x in (1.39, 3.55):
                rounded_box(ivory, side*x, .24, z, .134, .48, .42, .052)
                orb(gold, side*x, .59, z+.12, .077, .074, .079)
            for seat_index, x in enumerate((1.67, 2.19, 2.74, 3.23)):
                if (seat_index * 3 + row + side) % 11 == 0:
                    continue
                palette = (
                    guest_skins[(row + 2*seat_index + (side == 1)) % len(guest_skins)],
                    guest_coats[(row*2 + seat_index + (side == 1)) % len(guest_coats)],
                    guest_hair[(row + seat_index*3 + (side == 1)) % len(guest_hair)],
                    (row*3 + seat_index + (side == 1)) % 4,
                    1.14 + randomizer.uniform(-.055, .09)
                )
                guest(side*x, z-.043, palette, side * -.20)
            if row in (0, 2, 4):
                blossom(side*1.37, .69, z-.17, .145, flowers[(row + (side == 1)) % len(flowers)])

    for index, z in enumerate((-5.45, 2.60, 6.35)):
        for i in range(21):
            x = -3.7 + i * .37
            y = 3.87 - .41 * (1 - (x / 3.7) ** 2)
            orb(gold, x, y, z, .039, .036, .032)
            if i % 2:
                pennant = rounded_box(flowers[(i + index) % len(flowers)], x, y-.13, z, .17, .17, .039, .014)
                pennant.rotation_euler.y = math.pi / 4
    for mat, objects in batches.items():
        if not objects:
            continue
        bpy.ops.object.select_all(action='DESELECT')
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        bpy.ops.object.join()
        bpy.context.object.name = mat.name
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format='GLB', use_active_scene=True,
                              export_cameras=False, export_lights=False)
finally:
    window.scene = previous_scene
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.scenes.remove(scene)
