"""
SevField Desktop — Módulo de Gerenciamento de Parâmetros e Índices do pliman
=============================================================================
Catálogo completo de índices espectrais (RGB, CIELab, HSB) e parâmetros de
segmentação morfológica do motor R pliman.
"""

import json
from pathlib import Path
import subprocess

CONFIG_DIR = Path(__file__).resolve().parent.parent / "config"
SETTINGS_FILE = CONFIG_DIR / "pliman_settings.json"
INDICES_FILE = CONFIG_DIR / "pliman_indices.json"

DEFAULT_SETTINGS = {
    "index_lb": "B",
    "index_dh": "GR",
    "threshold_lb_type": "Otsu",
    "threshold_lb_val": 0.0,
    "threshold_dh_type": "Manual",
    "threshold_dh_val": 1.13,
    "invert_lb": False,
    "invert_dh": False,
    "has_white_bg": True,
    "fill_hull": True,
    "opening_lb": 10,
    "opening_dh": 0,
    "closing_lb": 0,
    "closing_dh": 0,
    "filter_lb": 0,
    "filter_dh": 0,
    "lower_noise": 0.1,
    "watershed": False,
    "lesion_size": "medium",
    "show_contour": True,
    "contour_col": "red",
    "contour_size": 1,
    "col_background": "white"
}

# Metadados enriquecidos para os principais índices usados em fitopatologia
INDEX_METADATA = {
    # Recomendados para Fundo/Folha
    "B": {
        "label": "B — Canal Azul Puro",
        "category": "Recomendado Fundo",
        "description": "Padrão SevField. Máximo contraste em pranchetas claras/brancas, pois a clorofila absorve intensamente a luz azul.",
        "equation": "B",
        "band": "RGB"
    },
    "GRAY": {
        "label": "GRAY — Luminância em Tons de Cinza",
        "category": "Recomendado Fundo",
        "description": "Excelente para separar a folha pelo contraste geral de luminância ponderada do olho humano.",
        "equation": "0.299*R + 0.587*G + 0.114*B",
        "band": "RGB"
    },
    "NB": {
        "label": "NB — Azul Normalizado",
        "category": "Recomendado Fundo",
        "description": "Razão B / (R + G + B). Isola a prancheta branca reduzindo o impacto de sombras e iluminação irregular.",
        "equation": "B / (R + G + B)",
        "band": "RGB"
    },
    "G": {
        "label": "G — Canal Verde Puro",
        "category": "RGB",
        "description": "Canal verde direto da imagem. Útil quando o fundo tem tonalidades avermelhadas ou azuladas.",
        "equation": "G",
        "band": "RGB"
    },
    "R": {
        "label": "R — Canal Vermelho Puro",
        "category": "RGB",
        "description": "Canal vermelho. Bom para pranchetas escuras ou azuladas.",
        "equation": "R",
        "band": "RGB"
    },
    "L*": {
        "label": "L* — Luminosidade Perceptiva CIELab",
        "category": "CIELab",
        "description": "Representa a luminosidade perceptiva humana, desacoplada das componentes cromáticas a* e b*.",
        "equation": "0.2126*R + 0.7152*G + 0.0722*B",
        "band": "CIELab"
    },
    "HUE": {
        "label": "HUE — Matiz Angular HSB (Graus)",
        "category": "HSB",
        "description": "Ângulo de matiz cromático (0° a 360°). Separa a folha pela cor verde independente de brilho ou sombra.",
        "equation": "atan2(sqrt(3)*(G - B), 2*R - G - B)",
        "band": "HSB"
    },
    "S": {
        "label": "S — Saturação HSB",
        "category": "HSB",
        "description": "Mede a vivacidade da cor. Muito eficaz para separar folhas verdes vivas de pranchetas cinzas ou brancas desbotadas.",
        "equation": "1 - min(R, G, B) / max(R, G, B)",
        "band": "HSB"
    },
    "VARI": {
        "label": "VARI — Visible Atmospherically Resistant Index",
        "category": "Vegetação",
        "description": "Índice de vegetação visível com atenuação de variações atmosféricas e de iluminação externa.",
        "equation": "(G - R) / (G + R - B)",
        "band": "RGB"
    },
    "GLI": {
        "label": "GLI — Green Leaf Index",
        "category": "Recomendado Lesão",
        "description": "Padrão nativo do pliman. Compara o verde contra a soma ponderada de vermelho e azul. Excelente contraste de clorofila.",
        "equation": "(2*G - R - B) / (2*G + R + B)",
        "band": "RGB"
    },
    "GR": {
        "label": "GR — Razão Verde/Vermelho (Padrão SevField)",
        "category": "Recomendado Lesão",
        "description": "Padrão oficial SevField para ferrugem e manchas. As pústulas/lesões perdem o verde e ganham tom avermelhado/marrom, reduzindo drasticamente G/R.",
        "equation": "G / R",
        "band": "RGB"
    },
    "NGRDI": {
        "label": "NGRDI — Normalized Green-Red Difference Index",
        "category": "Recomendado Lesão",
        "description": "Diferença normalizada verde-vermelho. Altamente sensível a cloroses, necroses e pústulas fúngicas.",
        "equation": "(G - R) / (G + R)",
        "band": "RGB"
    },
    "TGI": {
        "label": "TGI — Triangular Greenness Index",
        "category": "Recomendado Lesão",
        "description": "Índice triangular de verdura. Estima a concentração foliar de clorofila com base em 670, 550 e 480 nm.",
        "equation": "G - 0.39*R - 0.61*B",
        "band": "RGB"
    },
    "RGBVI": {
        "label": "RGBVI — Red-Green-Blue Vegetation Index",
        "category": "Recomendado Lesão",
        "description": "Índice quadrático de vegetação RGB. Enfatiza lesões com alteração intensa de cor em relação à lâmina verde.",
        "equation": "(G^2 - B*R) / (G^2 + B*R)",
        "band": "RGB"
    },
    "BGI": {
        "label": "BGI — Blue-Green Index",
        "category": "Recomendado Lesão",
        "description": "Razão Azul/Verde. Muito sensível a pústulas alaranjadas, urédias e áreas necróticas escuras.",
        "equation": "B / G",
        "band": "RGB"
    },
    "a": {
        "label": "a* — Eixo Verde ↔ Vermelho CIELab",
        "category": "Recomendado Lesão",
        "description": "Componente a* do espaço CIELab. Tecido sadio é fortemente negativo (verde) e lesões/pústulas são positivas (vermelho/marrom).",
        "equation": "0.55 * ((R - L*) / (1.0 - 0.2126))",
        "band": "CIELab"
    },
    "b*": {
        "label": "b* — Eixo Azul ↔ Amarelo CIELab",
        "category": "Recomendado Lesão",
        "description": "Componente b* do CIELab. Ideal para detectar halos cloróticos e amarelamento em torno de manchas foliares.",
        "equation": "0.55 * ((B - L*) / (1.0 - 0.0722))",
        "band": "CIELab"
    },
    "b*-a": {
        "label": "b*-a — Diferença Amarelo - Vermelho CIELab",
        "category": "Recomendado Lesão",
        "description": "Subtrai o componente vermelho do amarelo, isolando sintomas complexos com halo clorótico e centro necrótico.",
        "equation": "b* - a*",
        "band": "CIELab"
    },
    "DGCI": {
        "label": "DGCI — Dark Green Color Index",
        "category": "HSB",
        "description": "Índice de cor verde escuro baseado no modelo HSB. Mede a intensidade do verde sadio vs. senescência/doença.",
        "equation": "((HUE - 60)/60 + (1 - S/100) + (1 - Brightness/100)) / 3",
        "band": "HSB"
    },
    "CIVE": {
        "label": "CIVE — Color Index of Vegetation Extraction",
        "category": "Vegetação",
        "description": "Classificador linear ótimo para segmentação e extração de biomassa verde em campo.",
        "equation": "0.441*R - 0.811*G + 0.385*B + 18.7874",
        "band": "RGB"
    },
    "VEG": {
        "label": "VEG — Vegetative Index",
        "category": "Vegetação",
        "description": "Combinação não-linear ponderada para contraste de folhas contra solo ou prancheta.",
        "equation": "G / (R^0.667 * B^0.334)",
        "band": "RGB"
    }
}

