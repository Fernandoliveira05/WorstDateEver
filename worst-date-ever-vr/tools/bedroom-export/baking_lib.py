"""Procedural-material baking and UV helpers for the Pietra bedroom export.

The prepared blend keeps the user's procedural QT_* node networks (Noise /
Wave / Voronoi / Brick + Color Ramps) so Blender renders keep the authored
look.  glTF cannot carry those nodes, so export.py turns every procedural
material into a baked, tileable base-colour image texture:

  * every mesh gets a world-space box-projected UV layer; the UV scale is
    per face material so one material = one repeat size in world metres;
  * each procedural material is baked once on a flat plane covering exactly
    one texture tile (TILE_SPECS below), at the authored procedural scale
    (Texture Coordinate -> Object), with Cycles diffuse-colour / 1 sample;
  * smooth low-frequency swatches are made seamless by a 4-copy cosine wrap
    blend (periodic, no visible seam); structurally periodic patterns
    (Piso brick) or high-frequency speckle are left sharp;
  * the baked JPEGs are embedded in the GLB and the export-only material
    graphs are reduced to Principled BSDF + Image Texture -> Base Color.
    The blend file itself is never saved by export.py.

Flat (constant-colour) materials stay glTF factors.
"""
import bpy
import numpy as np
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ROOM_TEX_DIR = ROOT / 'assets/source/props/bedroom/textures/room'

# Fabric materials that receive real CC0 weave/normal/roughness maps in
# addition to their Cycles-baked base-colour swatch (added in upgrade.py /
# exported here without touching the blend's procedural base-colour look).
# material name -> (texture set, sheen weight)
FABRIC_PBR = {
    'QT_Edredom_Verde':      ('linen',   0.55),
    'QT_Cortina':            ('linen',   0.50),
    'QT_Travesseiro_Branco': ('linen',   0.55),
    'QT_Colchao':            ('linen',   0.50),
    'QT_Abajur_Cupula':      ('linen',   0.45),
    'QT_Travesseiro_Verde':  ('jersey',  0.50),
    'QT_Cadeira_Tecido':     ('jersey',  0.50),
    'QT_Manta_Rosa':         ('knit',    0.70),
    'QT_Tapete_Creme':       ('hessian', 0.45),
    'QT_Tapete_Verde':       ('hessian', 0.45),
    'QT_Capacho':            ('hessian', 0.40),
    'QT_Estofado_Creme':     ('velvet',  0.65),
}

# material name -> (tile size in metres, resolution px, seamless mode)
# tile size is the real-world repeat of the baked swatch; UVs use the same so
# the pattern repeats at the authored procedural scale.
TILE_SPECS = {
    # --- large tiling architectural surfaces ---
    'QT_Piso':          (1.60, 1024, 'none'),     # stylised oak planks: 8 boards x 2 per 1.6 m tile
    'QT_Parede_Lilas':  (1.60, 512, 'cosine'),    # Round-4 clean warm-ivory plaster (direct image)
    'QT_Parede_Acento': (1.60, 512, 'cosine'),    # Round-4 muted terracotta accent wall
    'QT_Teto':          (1.60, 512, 'cosine'),    # warm white ceiling plaster
    'QT_Rodape':        (0.50, 256, 'cosine'),    # satin painted trim / crown / baseboards
    'QT_Janela_Madeira':(0.50, 256, 'cosine'),    # warm walnut window sash
    # --- wood / painted furniture ---
    'QT_Madeira':       (0.50, 512, 'cosine'),
    'QT_Madeira_Clara': (0.50, 512, 'cosine'),
    'QT_Madeira_Escura':(0.50, 512, 'cosine'),
    'QT_Moldura_Clara': (0.50, 256, 'cosine'),
    'QT_Moldura_Escura':(0.50, 256, 'cosine'),
    'QT_Porta_Painel':  (0.50, 512, 'cosine'),
    'QT_Verde_Pintado': (0.50, 512, 'cosine'),
    'QT_Verde_Escuro':  (0.50, 256, 'cosine'),
    'QT_Creme':         (0.50, 256, 'cosine'),
    # direct-image Round-4 materials are intentionally absent from the bake loop
    # (is_procedural returns False) but keep entries for UV tiling:
    'QT_Caixa_Rosa':    (0.50, 256, 'cosine'),
    'QT_Caixa_Roxa':    (0.50, 256, 'cosine'),
    # --- paper / cork / ceramic speckle ---
    'QT_Papel':         (0.25, 256, 'cosine'),
    'QT_Cortica':       (0.25, 512, 'none'),
    'QT_Ceramica_Branca': (0.25, 256, 'none'),
    'QT_Terracota':     (0.25, 256, 'none'),
    # --- fabrics / bedding / rug / curtains (noise-driven colour) ---
    'QT_Cortina':            (0.50, 256, 'cosine'),
    'QT_Tapete_Creme':       (0.50, 256, 'cosine'),
    'QT_Tapete_Verde':       (0.50, 256, 'cosine'),
    'QT_Tela_Bege':          (0.50, 256, 'cosine'),
    'QT_Tela_Ceu':           (0.50, 256, 'cosine'),
    'QT_Tela_Rosada':        (0.50, 256, 'cosine'),
    'QT_Tela_VerdeMusgo':    (0.50, 256, 'cosine'),
    'QT_Cadeira_Tecido':     (0.50, 256, 'cosine'),
    'QT_Estofado_Creme':     (0.50, 256, 'cosine'),
    'QT_Colchao':            (0.50, 256, 'cosine'),
    'QT_Edredom_Verde':      (0.50, 256, 'cosine'),
    'QT_Manta_Rosa':         (0.50, 256, 'cosine'),
    'QT_Travesseiro_Branco': (0.50, 256, 'cosine'),
    'QT_Travesseiro_Verde':  (0.50, 256, 'cosine'),
    'QT_Capacho':            (0.50, 256, 'cosine'),
}

