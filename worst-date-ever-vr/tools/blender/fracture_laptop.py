"""Build the laptop's reusable thin glass and chunky plastic debris."""
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector


def clip(poly, seed, other):
    normal = other - seed
    middle = (seed + other) / 2
    points = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        da, db = (a - middle).dot(normal), (b - middle).dot(normal)
        if da <= 0:
            points.append(a)
        if (da < 0 < db) or (db < 0 < da):
            points.append(a.lerp(b, da / (da - db)))
    return points


def fracture(name, size, count, thickness, color, center):
    width, depth = size
    rng = Random(count)
    seeds = [Vector((rng.uniform(-width / 2, width / 2), rng.uniform(-depth / 2, depth / 2)))
             for _ in range(count)]
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*color, 1)
    material.roughness = .2 if name == "screen" else .64
    for i, seed in enumerate(seeds):
        corners = [Vector((x * width / 2, z * depth / 2)) for x, z in
                   [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
        for j, other in enumerate(seeds):
            if i != j:
                corners = clip(corners, seed, other)
        centroid = sum(corners, Vector((0, 0))) / len(corners)
        corners = [p.lerp(centroid, .009) for p in corners]
        vertices = [(p.x - centroid.x, -(p.y - centroid.y), y * thickness / 2)
                    for y in [-1, 1] for p in corners]
        n = len(corners)
        faces = [tuple(range(n)), tuple(reversed(range(n, n * 2)))]
        faces += [(j, n + j, n + (j + 1) % n, (j + 1) % n) for j in range(n)]
        label = f"{name}_{i:02d}"
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(label, mesh)
        obj.location = (center[0] + centroid.x, -(center[2] + centroid.y), center[1])
        mesh.materials.append(material)
        bpy.context.collection.objects.link(obj)


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
fracture("screen", (.262, .155), 12, .0026, (.24, .40, .53), (0, -.010, 0))
fracture("casing", (.032, .052), 5, .009, (.20, .044, .099), (0, 0, 0))
default = Path(__file__).resolve().parents[2] / "public/assets/bedroom/laptop-fracture.glb"
import sys
output = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else default
bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB")
