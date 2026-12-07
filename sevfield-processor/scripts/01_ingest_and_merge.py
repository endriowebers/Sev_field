"""
SevField Processor — Script 01: Ingestão e Fusão Multi-Pacote com Auditoria de Compatibilidade
=============================================================================================
Autor: SevField Core Team
Função:
  1. Descobre pacotes ZIP e pastas descompactadas em data/01_raw_zips/
  2. Extrai metadados e croquis individuais de cada pacote
  3. Realiza AUDITORIA RIGOROSA DE COMPATIBILIDADE entre croquis (grades, tratamentos, estratificação)
  4. Consolida múltiplos metadata.csv em metadata_master.csv com identificação de experimento/pacote
  5. Extrai e preserva imagens em data/02_consolidated_raw/imagens/
  6. Gera compatibility_report.json e o relatório reports/01_relatorio_ingestao.md
"""

import os
import sys
import json
import zipfile
import io
import shutil
from datetime import datetime
from pathlib import Path
import pandas as pd
from PIL import Image

def get_base_dir() -> Path:
    """Retorna o diretório base do sevfield-processor."""
    script_dir = Path(__file__).resolve().parent
    return script_dir.parent

def read_csv_robust(file_bytes: bytes) -> pd.DataFrame:
    """Lê CSV em bytes testando múltiplos encodings e separadores (; ou ,)."""
    encodings = ['utf-8', 'utf-8-sig', 'latin-1', 'cp1252']
    separators = [';', ',']
    
    for enc in encodings:
        for sep in separators:
            try:
                text = file_bytes.decode(enc)
                df = pd.read_csv(io.StringIO(text), sep=sep)
                if len(df.columns) > 3:
                    return df
            except Exception:
                continue
                
    raise ValueError("Não foi possível ler o arquivo metadata.csv com os encodings e separadores padrão.")

def discover_packages(raw_zips_dir: Path):
    """Descobre tanto arquivos .zip quanto subpastas de pacotes."""
    packages = []
    
    # 1. Arquivos .zip
    for z in sorted(list(raw_zips_dir.glob("*.zip"))):
        packages.append({"path": z, "type": "zip", "name": z.name, "stem": z.stem})
        
    # 2. Pastas descompactadas (que contenham metadata.csv ou croqui ou imagens)
    for d in sorted(list(raw_zips_dir.iterdir())):
        if d.is_dir() and d.name not in ["__MACOSX"]:
            has_meta = list(d.glob("*metadata*.csv")) or (d / "metadata.csv").exists()
            has_croqui = list(d.glob("*croqui*.json")) or (d / "croqui_ensaio.json").exists()
            has_imgs = (d / "imagens").exists() or list(d.glob("*.jpg"))
            if has_meta or has_croqui or has_imgs:
                packages.append({"path": d, "type": "folder", "name": d.name, "stem": d.name})
                
    return packages