DEFAULT_TILE = 1.0


def is_procedural(material):
    """True when the QT_* material has any node besides Principled/Output."""
    if material.get('qt_direct_image'):
        return False
    nt = material.node_tree
    if not nt:
        return False
    return any(n.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL') for n in nt.nodes)


def ensure_material_specs(materials):
    """Resolver for any procedural material missing from TILE_SPECS."""
    specs = dict(TILE_SPECS)
    for m in materials:
        if m.name.startswith('QT_') and is_procedural(m) and m.name not in specs:
            print('WARNING: no bake spec for', m.name, '- using 0.5 m / 256 / cosine')
            specs[m.name] = (0.5, 256, 'cosine')
    return specs


def material_tile_map(materials, specs):
    """material name -> tile metres (procedural specs only)."""
    return {m.name: specs[m.name][0] for m in materials
            if m.name in specs}


def ensure_box_uvs(obj, tile_by_mat):
    """World-space box-projected UVs, scaled per face material tile size.

    Existing UV layers are absent in the source model (all meshes had 0 UV
    layers), so every mesh receives one 'UVMap' layer.  The projection is
    world-aligned (matches the Texture Coordinate -> Object axes of the
    procedural materials after prepare.py baked world transforms).
    """
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    uv_layer = me.uv_layers.active
    uv = uv_layer.data
    mw = obj.matrix_world
    rot = mw.to_3x3()
    mats = me.materials
    keep_cache = {}
    for poly in me.polygons:
        mat_name = None
        if poly.material_index < len(mats) and mats[poly.material_index]:
            mat_name = mats[poly.material_index].name
        if mat_name and mat_name not in keep_cache:
            mm = mats[poly.material_index]
            keep_cache[mat_name] = bool(mm.get('qt_keep_uv'))
        if mat_name and keep_cache[mat_name]:
            continue  # authored UVs (artwork planes)
        tile = tile_by_mat.get(mat_name, DEFAULT_TILE)
        n = (rot @ poly.normal).normalized()
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax and az >= ay:
            axis = 2
        elif ay >= ax and ay >= az:
            axis = 1
        else:
            axis = 0
        half = tile * 0.5
        for li in poly.loop_indices:
            w = mw @ me.vertices[me.loops[li].vertex_index].co
            if axis == 2:      # floor / ceiling / horizontal face: (x, y)
                u, v = w.x, w.y
            elif axis == 1:    # front / back face: (x, z)
                u, v = w.x, w.z
            else:              # side face: (y, z)
                u, v = w.y, w.z
            uv[li].uv = ((u + half) / tile, (v + half) / tile)
    me.update()


def make_seamless(rgba, mode):
    """Return a seamless copy of a pixel array (H, W, 4)."""
    if mode == 'none':
        return rgba
    if mode != 'cosine':
        raise ValueError('unknown seamless mode ' + mode)
    h, w = rgba.shape[:2]
    rgb = rgba[:, :, :3]
    x = np.arange(w) / w
    y = np.arange(h) / h
    wx0 = (np.sin(np.pi * x) ** 2)[None, :, None]
    wx1 = (np.cos(np.pi * x) ** 2)[None, :, None]
    wy0 = (np.sin(np.pi * y) ** 2)[:, None, None]
    wy1 = (np.cos(np.pi * y) ** 2)[:, None, None]
    r_y = np.roll(rgb, h // 2, axis=0)
    r_x = np.roll(rgb, w // 2, axis=1)
    r_xy = np.roll(r_x, h // 2, axis=0)
    out = rgb * (wx0 * wy0) + r_x * (wx1 * wy0) + r_y * (wx0 * wy1) + r_xy * (wx1 * wy1)
    res = rgba.copy()
    res[:, :, :3] = out
    return res


def bake_swatch(material, tile, res, mode, out_dir, quality=90):
    """Bake one tileable base-colour swatch for a procedural material.

    Returns (jpeg_path, stats dict).
    """
    scene = bpy.context.scene
    view_layer = bpy.context.view_layer
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # save & temporarily hide scene objects so only the bake plane renders
    hidden = []
    for o in bpy.data.objects:
        if not o.hide_render:
            o.hide_render = True
            hidden.append(o)

    bpy.ops.mesh.primitive_plane_add(size=tile, location=(0, 0, 0))
    plane = bpy.context.active_object
    plane.name = '_BakePlane_' + material.name
    plane.data.materials.clear()
    plane.data.materials.append(material)

    img = bpy.data.images.new('_bake_' + material.name, res, res, alpha=False)
    img.colorspace_settings.name = 'sRGB'
    nt = material.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    for n in nt.nodes:
        n.select = False
    tex.select = True
    nt.nodes.active = tex

    bpy.ops.object.select_all(action='DESELECT')
    plane.select_set(True)
    view_layer.objects.active = plane
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 1
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 0
    scene.render.bake.use_clear = True
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, margin=0, use_clear=True)

    px = np.empty(res * res * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    rgba = px.reshape(res, res, 4)
    mean_raw = rgba[:, :, :3].mean(axis=(0, 1)).tolist()
    rgba_seam = make_seamless(rgba, mode)
    img.pixels.foreach_set(np.ascontiguousarray(rgba_seam, dtype=np.float32).ravel())
    img.update()

    jpg = out_dir / (material.name + '.jpg')
    img.save(filepath=str(jpg), quality=quality)
    print('BAKED', material.name, res, 'tile', tile, 'mode', mode, '->', jpg.name,
          jpg.stat().st_size, 'bytes')

    # cleanup temp bake objects / nodes
    nt.nodes.remove(tex)
    bpy.data.objects.remove(plane, do_unlink=True)
    bpy.data.images.remove(img)
    for o in hidden:
        o.hide_render = False
    return jpg, dict(res=res, tile=tile, mode=mode, jpeg_bytes=jpg.stat().st_size,
                     mean_srgb=[round(v, 4) for v in mean_raw])


def _cached_image(path, non_color=False):
    path = Path(path)
    if not path.exists():
        raise FileNotFoundError(path)
    key = path.name
    img = bpy.data.images.get(key)
    if img is None:
        img = bpy.data.images.load(str(path), check_existing=True)
        img.name = key
    img.colorspace_settings.name = 'Non-Color' if non_color else 'sRGB'
    return img


def attach_fabric_pbr(m, bsdf, nt):
    """Add the CC0 weave normal + roughness maps and sheen to a fabric BSDF."""
    if __import__('os').environ.get('BEDROOM_NO_FABRIC_PBR'):
        return False
    info = FABRIC_PBR.get(m.name)
    if not info:
        return False
    texset, sheen = info
    npath = ROOM_TEX_DIR / f'{texset}_normal.png'
    rpath = ROOM_TEX_DIR / f'{texset}_rough.png'
    if not npath.exists() or not rpath.exists():
        print('WARNING: missing fabric PBR set', texset, 'for', m.name)
        return False
    # normal map
    nimg = _cached_image(npath, non_color=True)
    ntex = nt.nodes.new('ShaderNodeTexImage')
    ntex.image = nimg
    ntex.interpolation = 'Linear'
    ntex.extension = 'REPEAT'
    nmap = nt.nodes.new('ShaderNodeNormalMap')
    _nstrength = {'QT_Cortina': 0.5}.get(m.name, 1.0)
    nmap.inputs['Strength'].default_value = _nstrength
    nmap.uv_map = 'UVMap'
    nt.links.new(ntex.outputs['Color'], nmap.inputs['Color'])
    nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    # roughness map
    rimg = _cached_image(rpath, non_color=True)
    rtex = nt.nodes.new('ShaderNodeTexImage')
    rtex.image = rimg
    rtex.interpolation = 'Linear'
    rtex.extension = 'REPEAT'
    nt.links.new(rtex.outputs['Color'], bsdf.inputs['Roughness'])
    # sheen (KHR_materials_sheen)
    if 'Sheen Weight' in bsdf.inputs:
        bsdf.inputs['Sheen Weight'].default_value = sheen
    if 'Sheen Roughness' in bsdf.inputs:
        bsdf.inputs['Sheen Roughness'].default_value = 0.5
    if 'Sheen Tint' in bsdf.inputs:
        # Blender 5.3 glTF exporter writes KHR_materials_sheen.sheenColorFactor
        # from Sheen Tint; fold the weight into the tint so sheen stays subtle.
        bsdf.inputs['Sheen Tint'].default_value = (sheen, sheen, sheen, 1.0)
    return True


def convert_materials_for_export(materials, baked):
    """Reduce every QT_* material to a glTF-safe Principled graph.

    Procedural materials get Image Texture -> Base Color from the baked JPEG;
    flat materials keep their recorded mean factors; direct-image artwork
    materials keep their authored image graph; fabric materials additionally
    receive CC0 normal/roughness maps + sheen.  The blend is not saved.
    """
    for m in materials:
        if not m.name.startswith('QT_'):
            continue
        info = {
            'linear': list(m.get('qt_linear', [0.8, 0.8, 0.8])),
            'roughness': float(m.get('qt_roughness', 0.5)),
            'metallic': float(m.get('qt_metallic', 0.0)),
            'alpha': float(m.get('qt_alpha', 1.0)),
            'emission': list(m.get('qt_emission', [0.0, 0.0, 0.0])),
            'em_strength': float(m.get('qt_em_strength', 0.0)),
        }
        nt = m.node_tree
        if not nt:
            continue
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
        if not bsdf:
            continue
        if m.get('qt_direct_image'):
            # authored image -> Base Color graph (wall-art planes); keep as is
            bsdf.inputs['Roughness'].default_value = info['roughness']
            bsdf.inputs['Metallic'].default_value = info['metallic']
            bsdf.inputs['Alpha'].default_value = info['alpha']
            m.use_backface_culling = bool(m.use_backface_culling)
            continue
        # drop every link into the BSDF (procedural bump/roughness/colour)
        for inp in bsdf.inputs:
            for link in list(inp.links):
                nt.links.remove(link)
        for n in list(nt.nodes):
            if n not in (bsdf, out):
                nt.nodes.remove(n)
        bsdf.inputs['Base Color'].default_value = info['linear'] + [1.0]
        bsdf.inputs['Roughness'].default_value = info['roughness']
        bsdf.inputs['Metallic'].default_value = info['metallic']
        bsdf.inputs['Alpha'].default_value = info['alpha']
        if 'Emission Color' in bsdf.inputs:
            bsdf.inputs['Emission Color'].default_value = info['emission'] + [1.0]
        if 'Emission Strength' in bsdf.inputs:
            bsdf.inputs['Emission Strength'].default_value = info['em_strength']
        if m.name in baked:
            img = bpy.data.images.load(str(baked[m.name]), check_existing=False)
            img.colorspace_settings.name = 'sRGB'
            tex = nt.nodes.new('ShaderNodeTexImage')
            tex.image = img
            tex.interpolation = 'Linear'
            tex.extension = 'REPEAT'
            nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        attach_fabric_pbr(m, bsdf, nt)
        if info['alpha'] < 1.0:
            for attr, val in (('surface_render_method', 'BLENDED'), ('blend_method', 'BLEND')):
                if hasattr(m, attr):
                    try:
                        setattr(m, attr, val)
                    except Exception:
                        pass
        m.use_backface_culling = bool(m.use_backface_culling)
