"""Cycles illumination bakes shared by the Japanese restaurant and the boteco.

Two flavours:

- ``bake_vertices``: diffuse irradiance per vertex multiplied by a flat palette
  (cheap, good for small dense props).
- ``bake_lightmap``: one texture atlas per room. Albedo (with every procedural
  detail), denoised diffuse irradiance and emission are baked separately,
  combined in linear light, then written through the scene's own colour
  management (the AgX view and look the artist rendered the target with). The
  runtime draws the room unlit with that texture, so the Quest pays one
  texture fetch per pixel for the whole authored lighting.
"""

import bpy


def select(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def setup_bake(samples=8):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    bake = scene.render.bake
    bake.use_clear = True
    bake.use_pass_direct = True
    bake.use_pass_indirect = True
    return bake


def bake_vertices(objects, emissive_colors, strength=1, samples=8):
    """Multiply the original palette by the diffuse irradiance in linear space."""
    bake = setup_bake(samples)
    bake.target = 'VERTEX_COLORS'
    bake.use_pass_color = False
    for obj in objects:
        attrs = obj.data.color_attributes
        attrs.active_color = attrs.new(name='Lighting', type='FLOAT_COLOR', domain='CORNER')
    select(objects)
    bpy.ops.object.bake(type='DIFFUSE')
    for obj in objects:
        mesh = obj.data
        palette = mesh.color_attributes['Col']
        lighting = mesh.color_attributes['Lighting']
        for face in mesh.polygons:
            material = mesh.materials[face.material_index]
            direct = emissive_colors.get(material.name)
            for index in face.loop_indices:
                color = palette.data[index].color
                irradiance = lighting.data[index].color
                rgb = direct if direct else [min(1, color[i] * (.025 + strength * irradiance[i]))
                                             for i in range(3)]
                palette.data[index].color = (*rgb, color[3])
        mesh.color_attributes.remove(lighting)
        mesh.color_attributes.active_color = palette
        mesh.color_attributes.render_color_index = list(mesh.color_attributes).index(palette)


def unwrap_lightmap(obj, margin=.004, weights=None):
    """Add a 'Lightmap' UV layer packed for the whole object.

    ``weights`` maps a material name to a texel-density multiplier so the
    surfaces the player stares at (floor, table tops) get more resolution.
    """
    mesh = obj.data
    layer = mesh.uv_layers.new(name='Lightmap')
    mesh.uv_layers.active = layer
    select([obj])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=margin, area_weight=0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    if weights:
        import numpy as np
        uv = np.empty(len(mesh.loops) * 2, dtype=np.float32)
        layer.data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 2)
        for face in mesh.polygons:
            scale = weights.get(mesh.materials[face.material_index].name)
            if not scale:
                continue
            loops = list(face.loop_indices)
            centre = uv[loops].mean(axis=0)
            uv[loops] = centre + (uv[loops] - centre) * scale
        layer.data.foreach_set('uv', uv.ravel())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, margin=margin, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    return layer


def _blur(image, sigma):
    import numpy as np
    radius = max(1, int(sigma * 3))
    x = np.arange(-radius, radius + 1)
    kernel = np.exp(-x * x / (2 * sigma * sigma))
    kernel /= kernel.sum()
    out = image
    for axis in (0, 1):
        padded = np.pad(out, [(radius, radius) if a == axis else (0, 0) for a in range(3)], mode='edge')
        acc = np.zeros_like(out)
        for offset, weight in enumerate(kernel):
            index = [slice(None)] * 3
            index[axis] = slice(offset, offset + out.shape[axis])
            acc += weight * padded[tuple(index)]
        out = acc
    return out