def load_pliman_indices():
    """Carrega o catálogo completo de índices do pliman."""
    indices = {}
    if INDICES_FILE.exists():
        try:
            with open(INDICES_FILE, "r", encoding="utf-8") as f:
                indices = json.load(f)
        except Exception:
            pass
    return indices

def load_pliman_settings():
    """Carrega as configurações do pliman salvas pelo usuário ou retorna o padrão."""
    settings = dict(DEFAULT_SETTINGS)
    if SETTINGS_FILE.exists():
        try:
            with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
                saved = json.load(f)
                settings.update(saved)
        except Exception:
            pass
    return settings

def save_pliman_settings(settings: dict):
    """Salva as configurações do pliman no arquivo JSON."""
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
        json.dump(settings, f, indent=2, ensure_ascii=False)

def get_all_index_options(filter_band: str = "ALL"):
    """
    Retorna lista estruturada de opções de índices para caixas de seleção,
    ordenadas com os índices recomendados no topo.
    """
    raw_indices = load_pliman_indices()
    
    # 1. Recomendados no topo
    rec_keys = [k for k in INDEX_METADATA.keys() if "Recomendado" in INDEX_METADATA[k]["category"]]
    other_keys = sorted([k for k in raw_indices.keys() if k not in rec_keys])
    
    options = []
    
    # Adiciona recomendados
    for k in rec_keys:
        meta = INDEX_METADATA.get(k, {})
        band = meta.get("band", raw_indices.get(k, {}).get("band", "RGB"))
        if filter_band != "ALL" and band != filter_band:
            continue
        label = f"⭐ {meta.get('label', k)}"
        options.append((k, label, meta.get("equation", ""), meta.get("description", "")))
        
    # Adiciona demais índices
    for k in other_keys:
        raw = raw_indices.get(k, {})
        band = raw.get("band", "RGB")
        if filter_band != "ALL" and band != filter_band:
            continue
        meta = INDEX_METADATA.get(k, {})
        label = meta.get("label", f"{k} ({band})")
        options.append((k, label, raw.get("equation", meta.get("equation", "")), meta.get("description", "")))
        
    return options

def run_single_preview(img_path: Path, output_mask_path: Path, r_exe: str, script_path: Path):
    """Executa prévia rápida de 1 imagem via script R auxiliar."""
    cmd = [
        r_exe,
        str(script_path),
        str(img_path),
        str(output_mask_path),
        str(SETTINGS_FILE)
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        stdout = res.stdout
        if "PREVIEW_RESULT_JSON" in stdout:
            json_str = stdout.split("PREVIEW_RESULT_JSON")[1].split("PREVIEW_RESULT_END")[0].strip()
            data = json.loads(json_str)
            return data
        else:
            return {"status": "ERROR", "message": res.stderr or "Saída inesperada do R"}
    except Exception as e:
        return {"status": "ERROR", "message": str(e)}