def extract_package_data(pkg_info: dict, images_output_dir: Path, croquis_dir: Path):
    """Processa um pacote (ZIP ou Pasta) e retorna seu DataFrame, croqui e perfil analítico."""
    pkg_path = pkg_info["path"]
    pkg_type = pkg_info["type"]
    pkg_name = pkg_info["name"]
    pkg_stem = pkg_info["stem"]
    
    croqui_data = None
    df = None
    images_count = 0
    image_resolutions = {}
    
    if pkg_type == "zip":
        with zipfile.ZipFile(pkg_path, 'r') as zf:
            file_list = zf.namelist()
            
            # 1. croqui_ensaio.json
            croqui_files = [f for f in file_list if f.endswith("croqui_ensaio.json") or f.endswith("croqui.json")]
            if croqui_files:
                try:
                    croqui_raw = zf.read(croqui_files[0]).decode('utf-8', errors='replace')
                    croqui_data = json.loads(croqui_raw)
                    # Salva croqui específico do pacote
                    with open(croquis_dir / f"{pkg_stem}_croqui.json", "w", encoding="utf-8") as f_cr:
                        f_cr.write(croqui_raw)
                except Exception as e:
                    print(f"  [AVISO] Erro ao ler croqui do zip {pkg_name}: {e}")
                    
            # 2. metadata.csv
            meta_candidates = [f for f in file_list if f.endswith("metadata.csv") or f.endswith("metadata_consolidado.csv")]
            if meta_candidates:
                csv_bytes = zf.read(meta_candidates[0])
                df = read_csv_robust(csv_bytes)
                
            # 3. Imagens
            img_files = [f for f in file_list if f.lower().endswith(('.jpg', '.jpeg', '.png')) and not f.startswith('__MACOSX')]
            for img_path in img_files:
                img_name = Path(img_path).name
                dest_path = images_output_dir / img_name
                img_data = zf.read(img_path)
                if not dest_path.exists() or dest_path.stat().st_size != len(img_data):
                    with open(dest_path, "wb") as f_out:
                        f_out.write(img_data)
                try:
                    with Image.open(io.BytesIO(img_data)) as im:
                        image_resolutions[img_name] = im.size
                except Exception:
                    image_resolutions[img_name] = ("N/A", "N/A")
                images_count += 1
                
    else: # Pasta descompactada
        # 1. croqui_ensaio.json
        croqui_files = list(pkg_path.glob("*croqui*.json"))
        if croqui_files:
            try:
                croqui_raw = croqui_files[0].read_text(encoding="utf-8", errors="replace")
                croqui_data = json.loads(croqui_raw)
                with open(croquis_dir / f"{pkg_stem}_croqui.json", "w", encoding="utf-8") as f_cr:
                    f_cr.write(croqui_raw)
            except Exception as e:
                print(f"  [AVISO] Erro ao ler croqui da pasta {pkg_name}: {e}")
                
        # 2. metadata.csv
        meta_candidates = list(pkg_path.glob("*metadata*.csv"))
        if meta_candidates:
            csv_bytes = meta_candidates[0].read_bytes()
            df = read_csv_robust(csv_bytes)
            
        # 3. Imagens
        img_candidates = list(pkg_path.glob("**/*.jpg")) + list(pkg_path.glob("**/*.png"))
        for img_p in img_candidates:
            dest_path = images_output_dir / img_p.name
            if not dest_path.exists() or dest_path.stat().st_size != img_p.stat().st_size:
                shutil.copy2(img_p, dest_path)
            try:
                with Image.open(img_p) as im:
                    image_resolutions[img_p.name] = im.size
            except Exception:
                image_resolutions[img_p.name] = ("N/A", "N/A")
            images_count += 1
            
    # Perfil do Pacote
    exp_info = croqui_data.get("experiment", {}) if croqui_data else {}
    exp_id = exp_info.get("id") or (int(df["ID_Captura"].iloc[0]) if df is not None and "ID_Captura" in df.columns else 1)
    exp_name = exp_info.get("name") or (df["Experimento"].iloc[0] if df is not None and "Experimento" in df.columns else "N/A")
    crop = exp_info.get("crop") or (df["Cultura"].iloc[0] if df is not None and "Cultura" in df.columns else "N/A")
    target = exp_info.get("target") or (df["Alvo"].iloc[0] if df is not None and "Alvo" in df.columns else "N/A")
    design = exp_info.get("design") or "DBC"
    grid_rows = exp_info.get("grid_rows") or 4
    grid_cols = exp_info.get("grid_cols") or (len(df["Tratamento_Num"].unique()) if df is not None and "Tratamento_Num" in df.columns else 9)
    total_plots = grid_rows * grid_cols
    
    # Tratamentos do croqui
    treatments_map = {}
    if croqui_data and "treatments" in croqui_data:
        for t in croqui_data["treatments"]:
            t_num = t.get("treatment_number", t.get("id"))
            treatments_map[t_num] = t.get("description", f"Tratamento {t_num}")
    elif df is not None and "Tratamento_Num" in df.columns:
        for _, r in df.drop_duplicates(subset=["Tratamento_Num"]).iterrows():
            treatments_map[int(r["Tratamento_Num"])] = str(r.get("Tratamento_Desc", f"Tratamento {r['Tratamento_Num']}"))
            
    # Estratificação
    strat_levels = []
    strat_sublevels = []
    strat_desc = "Padrão"
    if croqui_data and "stratification" in croqui_data:
        strat = croqui_data["stratification"]
        if "levels_json" in strat:
            try:
                strat_levels = json.loads(strat["levels_json"])
            except Exception:
                pass
        if "hierarchy_json" in strat:
            try:
                hier = json.loads(strat["hierarchy_json"])
                for h in hier:
                    if h.get("id") == "lvl_2" and "items" in h:
                        strat_sublevels = h["items"]
            except Exception:
                pass
        strat_desc = f"{strat.get('level_name', 'Nível')} ({len(strat_levels)}) × {strat.get('sublevel_name', 'Subnível')} ({len(strat_sublevels)})"
    elif df is not None and "Estrato" in df.columns:
        strat_levels = sorted(list(set(df["Estrato"].dropna().astype(str))))
        strat_sublevels = sorted(list(set(df["Subamostra"].dropna().astype(str)))) if "Subamostra" in df.columns else []
        strat_desc = f"Estratos ({len(strat_levels)})"
        
    plots_sampled = sorted([int(p) for p in df["Parcela"].dropna().unique()]) if df is not None and "Parcela" in df.columns else []
    evaluators = sorted(list(set(df["Avaliador"].dropna().astype(str)))) if df is not None and "Avaliador" in df.columns else []
    
    profile = {
        "pacote_nome": pkg_name,
        "tipo": pkg_type,
        "exp_id": exp_id,
        "exp_nome": exp_name,
        "cultura": crop,
        "alvo": target,
        "delineamento": design,
        "linhas": grid_rows,
        "colunas": grid_cols,
        "total_parcelas": total_plots,
        "qtd_tratamentos": len(treatments_map),
        "tratamentos": treatments_map,
        "estratos_desc": strat_desc,
        "estratos_niveis": strat_levels,
        "estratos_subniveis": strat_sublevels,
        "qtd_fotos": len(df) if df is not None else 0,
        "parcelas_amostradas": plots_sampled,
        "avaliadores": evaluators,
        "croqui_data": croqui_data
    }
    
    # Enriquece o DataFrame do pacote com metadados do experimento
    if df is not None:
        df["Pacote_Origem"] = pkg_name
        df["ID_Experimento"] = exp_id
        df["Nome_Experimento"] = exp_name
        df["Delineamento_Croqui"] = design
        df["Grade_Croqui"] = f"{grid_rows}x{grid_cols}"
        
    return df, profile, image_resolutions

