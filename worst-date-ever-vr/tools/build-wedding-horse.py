"""Model Jorge for Luiza's wedding. Run in Blender or via the Blender MCP."""
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector

OUTPUT = Path(__file__).resolve().parents[1] / "public/assets/date/wedding/jorge.glb"
window = bpy.context.window
previous = window.scene
scene = bpy.data.scenes.new("Jorge")
window.scene = scene


def point(x, y, z):
    return Vector((x, -z, y))


def material(name, color, roughness=.34, coat=.55):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    bsdf = result.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Coat Roughness"].default_value = .20
    return result


chestnut = material("Warm chestnut", (.66, .257, .093))
muzzle = material("Peach muzzle", (.84, .51, .32))
mane = material("Cocoa mane", (.188, .059, .056))
fetlock = material("Cream stockings", (.96, .85, .69))
hooves = material("Chocolate hooves", (.13, .069, .077))
ink = material("Expressive glossy eyes", (.045, .019, .026), .25)
cream = material("Pearl blaze", (.99, .91, .77))
rose = material("Warm pink cheeks", (.89, .39, .255))
ribbon = material("Marigold harness", (.94, .46, .083))
green = material("Sage ribbon", (.18, .48, .30))
flower = material("Golden petals", (.99, .65, .13))


def joint(name, parent, x, y, z):
    obj = bpy.data.objects.new(name, None)
    scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = point(x, y, z)
    return obj


def rounded(name, parent, mat, x, y, z, w, h, d):
    model = bmesh.new()
    bmesh.ops.create_uvsphere(model, u_segments=24, v_segments=16, radius=1)
    mesh = bpy.data.meshes.new(name)
    model.to_mesh(mesh)
    model.free()
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = point(x, y, z)
    obj.scale = (w, d, h)
    return obj


def link(name, parent, mat, start, end, width, depth=None):
    a, b = point(*start), point(*end)
    middle = (a + b) * .5
    obj = rounded(name, parent, mat, middle.x, middle.z, -middle.y,
                  width, (b-a).length * .5 + width * .44, depth or width)
    obj.rotation_euler = (b-a).to_track_quat('Z', 'Y').to_euler()
    return obj


try:
    root = joint("Jorge", None, 0, 0, 0)
    body = joint("Jorge body", root, 0, .84, 0)
    rounded("Balloon body", body, chestnut, 0, 0, .04, .343, .299, .62)
    rounded("Rounded chest", body, chestnut, 0, .041, -.386, .286, .310, .314)
    rounded("Shoulder marking", body, muzzle, 0, -.067, -.529, .202, .185, .121)

    neck = joint("Jorge head", body, 0, .214, -.415)
    link("Arched neck", neck, chestnut, (0, -.067, .015), (0, .359, -.221), .218, .243)
    rounded("Forehead", neck, chestnut, 0, .404, -.255, .213, .234, .284)
    rounded("Puffy muzzle", neck, muzzle, 0, .272, -.457, .190, .142, .199)
    rounded("White blaze", neck, cream, -.018, .448, -.469, .071, .149, .054)
    rounded("Blaze tip", neck, cream, .011, .346, -.514, .050, .098, .029)
    for side in (-1, 1):
        link("Pointed ear", neck, chestnut, (side*.123, .556, -.191), (side*.168, .752, -.174), .069)
        link("Soft inner ear", neck, rose, (side*.127, .582, -.228), (side*.162, .729, -.213), .033)
        rounded("Eye", neck, ink, side*.160, .433, -.414, .052, .067, .038)
        rounded("Eye glint", neck, cream, side*.189, .458, -.439, .015, .019, .012)
        rounded("Blushing cheek", neck, rose, side*.174, .313, -.452, .029, .038, .049)
        rounded("Nostril", neck, mane, side*.085, .312, -.608, .030, .020, .016)

    for index, (y, z, width) in enumerate((
            (.552, -.227, .101), (.560, -.114, .132), (.483, -.008, .151), (.353, .081, .145),
            (.227, .133, .131), (.136, .172, .126))):
        rounded("Mane " + str(index), neck, mane, -.031, y, z, width, width*.85, width*.97)
    lock = rounded("Forelock", neck, mane, -.059, .554, -.438, .101, .094, .105)
    lock.rotation_euler.y = -.49

    for side in (-1, 1):
        link("Halter side", neck, ribbon, (side*.175, .329, -.391), (side*.135, .296, -.563), .019)
        link("Halter back", neck, ribbon, (side*.176, .326, -.387), (side*.147, .504, -.221), .018)
    link("Halter across muzzle", neck, ribbon, (-.138, .319, -.542), (.135, .319, -.542), .018)
    for index, (y, z) in enumerate(((.374, -.275), (.351, -.231), (.302, -.252), (.323, -.307))):
        rounded("Sunflower petal " + str(index), neck, flower, .190, y, z, .023, .042, .037)
    rounded("Sunflower centre", neck, mane, .211, .337, -.274, .016, .030, .030)
    link("Trailing ribbon", neck, green, (.185, .316, -.258), (.202, .208, -.183), .037)

    tail = joint("Jorge tail", body, 0, .114, .538)
    link("Tail base", tail, mane, (0, 0, 0), (0, .102, .196), .099)
    link("Fluffy tail", tail, mane, (0, .096, .17), (.084, -.135, .371), .125)
    rounded("Tail end", tail, mane, .092, -.134, .342, .094, .184, .122)

    for side, x in (("left", -.203), ("right", .203)):
        for row, z in (("front", -.383), ("back", .411)):
            leg = joint(f"Jorge leg {row} {side}", root, x, .712, z)
            rounded("Rounded thigh", leg, chestnut, 0, -.106, 0, .136, .244, .143)
            rounded("Soft shin", leg, chestnut, 0, -.262, -.011, .095, .248, .091)
            rounded("Stocking", leg, fetlock, 0, -.482, -.018, .093, .172, .090)
            rounded("Round hoof", leg, hooves, 0, -.620, -.036, .102, .095, .132)

    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format='GLB', use_active_scene=True,
                              export_cameras=False, export_lights=False)
finally:
    window.scene = previous
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.scenes.remove(scene)
