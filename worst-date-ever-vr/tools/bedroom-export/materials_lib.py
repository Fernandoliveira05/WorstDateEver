"""Shared helpers for the Pietra bedroom Blender pipeline.

Used by prepare.py (working-copy clean-up), export.py (glTF export) and
verify_geometry.py (measurements). Runs inside Blender's Python.
"""
import bpy
import math


def srgb(c):
    def f(x):
        x = max(0.0, min(1.0, x))
        return 12.92 * x if x <= 0.0031308 else 1.055 * (x ** (1 / 2.4)) - 0.055
    return [round(f(v), 4) for v in c[:3]]


def _eval_ramp(ramp, pos=0.5):
    els = sorted(ramp.elements, key=lambda e: e.position)
    if pos <= els[0].position:
        return list(els[0].color[:3])
    if pos >= els[-1].position:
        return list(els[-1].color[:3])
    for a, b in zip(els, els[1:]):
        if a.position <= pos <= b.position:
            t = (pos - a.position) / (b.position - a.position)
            return [a.color[i] * (1 - t) + b.color[i] * t for i in range(3)]
    return list(els[-1].color[:3])


def _eval_socket(sock):
    """Approximate the mean linear RGB reaching a colour socket."""
    if not sock.is_linked:
        return list(sock.default_value[:3])
    n = sock.links[0].from_node
    if n.type == 'RGB':
        return list(n.outputs[0].default_value[:3])
    if n.type == 'VALTORGB':
        return _eval_ramp(n.color_ramp, 0.5)
    if n.type in ('MIX', 'MIX_RGB'):
        # Find RGBA inputs A and B and the factor.
        a = b = None
        fac = 0.5
        for i in n.inputs:
            if i.type == 'RGBA':
                if i.name == 'A' and a is None:
                    a = i
                elif i.name == 'B' and b is None:
                    b = i
        for i in n.inputs:
            if i.name == 'Factor' and i.type == 'VALUE':
                if i.is_linked:
                    src = i.links[0].from_node
                    if src.type == 'VALTORGB':
                        col = _eval_ramp(src.color_ramp, 0.5)
                        fac = sum(col) / 3.0
                    elif src.type == 'INVERT':
                        fac = 1.0 - sum(_eval_socket(src.inputs['Color'])) / 3.0
                    else:
                        fac = 0.5
                else:
                    fac = float(i.default_value)
                break
        ca = _eval_socket(a) if a is not None else [0, 0, 0]
        cb = _eval_socket(b) if b is not None else [0, 0, 0]
        blend = getattr(n, 'blend_type', 'MIX')
        if blend == 'MULTIPLY':
            mixed = [ca[i] * cb[i] for i in range(3)]
        elif blend == 'ADD':
            mixed = [ca[i] + cb[i] for i in range(3)]
        elif blend == 'SUBTRACT':
            mixed = [ca[i] - cb[i] for i in range(3)]
        else:
            mixed = cb
        return [ca[i] * (1 - fac) + mixed[i] * fac for i in range(3)]
    if n.type == 'TEX_BRICK':
        c1 = list(n.inputs['Color1'].default_value[:3])
        c2 = list(n.inputs['Color2'].default_value[:3])
        cm = list(n.inputs['Mortar'].default_value[:3])
        # bricks dominate, thin mortar lines
        return [0.45 * c1[i] + 0.45 * c2[i] + 0.10 * cm[i] for i in range(3)]
    if n.type == 'INVERT':
        c = _eval_socket(n.inputs['Color'])
        return [1 - v for v in c]
    # Noise / wave / voronoi / math / anything procedural: mid value.
    if n.type in ('TEX_NOISE', 'TEX_WAVE', 'TEX_VORONOI'):
        return [0.5, 0.5, 0.5]
    return [0.5, 0.5, 0.5]


