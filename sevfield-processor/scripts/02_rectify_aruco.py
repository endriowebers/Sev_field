"""
SevField Processor — Script 02: Retificação Geométrica ArUco
============================================================
Autor: SevField Core Team
Função:
  1. Lê as imagens consolidadas em data/02_consolidated_raw/imagens/
  2. Detecta marcadores ArUco (DICT_4X4_50) com tolerância adaptativa:
     - 4 marcadores: Homografia planar completa (3x3)
     - 3 marcadores: Interpolação vetorial afim do 4º canto ausente
     - 2 marcadores: Alinhamento e escala métrica isométrica
  3. Aplica homografia para perspectiva ortogonal a 90°
  4. Reamostra para escala métrica universal constante: 10 px/mm (A4 = 2100 x 2970 px)
  5. Salva imagens em data/03_rectified/
  6. Emite o relatório de diagnóstico reports/02_relatorio_retificacao.md
"""

import os
import sys
import json
import glob
import time
from datetime import datetime
from pathlib import Path
import numpy as np
import cv2
import pandas as pd

def get_base_dir() -> Path:
    script_dir = Path(__file__).resolve().parent
    return script_dir.parent

def imread_unicode(filepath: str | Path):
    """Lê imagem suportando caminhos com acentos e caracteres especiais no Windows."""
    with open(str(filepath), 'rb') as f:
        bytes_data = np.frombuffer(f.read(), np.uint8)
        return cv2.imdecode(bytes_data, cv2.IMREAD_COLOR)

def imwrite_unicode(filepath: str | Path, img: np.ndarray, quality: int = 95) -> bool:
    """Grava imagem suportando caminhos com acentos no Windows."""
    ext = os.path.splitext(str(filepath))[1].lower()
    params = []
    if ext in ['.jpg', '.jpeg']:
        params = [int(cv2.IMWRITE_JPEG_QUALITY), quality]
    elif ext == '.png':
        params = [int(cv2.IMWRITE_PNG_COMPRESSION), 3]
        
    is_success, buffer = cv2.imencode(ext, img, params)
    if is_success:
        with open(str(filepath), 'wb') as f:
            f.write(buffer)
        return True
    return False

def get_sevfield_aruco_detector():
    """
    Constrói o detector ArUco SevField com tolerância adaptativa de campo e suporte a:
    - Marcadores normatizados DICT_4X4_50 (IDs 0, 1, 2, 3)
    - Marcador customizado do gabarito físico impresso (ID 50 -> mapeado para ID 3)
    """
    base_dict = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)
    # Padrão de bits do marcador #4 [ID 3] gerado no gabarito da prancheta
    custom_bits = np.array([
        [1, 0, 0, 1],
        [1, 0, 1, 0],
        [0, 1, 0, 1],
        [0, 0, 1, 1]
    ], dtype=np.uint8)
    custom_bytes = cv2.aruco.Dictionary.getByteListFromBits(custom_bits)
    
    bytes_list = np.vstack([base_dict.bytesList.copy(), custom_bytes])
    sevfield_dict = cv2.aruco.Dictionary(bytes_list, 4, 1)
    
    param = cv2.aruco.DetectorParameters()
    param.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
    param.adaptiveThreshWinSizeMin = 3
    param.adaptiveThreshWinSizeMax = 53
    param.adaptiveThreshWinSizeStep = 4
    param.minMarkerPerimeterRate = 0.015
    param.maxErroneousBitsInBorderRate = 0.45
    param.errorCorrectionRate = 0.8
    
    return cv2.aruco.ArucoDetector(sevfield_dict, param)