def analyze_compatibility(profiles: list):
    """Verifica e documenta rigorosamente a compatibilidade entre múltiplos pacotes.
    Regra Experimental: Apenas croquis idênticos do mesmo experimento podem ser avaliados conjuntamente.
    """
    if len(profiles) <= 1:
        return {
            "status": "COMPATIVEL",
            "is_compatible": True,
            "allow_evaluation": True,
            "resumo": "Pacote único ingerido com sucesso. Avaliação liberada.",
            "divergencias": [],
            "pacotes": profiles
        }
        
    ref = profiles[0]
    divergencias = []
    
    for idx, p in enumerate(profiles[1:], start=2):
        name = p["pacote_nome"]
        ref_name = ref["pacote_nome"]
        
        # 1. ID e Nome do Experimento
        if p["exp_id"] != ref["exp_id"]:
            divergencias.append(f"ID do Experimento divergente: '{ref_name}' (ID {ref['exp_id']}) vs '{name}' (ID {p['exp_id']}).")
        # 2. Dimensões da Grade (Rows x Cols)
        if (p["linhas"], p["colunas"]) != (ref["linhas"], ref["colunas"]):
            divergencias.append(f"Grade do Croqui divergente: '{ref_name}' ({ref['linhas']}x{ref['colunas']} = {ref['total_parcelas']} parcelas) vs '{name}' ({p['linhas']}x{p['colunas']} = {p['total_parcelas']} parcelas).")
        # 3. Tratamentos
        if p["qtd_tratamentos"] != ref["qtd_tratamentos"]:
            divergencias.append(f"Quantidade de Tratamentos divergente: '{ref_name}' ({ref['qtd_tratamentos']} tratamentos) vs '{name}' ({p['qtd_tratamentos']} tratamentos).")
        # 4. Estratificação
        if set(p["estratos_niveis"]) != set(ref["estratos_niveis"]):
            divergencias.append(f"Estratificação foliar divergente: '{ref_name}' ({ref['estratos_desc']}) vs '{name}' ({p['estratos_desc']}).")
            
    is_compat = (len(divergencias) == 0)
    status = "COMPATIVEL" if is_compat else "BLOQUEADO_CROQUIS_DIFERENTES"
    allow_evaluation = is_compat
    
    resumo = (
        "Todos os pacotes pertencem ao mesmo experimento e possuem croquis idênticos. Avaliação autorizada."
        if is_compat else
        f"AVALIAÇÃO BLOQUEADA: Foram detectados croquis/delineamentos experimentais diferentes entre os {len(profiles)} pacotes importados! Apenas croquis idênticos do mesmo experimento podem ser avaliados conjuntamente."
    )
    
    return {
        "status": status,
        "is_compatible": is_compat,
        "allow_evaluation": allow_evaluation,
        "resumo": resumo,
        "divergencias": divergencias,
        "pacotes": profiles
    }