def material_mean(m):
    """Return dict(linear, srgb, roughness, metallic, alpha, emission, em_strength)."""
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    base = _eval_socket(bsdf.inputs['Base Color'])
    rough = bsdf.inputs['Roughness']
    rough_v = (0.5 if rough.is_linked else float(rough.default_value))
    metal = bsdf.inputs['Metallic']
    metal_v = (0.0 if metal.is_linked else float(metal.default_value))
    alpha = bsdf.inputs['Alpha']
    alpha_v = (1.0 if alpha.is_linked else float(alpha.default_value))
    em = bsdf.inputs['Emission Color']
    em_s = bsdf.inputs['Emission Strength']
    return {
        'linear': [max(0.0, min(1.0, v)) for v in base],
        'srgb': srgb(base),
        'roughness': rough_v,
        'metallic': metal_v,
        'alpha': alpha_v,
        'emission': list(em.default_value[:3]) if not em.is_linked else [0, 0, 0],
        'em_strength': float(em_s.default_value) if not em_s.is_linked else 0.0,
    }


# Sound class per render material (AUDIT-MATERIAL-SOUND.md taxonomy).
MATERIAL_SOUND = {
    'QT_Abajur_Cupula': 'fabric',
    'QT_Biscoito': 'ceramic',
    'QT_Cadeira_Tecido': 'fabric',
    'QT_Caixa_Rosa': 'wood',   # matches old wardrobe-box-* profile material
    'QT_Caixa_Roxa': 'wood',
    'QT_Capa_Livro_1': 'paper',
    'QT_Capa_Livro_2': 'paper',
    'QT_Capa_Livro_3': 'paper',
    'QT_Capa_Livro_4': 'paper',
    'QT_Capacho': 'fabric',
    'QT_Ceramica_Branca': 'ceramic',
    'QT_Cesto_Rosa': 'wood',   # matches old laundry-basket profile material
    'QT_Ratan': 'wood',
    'QT_Ratan_Escuro': 'wood',
    'QT_Fio_Escuro': 'wood',
    'QT_Luzinhas_Bulbo': 'glass',
    'QT_Tecido_Argila': 'cloth',
    'QT_Tecido_Creme': 'cloth',
    'QT_Folha_Fresca': 'cloth',
    'QT_Folha_Escura': 'cloth',
    'QT_Ceu': 'tile',
    'QT_Colchao': 'fabric',
    'QT_Cortica': 'wood',
    'QT_Cortina': 'fabric',
    'QT_Creme': 'wood',
    'QT_Edredom_Verde': 'fabric',
    'QT_Espelho': 'glass',
    'QT_Estofado_Creme': 'fabric',
    'QT_Gato': 'paper',
    'QT_Lampada': 'glass',
    'QT_Latao': 'metal',
    'QT_Lava_Base': 'glass',
    'QT_Lava_Liquido': 'glass',
    'QT_Madeira': 'wood',
    'QT_Madeira_Clara': 'wood',
    'QT_Madeira_Escura': 'wood',
    'QT_Manta_Rosa': 'fabric',
    'QT_Mar': 'paper',
    'QT_Metal_Lilas': 'metal',
    'QT_Moldura_Clara': 'wood',
    'QT_Moldura_Escura': 'wood',
    'QT_Montanha': 'paper',
    'QT_Mostrador': 'glass',
    'QT_Nota_Verde': 'paper',
    'QT_Papel': 'paper',
    'QT_Parede_Lilas': 'tile',
    'QT_Pino_Vermelho': 'plastic',
    'QT_Piso': 'wood',
    'QT_Plastico_Claro': 'plastic',
    'QT_Plastico_Escuro': 'plastic',
    'QT_Porta_Painel': 'wood',
    'QT_Preto': 'metal',
    'QT_Rodape': 'wood',
    'QT_Rosa_Plastico': 'plastic',
    'QT_Sol': 'paper',
    'QT_Tapete_Creme': 'fabric',
    'QT_Tapete_Verde': 'fabric',
    'QT_Tela_Bege': 'paper',
    'QT_Tela_Celular': 'glass',
    'QT_Tela_Ceu': 'paper',
    'QT_Tela_Monitor': 'glass',
    'QT_Tela_Rosada': 'paper',
    'QT_Tela_VerdeMusgo': 'paper',
    'QT_Terracota': 'ceramic',
    'QT_Teto': 'tile',
    'QT_Travesseiro_Branco': 'fabric',
    'QT_Travesseiro_Verde': 'fabric',
    'QT_Ventilador_Corpo': 'metal',
    'QT_Ventilador_Pa': 'wood',
    'QT_Verde_Agua': 'ceramic',
    'QT_Verde_Escuro': 'wood',
    'QT_Verde_Folha': 'fabric',
    'QT_Verde_Pintado': 'wood',
    'QT_Vidro': 'glass',
}