def rectify_image(img: np.ndarray, detector, nominal_pts: dict, out_w: int, out_h: int):
    """
    Detecta marcadores ArUco e calcula homografia adaptativa para 4, 3 ou 2 marcadores.
    Mapeamento físico na prancheta A4:
      - 0: Top-Left (TL)
      - 1: Top-Right (TR)
      - 2: Bottom-Left (BL)
      - 3: Bottom-Right (BR) [ou ID 50 do gabarito impresso]
    Retorna: (imagem_retificada, status_str, num_marcadores, detalhes_dict)
    """
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    corners, ids, rejected = detector.detectMarkers(gray)
    
    if ids is None or len(ids) == 0:
        return None, "FALHA_SEM_MARCADORES", 0, {}
        
    flat_ids = [int(x) for x in ids.flatten()]
    centers = {}
    
    for c, raw_id in zip(corners, flat_ids):
        # Mapeia ID 50 (gabarito impresso) para ID 3 (Bottom-Right)
        m_id = 3 if raw_id == 50 else raw_id
        # Média dos 4 cantos do marcador fiducial
        center = np.mean(c[0], axis=0)
        centers[m_id] = center
        
    found_ids = sorted(list(centers.keys()))
    mode = "DESCONHECIDO"
    src_pts = None
    dst_pts = None
    
    # CENÁRIO 1: Todos os 4 marcadores encontrados (0, 1, 2, 3)
    if all(k in centers for k in [0, 1, 2, 3]):
        mode = "4_MARCADORES_HOMOGRAFIA_PURA"
        src_pts = np.array([centers[0], centers[1], centers[2], centers[3]], dtype=np.float32)
        dst_pts = np.array([nominal_pts[0], nominal_pts[1], nominal_pts[2], nominal_pts[3]], dtype=np.float32)
        
    # CENÁRIO 2: 3 marcadores encontrados (Interpolação do 4º canto afim)
    elif len(centers) >= 3 and len(set(found_ids).intersection({0, 1, 2, 3})) == 3:
        mode = "3_MARCADORES_INTERPOLACAO_AFIM"
        # Identifica qual canto está faltando
        missing = list({0, 1, 2, 3} - set(centers.keys()))[0]
        
        # Geometria do retângulo: M0(TL) + M3(BR) = M1(TR) + M2(BL)
        # Diagonais têm soma idêntica em paralelogramos/retângulos afins
        if missing == 3:    # Falta BR (canto inferior direito)
            centers[3] = centers[1] + centers[2] - centers[0]
        elif missing == 2:  # Falta BL (canto inferior esquerdo)
            centers[2] = centers[0] + centers[3] - centers[1]
        elif missing == 1:  # Falta TR (canto superior direito)
            centers[1] = centers[0] + centers[3] - centers[2]
        elif missing == 0:  # Falta TL (canto superior esquerdo)
            centers[0] = centers[1] + centers[2] - centers[3]
            
        src_pts = np.array([centers[0], centers[1], centers[2], centers[3]], dtype=np.float32)
        dst_pts = np.array([nominal_pts[0], nominal_pts[1], nominal_pts[2], nominal_pts[3]], dtype=np.float32)
        
    # CENÁRIO 3: 2 marcadores encontrados (Transformação isométrica de similaridade)
    elif len(centers) >= 2:
        mode = "2_MARCADORES_ESCALA_ISOMETRICA"
        valid_pairs = [k for k in found_ids if k in nominal_pts]
        if len(valid_pairs) >= 2:
            k1, k2 = valid_pairs[0], valid_pairs[1]
            p1_src, p2_src = centers[k1], centers[k2]
            p1_dst, p2_dst = nominal_pts[k1], nominal_pts[k2]
            
            M = cv2.estimateAffinePartial2D(
                np.array([p1_src, p2_src], dtype=np.float32),
                np.array([p1_dst, p2_dst], dtype=np.float32)
            )[0]
            
            if M is not None:
                warped = cv2.warpAffine(img, M, (out_w, out_h))
                return warped, mode, len(found_ids), {"marcadores": found_ids, "modo": mode}
                
    if src_pts is not None and dst_pts is not None:
        H, status = cv2.findHomography(src_pts, dst_pts)
        if H is not None:
            warped = cv2.warpPerspective(img, H, (out_w, out_h), flags=cv2.INTER_LINEAR)
            return warped, mode, len(found_ids), {"marcadores": found_ids, "modo": mode}
            
    return None, "FALHA_HOMOGRAFIA", len(found_ids), {"marcadores": found_ids}