def bake_lightmap(obj, path, size=2048, samples=64, blur=1.1, exposure=0.0, ambient=0.0,
                  emission_gain=1.0, indirect_gain=1.0, margin=8):
    """Bake albedo x irradiance + emission into an AgX-graded PNG at ``path``.

    ``indirect_gain`` scales the bounced light against the direct light: the
    artists' targets are Eevee renders, whose bounce is weaker than Cycles',
    so a gain below 1 restores their dark corners and ceiling.

    The object must use its authored materials and have an active 'Lightmap'
    UV layer. Returns the loaded sRGB image for the export material.
    """
    import numpy as np
    scene = bpy.context.scene
    bake = setup_bake(samples)
    bake.target = 'IMAGE_TEXTURES'
    bake.margin = margin
    bake.margin_type = 'EXTEND'
    mesh = obj.data
    images = {}

    def target(name):
        image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
        image.colorspace_settings.name = 'Linear Rec.709'
        for material in mesh.materials:
            if not material or not material.use_nodes:
                continue
            nodes = material.node_tree.nodes
            node = nodes.get('LightmapTarget') or nodes.new('ShaderNodeTexImage')
            node.name = 'LightmapTarget'
            node.image = image
            uv = nodes.get('LightmapUV') or nodes.new('ShaderNodeUVMap')
            uv.name = 'LightmapUV'
            uv.uv_map = 'Lightmap'
            material.node_tree.links.new(uv.outputs['UV'], node.inputs['Vector'])
            for other in nodes:
                other.select = False
            node.select = True
            nodes.active = node
        images[name] = image
        return image

    def pixels(image):
        data = np.empty(size * size * 4, dtype=np.float32)
        image.pixels.foreach_get(data)
        return data.reshape(size, size, 4)[..., :3]

    select([obj])
    albedo = target('LightmapAlbedo')
    bake.use_pass_direct = bake.use_pass_indirect = False
    bake.use_pass_color = True
    scene.cycles.samples = 1
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, margin=margin)
    albedo_px = pixels(albedo)

    scene.cycles.samples = samples
    if indirect_gain == 1:
        light = target('LightmapIrradiance')
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=margin)
        light_px = pixels(light)
    else:
        direct = target('LightmapDirect')
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT'}, margin=margin)
        direct_px = pixels(direct)
        indirect = target('LightmapIndirect')
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'INDIRECT'}, margin=margin)
        light_px = direct_px + indirect_gain * pixels(indirect)
    light_px = _blur(light_px, blur) if blur else light_px

    emit = target('LightmapEmission')
    scene.cycles.samples = 1
    bpy.ops.object.bake(type='EMIT', margin=margin)
    emit_px = pixels(emit)

    radiance = albedo_px * (light_px + ambient) + emit_px * emission_gain
    final = bpy.data.images.new('LightmapGraded', size, size, alpha=False, float_buffer=True)
    final.colorspace_settings.name = 'Linear Rec.709'
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[..., :3] = radiance
    final.pixels.foreach_set(rgba.ravel())
    settings = scene.render.image_settings
    settings.file_format = 'PNG'
    settings.color_mode = 'RGB'
    settings.color_depth = '8'
    previous = scene.view_settings.exposure
    scene.view_settings.exposure = exposure
    final.save_render(filepath=str(path), scene=scene)
    scene.view_settings.exposure = previous
    for image in images.values():
        bpy.data.images.remove(image)
    bpy.data.images.remove(final)
    graded = bpy.data.images.load(str(path))
    graded.colorspace_settings.name = 'sRGB'
    return graded


def lightmapped_material(name, image):
    """Material sampling the graded lightmap through the 'Lightmap' UV.

    It is exported as a plain base-colour texture; the runtime draws it with
    an unlit MeshBasicMaterial (src/date/authored-venue.js).
    """
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    nodes.clear()
    output = nodes.new('ShaderNodeOutputMaterial')
    texture = nodes.new('ShaderNodeTexImage')
    texture.image = image
    texture.interpolation = 'Linear'
    uv = nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'Lightmap'
    shader = nodes.new('ShaderNodeBsdfPrincipled')
    shader.inputs['Roughness'].default_value = 1
    material.node_tree.links.new(uv.outputs['UV'], texture.inputs['Vector'])
    material.node_tree.links.new(texture.outputs['Color'], shader.inputs['Base Color'])
    material.node_tree.links.new(shader.outputs['BSDF'], output.inputs['Surface'])
    return material


def finish_lightmapped(obj, image, name):
    """Swap every authored material for the single unlit lightmap material."""
    mesh = obj.data
    for layer in [layer for layer in mesh.uv_layers if layer.name != 'Lightmap']:
        mesh.uv_layers.remove(layer)
    for attribute in list(mesh.color_attributes):
        mesh.color_attributes.remove(attribute)
    mesh.materials.clear()
    mesh.materials.append(lightmapped_material(name, image))
    for face in mesh.polygons:
        face.material_index = 0