def main():
    if sys.platform == "win32":
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
            
    base_dir = get_base_dir()
    raw_zips_dir = base_dir / "data" / "01_raw_zips"
    consolidated_dir = base_dir / "data" / "02_consolidated_raw"
    images_output_dir = consolidated_dir / "imagens"
    croquis_dir = consolidated_dir / "croquis"
    reports_dir = base_dir / "reports"
    
    images_output_dir.mkdir(parents=True, exist_ok=True)
    croquis_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)
    
    print("=" * 80)
    print("SEVFIELD PROCESSOR — ETAPA 1: INGESTÃO MULTI-PACOTE & AUDITORIA DE COMPATIBILIDADE")
    print("=" * 80)
    print(f"Diretório base: {base_dir}")
    
    packages = discover_packages(raw_zips_dir)
    if not packages:
        print(f"\n[ALERTA] Nenhum pacote (ZIP ou Pasta) encontrado em: {raw_zips_dir}")
        return
        
    print(f"\nLocalizados {len(packages)} pacote(s) para ingestão:")
    for p in packages:
        print(f"  • [{p['type'].upper()}] {p['name']}")
        
    all_dfs = []
    all_profiles = []
    all_image_resolutions = {}
    
    for p_info in packages:
        print(f"\n>>> Processando [{p_info['type'].upper()}]: {p_info['name']}...")
        df, profile, img_res = extract_package_data(p_info, images_output_dir, croquis_dir)
        if df is not None and len(df) > 0:
            all_dfs.append(df)
            all_profiles.append(profile)
            all_image_resolutions.update(img_res)
            print(f"  [OK] {len(df)} registros e {profile['qtd_fotos']} fotos processadas.")
            print(f"       Ensaio: '{profile['exp_nome']}' (ID: {profile['exp_id']}) | Grade: {profile['linhas']}x{profile['colunas']} ({profile['total_parcelas']} parcelas)")
            
    if not all_dfs:
        print("\n[ERRO FATAL] Nenhum registro pôde ser lido dos pacotes.")
        return
        
    # Salva o croqui padrão principal (preferindo o que tiver maior número de parcelas / mais completo)
    best_profile = max(all_profiles, key=lambda x: (x["total_parcelas"], x["qtd_fotos"]))
    if best_profile["croqui_data"]:
        with open(consolidated_dir / "croqui_ensaio.json", "w", encoding="utf-8") as f_def:
            json.dump(best_profile["croqui_data"], f_def, indent=2, ensure_ascii=False)
            
    # Análise de Compatibilidade
    compat_report = analyze_compatibility(all_profiles)
    compat_json_path = consolidated_dir / "compatibility_report.json"
    with open(compat_json_path, "w", encoding="utf-8") as f_c:
        # Prepara objeto serializável
        clean_profiles = []
        for p in all_profiles:
            cp = dict(p)
            cp.pop("croqui_data", None)
            clean_profiles.append(cp)
        clean_report = dict(compat_report)
        clean_report["pacotes"] = clean_profiles
        json.dump(clean_report, f_c, indent=2, ensure_ascii=False)
    print(f"\n>>> [DIAGNÓSTICO] Relatório de Compatibilidade salvo em: {compat_json_path}")
    print(f"    Status: {compat_report['status']} | {compat_report['resumo']}")
    if compat_report["divergencias"]:
        for d in compat_report["divergencias"]:
            print(f"    ⚠️  {d}")
            
    # Unificação do DataFrame Mestre com deduplicação multi-avaliador inteligente
    master_df = pd.concat(all_dfs, ignore_index=True)
    non_photo_names = ["DESFOLHA_SEM_IMAGEM", "AVALIACAO_VISUAL_SEM_FOTO", "", None]

    if "Nome_Arquivo" in master_df.columns:
        is_photo = master_df["Nome_Arquivo"].notna() & ~master_df["Nome_Arquivo"].isin(non_photo_names)
        
        # 1. Registros com fotos físicas: deduplica pelo Nome_Arquivo exclusivo
        photo_df = master_df[is_photo].drop_duplicates(subset=["Nome_Arquivo"], keep="first")
        
        # 2. Registros sem foto (avaliações visuais ou desfolhas):
        # NUNCA deduplica pelo Nome_Arquivo genérico para não apagar desfolhas ou amostras de parcelas diferentes!
        non_photo_df = master_df[~is_photo]
        dedup_cols = [c for c in ["Experimento", "Avaliador", "Bloco", "Parcela", "Caminho_Hierarquico"] if c in non_photo_df.columns]
        if dedup_cols:
            non_photo_df = non_photo_df.drop_duplicates(subset=dedup_cols, keep="last")
            
        master_df = pd.concat([photo_df, non_photo_df], ignore_index=True)
        
    # Ordenação lógica das parcelas e blocos
    sort_cols = [c for c in ["Bloco", "Parcela", "Linha_Croqui", "Coluna_Croqui", "ID_Captura"] if c in master_df.columns]
    if sort_cols:
        master_df = master_df.sort_values(by=sort_cols).reset_index(drop=True)
            
    master_csv_path = consolidated_dir / "metadata_master.csv"
    master_df.to_csv(master_csv_path, sep=";", index=False, encoding="utf-8-sig")
    print(f"\n>>> [SUCESSO] Base mestre gravada em: {master_csv_path} ({len(master_df)} registros)")
    
    # Validação física de imagens (ignora avaliações visuais e desfolhas)
    missing_files = []
    if "Nome_Arquivo" in master_df.columns:
        for fname in master_df["Nome_Arquivo"].dropna():
            if fname not in non_photo_names and not (images_output_dir / fname).exists():
                missing_files.append(fname)
                
    # Relatório Markdown
    report_md_path = reports_dir / "01_relatorio_ingestao.md"
    now_str = datetime.now().strftime("%d/%m/%Y às %H:%M:%S")
    
    with open(report_md_path, "w", encoding="utf-8") as rf:
        rf.write("# 📄 Relatório 1: Ingestão Multi-Pacote e Diagnóstico de Compatibilidade\n\n")
        rf.write(f"> **Gerado em:** {now_str}  \n")
        rf.write(f"> **Status de Compatibilidade:** **{compat_report['status']}**  \n\n")
        rf.write("---\n\n")
        
        # Seção de Compatibilidade de Croquis
        rf.write("## 1. Auditoria de Compatibilidade entre Pacotes Importados\n\n")
        if compat_report["is_compatible"]:
            rf.write("> 🟢 **COMPATIBILIDADE CONFIRMADA:** Todos os pacotes pertencem ao mesmo experimento, possuem a mesma matriz de parcelas e a mesma estratificação foliar.\n\n")
        else:
            rf.write("> ⚠️ **ATENÇÃO: DIVERGÊNCIA DE CROQUIS DETECTADA!**  \n")
            rf.write("> Os pacotes importados foram avaliados sob croquis ou ensaios diferentes. Recomenda-se selecionar o ensaio desejado na interface para análise foliar isolada.\n\n")
            rf.write("### Principais Divergências Detectadas:\n")
            for div in compat_report["divergencias"]:
                rf.write(f"- ⚠️ {div}\n")
            rf.write("\n")
            
        rf.write("### Tabela Comparativa de Pacotes Importados:\n\n")
        rf.write("| Pacote | Experimento | ID | Delineamento | Grade | Total Parcelas | Tratamentos | Estratificação | Fotos |\n")
        rf.write("| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- | :---: |\n")
        for p in all_profiles:
            rf.write(f"| `{p['pacote_nome']}` | **{p['exp_nome']}** | `{p['exp_id']}` | {p['delineamento']} | {p['linhas']}x{p['colunas']} | **{p['total_parcelas']}** | {p['qtd_tratamentos']} trt | {p['estratos_desc']} | {p['qtd_fotos']} |\n")
        rf.write("\n---\n\n")
        
        # Resumo Geral
        rf.write("## 2. Balanço de Coleta Consolidado\n\n")
        rf.write(f"- **Total de Pacotes Processados:** {len(packages)}\n")
        rf.write(f"- **Total de Registros Consolidados:** {len(master_df)}\n")
        rf.write(f"- **Total de Imagens Físicas Extraídas:** {len(all_image_resolutions)}\n")
        rf.write(f"- **Integridade Física:** {'✅ 100% íntegro (nenhuma foto faltando)' if not missing_files else f'⚠️ ALERTA: {len(missing_files)} fotos ausentes'}\n\n")
        
        # Balanço por Avaliador
        rf.write("## 3. Desempenho por Avaliador\n\n")
        rf.write("| Avaliador | Total Amostras | Avaliações Visuais (%) | Fotos ArUco | Parcelas Cobertas | Pacote de Origem |\n")
        rf.write("| :--- | :---: | :---: | :---: | :--- | :--- |\n")
        if "Avaliador" in master_df.columns:
            for av, grp in master_df.groupby("Avaliador"):
                pkgs_str = ", ".join(sorted(list(set(grp["Pacote_Origem"].dropna().astype(str)))))
                plots_str = ", ".join([f"P{p:02d}" for p in sorted(list(set(grp["Parcela"].dropna().astype(int))))])
                
                n_visual = 0
                n_photo = 0
                if "Tipo_Avaliacao" in grp.columns:
                    n_visual = (grp["Tipo_Avaliacao"] == "visual").sum()
                    n_photo = (grp["Tipo_Avaliacao"] == "photo").sum()
                elif "Severidade_Visual_Pct" in grp.columns:
                    n_visual = grp["Severidade_Visual_Pct"].notna().sum()
                    n_photo = len(grp) - n_visual
                else:
                    n_photo = len(grp)
                    
                rf.write(f"| **{av}** | **{len(grp)}** | {n_visual} | {n_photo} | {plots_str} | `{pkgs_str}` |\n")
        rf.write("\n")
        
    print(f"\n>>> [RELATÓRIO CONCLUÍDO] Gravado em: {report_md_path}")
    print("=" * 80)

if __name__ == "__main__":
    main()