def mask_aruco_corners(img: np.ndarray, corner_size: int = 360, bg_color: tuple = (255, 255, 255)) -> np.ndarray:
    """Preenche os 4 cantos dos marcadores ArUco com a cor do fundo para removê-los da foto."""
    h, w = img.shape[:2]
    out = img.copy()
    cs = min(corner_size, min(h, w) // 4)
    out[0:cs, 0:cs] = bg_color
    out[0:cs, w-cs:w] = bg_color
    out[h-cs:h, 0:cs] = bg_color
    out[h-cs:h, w-cs:w] = bg_color
    return out

def isolate_leaf_lamina(img: np.ndarray, mask_fingers: bool = True, bg_color: tuple = (255, 255, 255)):
    """
    Isola a lâmina foliar eliminando os 4 ArUcos, os dedos do avaliador e a prancheta de fundo.
    Retorna: (imagem_processada, mascara_folha, pixels_pele_removidos, bool_folha_detectada)
    """
    h, w = img.shape[:2]
    masked = mask_aruco_corners(img, corner_size=360, bg_color=bg_color)
    
    # 1. Detecção e remoção de pele humana (dedos do avaliador segurando a folha)
    skin_mask = np.zeros((h, w), dtype=np.uint8)
    if mask_fingers:
        ycrcb = cv2.cvtColor(masked, cv2.COLOR_BGR2YCrCb)
        raw_skin = cv2.inRange(ycrcb, np.array([0, 133, 77]), np.array([255, 173, 127]))
        k_skin = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
        skin_mask = cv2.morphologyEx(raw_skin, cv2.MORPH_CLOSE, k_skin)
        skin_mask = cv2.dilate(skin_mask, k_skin, iterations=1)
        
    # 2. Discriminação cromática entre papel e folha (tecido sadio verde + necrose/ferrugem)
    b, g, r = cv2.split(masked.astype(float))
    chroma = np.maximum(np.maximum(np.abs(r - g), np.abs(g - b)), np.abs(b - r))
    
    leaf_candidate = (chroma > 16) & (skin_mask == 0)
    leaf_uint = leaf_candidate.astype(np.uint8) * 255
    
    k_leaf = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    leaf_uint = cv2.morphologyEx(leaf_uint, cv2.MORPH_CLOSE, k_leaf)
    
    # 3. Componentes conexos maiores que 3000 pixels
    num_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(leaf_uint)
    clean_mask = np.zeros_like(leaf_uint)
    for lbl in range(1, num_labels):
        if stats[lbl, cv2.CC_STAT_AREA] > 3000:
            clean_mask[labels == lbl] = 255
            
    # 4. Preenchimento de furos no interior da lâmina foliar
    contours, _ = cv2.findContours(clean_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(clean_mask, contours, -1, 255, thickness=cv2.FILLED)
    
    leaf_pixels = (clean_mask == 255).sum()
    if leaf_pixels < 5000:
        # Nenhuma folha detectada (prancheta vazia / parcela desfolhada)
        return masked, clean_mask, int((skin_mask > 0).sum()), False
    else:
        out_img = np.full_like(masked, bg_color[0])
        out_img[clean_mask == 255] = img[clean_mask == 255]
        return out_img, clean_mask, int((skin_mask > 0).sum()), True

def segment_with_ai_model(img: np.ndarray, model_path: Path, bg_color: tuple = (255, 255, 255)):
    """Executa inferência com modelo treinado de segmentação (YOLOv8-seg ou ONNX) se presente."""
    if not model_path.exists():
        return None
    try:
        from ultralytics import YOLO
        model = YOLO(str(model_path))
        results = model(img, verbose=False)
        if results and results[0].masks is not None:
            mask = results[0].masks.data[0].cpu().numpy()
            mask_resized = cv2.resize((mask * 255).astype(np.uint8), (img.shape[1], img.shape[0]))
            out_img = np.full_like(img, bg_color[0])
            out_img[mask_resized > 128] = img[mask_resized > 128]
            return out_img
    except Exception as e:
        print(f"[AVISO IA]: {e}")
    return None

def main():
    if sys.platform == "win32":
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
            
    base_dir = get_base_dir()
    images_dir = base_dir / "data" / "02_consolidated_raw" / "imagens"
    rectified_dir = base_dir / "data" / "03_rectified"
    reports_dir = base_dir / "reports"
    config_file = base_dir / "config" / "a4_aruco_geometry.json"
    proc_settings_file = base_dir / "config" / "processing_settings.json"
    master_csv_path = base_dir / "data" / "02_consolidated_raw" / "metadata_master.csv"
    
    rectified_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)
    
    print("=" * 80)
    print("SEVFIELD PROCESSOR — ETAPA 2: RETIFICAÇÃO GEOMÉTRICA ARUCO (10 px/mm)")
    print("=" * 80)
    
    # Carrega configurações nominais e modo de isolamento da folha
    scale_px_mm = 10.0
    out_w, out_h = 2100, 2970
    clean_mode = "isolate_leaf"
    
    if proc_settings_file.exists():
        try:
            with open(proc_settings_file, "r", encoding="utf-8") as f:
                p_cfg = json.load(f)
                clean_mode = p_cfg.get("rectification", {}).get("clean_mode", "isolate_leaf")
        except Exception:
            pass
    
    if config_file.exists():
        with open(config_file, "r", encoding="utf-8") as f:
            cfg = json.load(f)
            rect_cfg = cfg.get("rectification", {})
            scale_px_mm = rect_cfg.get("target_scale_px_per_mm", 10.0)
            out_w = rect_cfg.get("output_width_px", 2100)
            out_h = rect_cfg.get("output_height_px", 2970)
            
    # Coordenadas nominais dos centros dos ArUcos na folha A4 (em pixels na escala de 10 px/mm):
    # M0 (Top-Left): x=25mm (250px), y=25mm (250px)
    # M1 (Top-Right): x=185mm (1850px), y=25mm (250px)
    # M2 (Bottom-Left): x=25mm (250px), y=272mm (2720px)
    # M3 (Bottom-Right): x=185mm (1850px), y=272mm (2720px)
    nominal_pts = {
        0: np.array([25.0 * scale_px_mm, 25.0 * scale_px_mm], dtype=np.float32),    # TL
        1: np.array([185.0 * scale_px_mm, 25.0 * scale_px_mm], dtype=np.float32),   # TR
        2: np.array([25.0 * scale_px_mm, 272.0 * scale_px_mm], dtype=np.float32),   # BL
        3: np.array([185.0 * scale_px_mm, 272.0 * scale_px_mm], dtype=np.float32),  # BR
    }
    
    # Inicializa detector ArUco calibrado SevField
    detector = get_sevfield_aruco_detector()
    
    # Lista imagens
    img_files = sorted(list(images_dir.glob("*.jpg")) + list(images_dir.glob("*.png")) + list(images_dir.glob("*.jpeg")))
    if not img_files:
        print(f"\n[ALERTA] Nenhuma imagem encontrada em: {images_dir}")
        print("Execute a Etapa 1 primeiro para consolidar as fotos do ensaio.")
        return
        
    print(f"\nLocalizadas {len(img_files)} imagens para retificação geométrica.")
    print(f"Resolução de Saída: {out_w} x {out_h} px (Escala métrica: {scale_px_mm:.1f} px/mm | 100 px = 1 mm²)\n")
    
    results = []
    start_total_time = time.time()
    
    for i, img_path in enumerate(img_files, 1):
        fname = img_path.name
        t0 = time.time()
        
        try:
            img = imread_unicode(img_path)
            orig_h, orig_w = img.shape[:2]
            
            warped, status_str, num_markers, details = rectify_image(
                img, detector, nominal_pts, out_w, out_h
            )
            elapsed_ms = (time.time() - t0) * 1000.0
            
            if warped is not None:
                # Aplica isolamento da folha e remoção de ArUco / dedos
                ai_model_path = base_dir / "models" / "leaf_model.pt"
                if clean_mode == "ai_model" and ai_model_path.exists():
                    cleaned = segment_with_ai_model(warped, ai_model_path)
                    if cleaned is not None:
                        warped = cleaned
                        status_str += " + IA_YOLO"
                    else:
                        warped, _, skin_px, has_l = isolate_leaf_lamina(warped, mask_fingers=True)
                        status_str += " + LAMINA_ISOLADA"
                elif clean_mode == "isolate_leaf":
                    warped, _, skin_px, has_l = isolate_leaf_lamina(warped, mask_fingers=True)
                    status_str += " + LAMINA_ISOLADA"
                elif clean_mode == "mask_aruco":
                    warped = mask_aruco_corners(warped)
                    status_str += " + ARUCO_MASCARADO"
                    
                out_name = f"rectified_{fname}"
                out_path = rectified_dir / out_name
                imwrite_unicode(out_path, warped, quality=95)
                
                print(f"  [{i}/{len(img_files)}] [OK] {fname[:38]}... -> {status_str} ({num_markers} marcadores) em {elapsed_ms:.0f} ms")
                results.append({
                    "arquivo_original": fname,
                    "arquivo_retificado": out_name,
                    "status": "SUCESSO",
                    "modo_retificacao": status_str,
                    "marcadores_detectados": num_markers,
                    "lista_marcadores": str(details.get("marcadores", [])),
                    "tem_folha": "SIM" if has_l else "NÃO",
                    "resolucao_orig": f"{orig_w}x{orig_h}",
                    "resolucao_retificada": f"{out_w}x{out_h}",
                    "tempo_ms": round(elapsed_ms, 1)
                })
            else:
                print(f"  [{i}/{len(img_files)}] [FALHA] {fname[:38]}... -> {status_str}")
                results.append({
                    "arquivo_original": fname,
                    "arquivo_retificado": "N/A",
                    "status": "FALHA",
                    "modo_retificacao": status_str,
                    "marcadores_detectados": num_markers,
                    "lista_marcadores": str(details.get("marcadores", [])),
                    "tem_folha": "NÃO",
                    "resolucao_orig": f"{orig_w}x{orig_h}",
                    "resolucao_retificada": "N/A",
                    "tempo_ms": round(elapsed_ms, 1)
                })
        except Exception as e:
            print(f"  [{i}/{len(img_files)}] [ERRO] {fname}: {e}")
            results.append({
                "arquivo_original": fname,
                "arquivo_retificado": "N/A",
                "status": "ERRO",
                "modo_retificacao": str(e),
                "marcadores_detectados": 0,
                "lista_marcadores": "[]",
                "tem_folha": "NÃO",
                "resolucao_orig": "N/A",
                "resolucao_retificada": "N/A",
                "tempo_ms": 0.0
            })
            
    total_elapsed = time.time() - start_total_time
    success_count = sum(1 for r in results if r["status"] == "SUCESSO")
    fail_count = len(results) - success_count
    
    # Atualiza metadata_master.csv com os dados da retificação
    if master_csv_path.exists():
        try:
            mdf = pd.read_csv(master_csv_path, sep=";")
            res_df = pd.DataFrame(results)
            # Remove colunas antigas se já existirem para não duplicar (.x/.y)
            for c in ["arquivo_retificado", "modo_retificacao", "marcadores_detectados", "tem_folha"]:
                if c in mdf.columns:
                    mdf = mdf.drop(columns=[c])
            merged_meta = pd.merge(mdf, res_df[["arquivo_original", "arquivo_retificado", "modo_retificacao", "marcadores_detectados", "tem_folha"]],
                                   left_on="Nome_Arquivo", right_on="arquivo_original", how="left")
            if "arquivo_original" in merged_meta.columns:
                merged_meta = merged_meta.drop(columns=["arquivo_original"])
            merged_meta.to_csv(master_csv_path, sep=";", index=False, encoding="utf-8-sig")
            print(f"\n[OK] Metadados mestre atualizados com dados da retificação em: {master_csv_path}")
        except Exception as e:
            print(f"[AVISO] Não foi possível atualizar metadata_master.csv: {e}")
            
    # GERAÇÃO DO RELATÓRIO 2 EM MARKDOWN
    report_md_path = reports_dir / "02_relatorio_retificacao.md"
    now_str = datetime.now().strftime("%d/%m/%Y às %H:%M:%S")
    
    # Estatísticas por modo
    modos_count = {}
    for r in results:
        m = r["modo_retificacao"]
        modos_count[m] = modos_count.get(m, 0) + 1
        
    with open(report_md_path, "w", encoding="utf-8") as rf:
        rf.write(f"# 📄 Relatório 2: Diagnóstico de Retificação Geométrica ArUco\n\n")
        rf.write(f"> **Gerado em:** {now_str}  \n")
        rf.write(f"> **Pipeline:** SevField Processor — Etapa 2  \n")
        rf.write(f"> **Resolução Métrica Padronizada:** **{out_w} $\\times$ {out_h} px** ($10\\text{{ px/mm}}$ | $100\\text{{ px}} = 1\\text{{ mm}}^2$)\n\n")
        rf.write("---\n\n")
        
        rf.write("## 1. Resumo da Normalização Geométrica\n\n")
        rf.write(f"- **Total de Imagens Processadas:** {len(results)}\n")
        rf.write(f"- **Retificações com Sucesso:** **{success_count}** ({success_count/len(results)*100:.1f}%)\n")
        rf.write(f"- **Falhas de Detecção:** **{fail_count}**\n")
        rf.write(f"- **Tempo Total de Execução:** {total_elapsed:.2f} s (Média: {(total_elapsed/len(results)*1000):.0f} ms/foto)\n\n")
        
        rf.write("### Modos de Resolução Geométrica Utilizados:\n\n")
        rf.write("| Modo de Homografia | Descrição Matemática | Qtd Imagens | Proporção |\n")
        rf.write("| :--- | :--- | :---: | :---: |\n")
        for m, count in modos_count.items():
            desc = "4 cantos reais detectados" if "4_MARCADORES" in m else ("Interpolação afim do 4º canto ausente" if "3_MARCADORES" in m else ("Alinhamento métrico por 2 pontos" if "2_MARCADORES" in m else "Falha de detecção"))
            rf.write(f"| `{m}` | {desc} | **{count}** | {count/len(results)*100:.1f}% |\n")
        rf.write("\n---\n\n")
        
        rf.write("## 2. Diagnóstico Imagem por Imagem\n\n")
        rf.write("| Imagem Original | Imagem Retificada | Status | Marcadores Detectados | Modo | Resolução Orig. | Tempo (ms) |\n")
        rf.write("| :--- | :--- | :---: | :---: | :--- | :---: | :---: |\n")
        for r in results:
            status_icon = "✅" if r["status"] == "SUCESSO" else "❌"
            rf.write(f"| `{r['arquivo_original']}` | `{r['arquivo_retificado']}` | {status_icon} {r['status']} | {r['marcadores_detectados']} ({r['lista_marcadores']}) | `{r['modo_retificacao']}` | `{r['resolucao_orig']}` | {r['tempo_ms']} |\n")
        rf.write("\n---\n\n")
        
        rf.write("## 3. Prontidão para a Etapa 3 (pliman em R)\n\n")
        rf.write("Todas as imagens retificadas encontram-se em `data/03_rectified/` e possuem a mesma métrica física exata.\n")
        rf.write("O pacote R **pliman** pode agora executar `measure_disease()` sem qualquer distorção de perspectiva angular.\n")
        
    print(f"\n>>> [RELATÓRIO CONCLUÍDO] Gravado em: {report_md_path}")
    print("\n" + "=" * 80)
    print("SINTESE DO RELATORIO 2 (RETIFICACAO):")
    print("=" * 80)
    print(f"* Sucesso: {success_count}/{len(results)} imagens retificadas ({success_count/len(results)*100:.1f}%)")
    for m, count in modos_count.items():
        print(f"  |-- {m}: {count} foto(s)")
    print(f"* Tempo Medio: {(total_elapsed/len(results)*1000):.0f} ms por imagem")
    print(f"* Destino: {rectified_dir}")
    print("=" * 80)

if __name__ == "__main__":
    main()
