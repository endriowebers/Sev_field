"""
SevField Desktop — Aplicativo de Pós-Processamento Foliar
========================================================
Interface gráfica moderna e científica em Streamlit para ingestão de dados,
retificação geométrica ArUco (10 px/mm), fenotipagem com pliman e relatórios.
"""

import os
import sys
import json
import glob
import time
import shutil
from pathlib import Path
import pandas as pd
import numpy as np
from PIL import Image
import streamlit as st
import streamlit.components.v1 as components

# Configurações de página
st.set_page_config(
    page_title="SevField Desktop — Análise Foliar",
    page_icon="🌿",
    layout="wide",
    initial_sidebar_state="expanded"
)

# Caminhos base
BASE_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = BASE_DIR / "scripts"
DATA_DIR = BASE_DIR / "data"
RAW_ZIPS_DIR = DATA_DIR / "01_raw_zips"
CONSOLIDATED_DIR = DATA_DIR / "02_consolidated_raw"
IMAGES_DIR = CONSOLIDATED_DIR / "imagens"
RECTIFIED_DIR = DATA_DIR / "03_rectified"
MASKS_DIR = DATA_DIR / "04_masks"
OUTPUT_DIR = DATA_DIR / "05_output"
REPORTS_DIR = BASE_DIR / "reports"

# Garante diretórios
for p in [RAW_ZIPS_DIR, IMAGES_DIR, RECTIFIED_DIR, MASKS_DIR, OUTPUT_DIR, REPORTS_DIR]:
    p.mkdir(parents=True, exist_ok=True)

# Adiciona scripts e base ao path para importação direta de módulos
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.append(str(SCRIPTS_DIR))
if str(BASE_DIR) not in sys.path:
    sys.path.append(str(BASE_DIR))

import pliman_params
import visual_severity_analytics as vsa

# Estilização CSS personalizada
st.markdown("""
<style>
    .main-header {
        font-size: 2.2rem;
        font-weight: 700;
        color: #10B981;
        margin-bottom: 0px;
    }
    .sub-header {
        font-size: 1.05rem;
        color: #94A3B8;
        margin-bottom: 20px;
    }
    .metric-card {
        background-color: #161E2E;
        border: 1px solid #1E293B;
        border-radius: 10px;
        padding: 15px;
        text-align: center;
    }
    .metric-value {
        font-size: 1.8rem;
        font-weight: bold;
        color: #F8FAFC;
    }
    .metric-label {
        font-size: 0.85rem;
        color: #94A3B8;
        text-transform: uppercase;
        letter-spacing: 0.05em;
    }
    .stTabs [data-baseweb="tab-list"] {
        gap: 8px;
    }
    .stTabs [data-baseweb="tab"] {
        background-color: #161E2E;
        border-radius: 8px 8px 0px 0px;
        padding: 10px 20px;
        font-weight: 600;
    }
    .stTabs [aria-selected="true"] {
        background-color: #10B981 !important;
        color: white !important;
    }
    
    /* Botões Interativos do Croqui Experimental */
    iframe[title="streamlit.components.v1.html"] {
        position: absolute !important;
        height: 0px !important;
        width: 0px !important;
        border: none !important;
        display: none !important;
    }
    
    div[data-testid="stHorizontalBlock"] button {
        border-radius: 8px !important;
        padding: 4px 1px !important;
        min-height: 44px !important;
        width: 100% !important;
        transition: all 0.2s ease-in-out !important;
    }
    div[data-testid="stHorizontalBlock"] button p {
        font-size: 0.78rem !important;
        font-weight: 700 !important;
        margin: 0 !important;
        white-space: nowrap !important;
        letter-spacing: -0.02em !important;
    }
    
    /* Fallback nativo para botão selecionado */
    button[kind="primary"], button[data-testid="stBaseButton-primary"] {
        border: 3px solid #38BDF8 !important;
        outline: 2px solid #0284C7 !important;
        box-shadow: 0 0 18px rgba(56, 189, 248, 0.95), inset 0 0 6px rgba(56, 189, 248, 0.4) !important;
        z-index: 10 !important;
    }
</style>
""", unsafe_allow_html=True)

# Cabeçalho da Aplicação e Seletor Superior de Modo
col_head, col_switch = st.columns([1.35, 1.65])
with col_head:
    st.markdown('<div class="main-header">🌿 SevField Desktop</div>', unsafe_allow_html=True)
    st.markdown('<div class="sub-header">Estação Integrada de Pós-Processamento e Análise Fitopatológica</div>', unsafe_allow_html=True)

with col_switch:
    st.markdown("<div style='margin-top: 6px;'></div>", unsafe_allow_html=True)
    app_mode = st.radio(
        "Selecione o Tipo de Dados / Modo de Trabalho:",
        options=[
            "📊 Valores de Severidade Visual (%)",
            "📷 Imagens para Análise (ArUco / Fotos)"
        ],
        horizontal=True,
        index=0,
        help="Alterne entre a estação de dados tabulares de campo (severidade digitada) e o pipeline de visão computacional (fotos com marcadores ArUco)."
    )

# ==============================================================================
# FUNÇÕES DE LIMPEZA E ISOLAMENTO DE PACOTES
# ==============================================================================
def clear_all_workspace_data():
    """Limpa completamente os arquivos de entrada, consolidação, retificação e resultados."""
    if RAW_ZIPS_DIR.exists():
        for item in RAW_ZIPS_DIR.iterdir():
            try:
                if item.is_file():
                    item.unlink()
                elif item.is_dir():
                    shutil.rmtree(item)
            except Exception:
                pass

    for f in ["metadata_master.csv", "croqui_ensaio.json", "compatibility_report.json"]:
        p = CONSOLIDATED_DIR / f
        if p.exists():
            try:
                p.unlink()
            except Exception:
                pass
    if IMAGES_DIR.exists():
        for item in IMAGES_DIR.iterdir():
            try:
                if item.is_file(): item.unlink()
                elif item.is_dir(): shutil.rmtree(item)
            except Exception: pass
    croquis_dir = CONSOLIDATED_DIR / "croquis"
    if croquis_dir.exists():
        for item in croquis_dir.iterdir():
            try:
                if item.is_file(): item.unlink()
            except Exception: pass

    if RECTIFIED_DIR.exists():
        for item in RECTIFIED_DIR.iterdir():
            try:
                if item.is_file(): item.unlink()
            except Exception: pass

    if MASKS_DIR.exists():
        for item in MASKS_DIR.iterdir():
            try:
                if item.is_file(): item.unlink()
            except Exception: pass

    if RESULTS_DIR.exists():
        for item in RESULTS_DIR.iterdir():
            try:
                if item.is_file(): item.unlink()
            except Exception: pass

    if REPORTS_DIR.exists():
        for item in REPORTS_DIR.iterdir():
            try:
                if item.is_file(): item.unlink()
            except Exception: pass

    for k in list(st.session_state.keys()):
        del st.session_state[k]

def isolate_single_package(keep_pkg_name: str):
    """Remove pacotes incompatíveis de 01_raw_zips, mantendo apenas o pacote do experimento escolhido."""
    stem = Path(keep_pkg_name).stem
    if RAW_ZIPS_DIR.exists():
        for item in RAW_ZIPS_DIR.iterdir():
            if item.name != keep_pkg_name and item.stem != stem:
                try:
                    if item.is_file():
                        item.unlink()
                    elif item.is_dir():
                        shutil.rmtree(item)
                except Exception:
                    pass
    try:
        import importlib
        ingest_mod = importlib.import_module("01_ingest_and_merge")
        importlib.reload(ingest_mod)
        ingest_mod.main()
    except Exception:
        os.system(f'python "{SCRIPTS_DIR}/01_ingest_and_merge.py"')

# ==============================================================================
# BARRA LATERAL: SELEÇÃO E IMPORTAÇÃO DE ARQUIVOS
# ==============================================================================
with st.sidebar:
    st.header("📥 Importação de Dados")
    st.markdown("Selecione os pacotes ou aponte para a pasta de dados do campo:")
    
    import_mode = st.radio(
        "Origem dos Arquivos:",
        ["Arrastar Arquivos (.zip)", "Indicar Pasta no Computador", "Pasta Padrão de Teste"],
        index=0
    )
    
    uploaded_files = None
    custom_folder = None
    selected_packages = []
    
    if import_mode == "Arrastar Arquivos (.zip)":
        uploaded_files = st.file_uploader(
            "Arraste um ou mais pacotes ZIP aqui:",
            type=["zip"],
            accept_multiple_files=True
        )
        if uploaded_files:
            st.success(f"{len(uploaded_files)} pacote(s) pronto(s) para carregar.")
            
    elif import_mode == "Indicar Pasta no Computador":
        custom_folder = st.text_input(
            "Caminho da Pasta:",
            value=str(BASE_DIR.parent / "fotos teste campo"),
            help="Cole aqui o caminho completo da pasta que contém os arquivos ZIP ou pastas de pacotes."
        )
        if custom_folder and Path(custom_folder).exists():
            src_p = Path(custom_folder)
            zips_found = list(src_p.glob("*.zip"))
            folders_found = []
            for sub in src_p.iterdir():
                if sub.is_dir() and sub.name not in ["__MACOSX"]:
                    has_meta = list(sub.glob("*metadata*.csv")) or (sub / "metadata.csv").exists()
                    has_croqui = list(sub.glob("*croqui*.json")) or (sub / "croqui_ensaio.json").exists()
                    has_imgs = (sub / "imagens").exists() or list(sub.glob("*.jpg"))
                    if has_meta or has_croqui or has_imgs:
                        folders_found.append(sub.name)
            
            is_self = (src_p / "metadata.csv").exists() or (src_p / "croqui_ensaio.json").exists()
            available_options = [zf.name for zf in zips_found] + folders_found
            if is_self and not available_options:
                available_options.append(src_p.name)
                
            if available_options:
                selected_packages = st.multiselect(
                    "📦 Pacotes/Pastas a Importar:",
                    available_options,
                    default=available_options,
                    help="Selecione apenas pacotes do mesmo experimento para permitir a avaliação conjunta."
                )
            else:
                st.warning("Nenhum pacote .zip ou pasta com dados encontrada neste diretório.")
        else:
            st.warning("Pasta não encontrada.")
            
    else:  # Pasta Padrão
        st.info("Usando o repositório padrão `data/01_raw_zips/`.")
        
    st.markdown("---")
    
    col_btn1, col_btn2 = st.columns([1, 1])
    with col_btn1:
        btn_import = st.button("🚀 Iniciar Importação", type="primary", use_container_width=True)
    with col_btn2:
        btn_clear = st.button("🗑️ Limpar Seleção", use_container_width=True, help="Exclui todos os arquivos da área de trabalho e zera a seleção.")
        
    if btn_clear:
        clear_all_workspace_data()
        st.toast("Área de trabalho e seleção limpas com sucesso!")
        time.sleep(0.5)
        st.rerun()
        
    if btn_import:
        with st.spinner("Processando e consolidando pacotes..."):
            count_imported = 0
            if uploaded_files:
                for uf in uploaded_files:
                    target_file = RAW_ZIPS_DIR / uf.name
                    with open(target_file, "wb") as f:
                        f.write(uf.getbuffer())
                    count_imported += 1
                st.toast(f"{count_imported} arquivo(s) carregados com sucesso!")
                
            elif custom_folder and Path(custom_folder).exists():
                src_p = Path(custom_folder)
                zips_to_copy = [zf for zf in src_p.glob("*.zip") if not selected_packages or zf.name in selected_packages]
                for zf in zips_to_copy:
                    target_file = RAW_ZIPS_DIR / zf.name
                    shutil.copy2(zf, target_file)
                    count_imported += 1
                    
                for sub in src_p.iterdir():
                    if sub.is_dir() and sub.name not in ["__MACOSX"] and (not selected_packages or sub.name in selected_packages):
                        has_meta = list(sub.glob("*metadata*.csv")) or (sub / "metadata.csv").exists()
                        has_croqui = list(sub.glob("*croqui*.json")) or (sub / "croqui_ensaio.json").exists()
                        has_imgs = (sub / "imagens").exists() or list(sub.glob("*.jpg"))
                        if has_meta or has_croqui or has_imgs:
                            target_sub = RAW_ZIPS_DIR / sub.name
                            if target_sub.exists():
                                shutil.rmtree(target_sub)
                            shutil.copytree(sub, target_sub)
                            count_imported += 1
                            
                if (src_p / "metadata.csv").exists() or (src_p / "croqui_ensaio.json").exists():
                    if not selected_packages or src_p.name in selected_packages:
                        target_self = RAW_ZIPS_DIR / src_p.name
                        if target_self.exists():
                            shutil.rmtree(target_self)
                        shutil.copytree(src_p, target_self)
                        count_imported += 1
                    
                st.toast(f"{count_imported} pacote(s)/pasta(s) sincronizados para o repositório!")
                
            try:
                import importlib
                ingest_mod = importlib.import_module("01_ingest_and_merge")
                importlib.reload(ingest_mod)
                ingest_mod.main()
                st.success("Importação e consolidação concluídas!")
                time.sleep(1)
                st.rerun()
            except Exception as e:
                ret = os.system(f'python "{SCRIPTS_DIR}/01_ingest_and_merge.py"')
                if ret == 0:
                    st.success("Importação concluída com sucesso!")
                    st.rerun()
                else:
                    st.error(f"Erro ao executar ingestão: {e}")

    st.markdown("---")
    st.subheader("📂 Diretórios do Sistema")
    folder_abs = str(DATA_DIR.resolve())
    if st.button("📁 Abrir Pasta de Dados", use_container_width=True):
        opened = False
        try:
            os.startfile(folder_abs)
            opened = True
        except Exception:
            try:
                import subprocess
                subprocess.Popen(f'explorer "{folder_abs}"', shell=True)
                opened = True
            except Exception:
                pass
        if opened:
            st.toast("Pasta aberta no Windows Explorer!")
        else:
            st.warning("Não foi possível abrir o Explorer diretamente.")
    st.caption(f"📍 `{folder_abs}`")

# ==============================================================================
# CARREGAMENTO DE DADOS DO METADATA MASTER & CROQUI
# ==============================================================================
master_csv_path = CONSOLIDATED_DIR / "metadata_master.csv"
master_df = None
if master_csv_path.exists():
    try:
        master_df = pd.read_csv(master_csv_path, sep=";")
    except Exception:
        pass

comp_report_path = CONSOLIDATED_DIR / "compatibility_report.json"
compatibility_report = None
if comp_report_path.exists():
    try:
        with open(comp_report_path, "r", encoding="utf-8") as f_crp:
            compatibility_report = json.load(f_crp)
    except Exception:
        pass

def load_croqui_data(croqui_path: Path):
    """Carrega dados de croqui estruturado a partir de um JSON."""
    c_dict = {}
    strat_levels = []
    strat_sublevels = []
    rows = 4
    cols = 9
    exp_id = 0
    exp_name = ""
    design = "DBC"
    trt_map = {}
    
    if croqui_path and croqui_path.exists():
        try:
            with open(croqui_path, "r", encoding="utf-8") as f:
                cr_data = json.load(f)
                exp_obj = cr_data.get("experiment", {})
                exp_id = exp_obj.get("id", cr_data.get("id", 0))
                exp_name = exp_obj.get("name", cr_data.get("name", "Experimento"))
                design = exp_obj.get("design", cr_data.get("design", "DBC"))
                rows = exp_obj.get("grid_rows", cr_data.get("grid_rows", 4))
                cols = exp_obj.get("grid_cols", cr_data.get("grid_cols", 9))
                
                for t in cr_data.get("treatments", []):
                    t_num = t.get("treatment_number", t.get("id"))
                    trt_map[t_num] = t.get("description", f"Tratamento {t_num}")
                    
                for p in cr_data.get("plots", []):
                    pos = p.get("pos")
                    if pos is not None:
                        t_num = p.get("treatment")
                        c_dict[pos] = {
                            "pos": pos,
                            "block": p.get("block", 1),
                            "treatment": t_num,
                            "treatment_name": p.get("treatmentName", trt_map.get(t_num, f"Tratamento {t_num}")),
                            "row": p.get("row", 1),
                            "col": p.get("col", 1)
                        }
                        
                strat = cr_data.get("stratification", {})
                if "levels_json" in strat:
                    try:
                        strat_levels = json.loads(strat["levels_json"])
                    except Exception:
                        pass
                if "hierarchy_json" in strat:
                    try:
                        hier = json.loads(strat["hierarchy_json"])
                        for h in hier:
                            if h.get("id") in ["lvl_2", "lvl_1"] and "items" in h:
                                if not strat_sublevels:
                                    strat_sublevels = h["items"]
                    except Exception:
                        pass
        except Exception as e:
            print(f"Erro ao carregar croqui: {e}")
            
    if not strat_levels:
        strat_levels = ["Baixeiro", "Médio", "Superior"]
    if not strat_sublevels:
        strat_sublevels = ["Folha 1", "Folha 2", "Folha 3"]
        
    tot = rows * cols
    for i in range(1, tot + 1):
        if i not in c_dict:
            r = ((i - 1) // cols) + 1
            c = ((i - 1) % cols) + 1
            c_dict[i] = {
                "pos": i,
                "block": r,
                "treatment": c,
                "treatment_name": f"Tratamento {c}",
                "row": r,
                "col": c
            }
            
    return {
        "dict": c_dict,
        "rows": rows,
        "cols": cols,
        "total": tot,
        "levels": strat_levels,
        "sublevels": strat_sublevels,
        "exp_id": exp_id,
        "exp_name": exp_name,
        "design": design,
        "trt_map": trt_map
    }

def find_leaf_match(df_plot, level, sublevel):
    """Encontra correspondência robusta para estrato + subamostra foliar."""
    if df_plot is None or len(df_plot) == 0:
        return None
    def norm(s):
        s = str(s).lower()
        for c, r in [("é", "e"), ("ê", "e"), ("á", "a"), ("ã", "a"), ("ó", "o"), ("í", "i"), ("ú", "u")]:
            s = s.replace(c, r)
        return s.strip()

    lvl_clean = norm(level)
    sub_clean = norm(sublevel)

    for _, row in df_plot.iterrows():
        r_lvl = norm(row.get("Estrato", ""))
        r_sub = norm(row.get("Subamostra", ""))
        r_name = norm(row.get("Nome_Arquivo", ""))
        r_path = norm(row.get("Caminho_Hierarquico", ""))

        lvl_match = (lvl_clean in r_lvl) or (r_lvl in lvl_clean) or (lvl_clean in r_path) or (lvl_clean in r_name)
        sub_match = (sub_clean in r_sub) or (r_sub in sub_clean) or (sub_clean in r_path) or (sub_clean in r_name)

        if lvl_match and sub_match:
            return row
    return None

# ==============================================================================
# DISPATCHER DE MODO: SEVERIDADE VISUAL vs FOTOS / ARUCO
# ==============================================================================
if app_mode == "📊 Valores de Severidade Visual (%)":
    vsa.render_visual_severity_dashboard(
        master_df=master_df,
        compatibility_report=compatibility_report,
        consolidated_dir=CONSOLIDATED_DIR,
        raw_zips_dir=RAW_ZIPS_DIR,
        croqui_loader=load_croqui_data
    )
    st.stop()

# ==============================================================================
# ABAS DA APLICAÇÃO (MODO IMAGENS / ARUCO / PLIMAN)
# ==============================================================================
tab1, tab2, tab3, tab4 = st.tabs([
    "📊 1. Ingestão & Croqui do Campo",
    "📐 2. Retificação ArUco (10 px/mm)",
    "🧪 3. Severidade pliman (R)",
    "📑 4. Relatórios e Auditoria"
])

# ------------------------------------------------------------------------------
# TAB 1: INGESTÃO E CROQUI EXPERIMENTAL
# ------------------------------------------------------------------------------
with tab1:
    if master_df is not None and len(master_df) > 0:
        # 1. Alerta e Tabela de Compatibilidade se houver divergência de croquis
        comp_packages = compatibility_report.get("pacotes", []) if compatibility_report else []
        allow_evaluation = compatibility_report.get("allow_evaluation", True) if compatibility_report else True
        has_divergence = compatibility_report and (compatibility_report.get("status") in ["CROQUIS_DIFERENTES", "BLOQUEADO_CROQUIS_DIFERENTES"])
        
        if has_divergence:
            divergencias_html = "".join([f"<li><b>{div}</b></li>" for div in compatibility_report.get("divergencias", [])])
            st.markdown(f"""
            <div style="background-color: #450A0A; border: 2px solid #EF4444; border-radius: 12px; padding: 20px 24px; margin-bottom: 22px;">
                <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 10px;">
                    <span style="font-size: 2.2rem;">⛔</span>
                    <div>
                        <h3 style="color: #FCA5A5; margin: 0; font-size: 1.35rem; font-weight: bold;">
                            AVALIAÇÃO BLOQUEADA: CROQUIS DIFERENTES DETECTADOS
                        </h3>
                        <span style="color: #FECACA; font-size: 0.92rem;">
                            <b>Regra Experimental:</b> Apenas croquis idênticos do mesmo experimento podem ser avaliados conjuntamente.
                        </span>
                    </div>
                </div>
                <p style="color: #FEE2E2; margin: 8px 0 12px 0; font-size: 0.95rem; line-height: 1.5;">
                    Foram importados pacotes pertencentes a ensaios distintos ou com grades/tratamentos divergentes. Para garantir o rigor estatístico e a integridade da fenotipagem, <b>não é permitido misturar experimentos</b>. As fases seguintes de retificação e pliman estão bloqueadas até a resolução.
                </p>
                <div style="background-color: #2A0808; border-radius: 8px; padding: 12px 16px; margin-bottom: 16px;">
                    <b style="color: #FCA5A5; font-size: 0.92rem;">Divergências Identificadas pelo Validador:</b>
                    <ul style="color: #F8FAFC; margin: 6px 0 0 0; padding-left: 20px; font-size: 0.9rem; line-height: 1.6;">
                        {divergencias_html}
                    </ul>
                </div>
            </div>
            """, unsafe_allow_html=True)
            
            # Tabela Comparativa de Pacotes
            comp_table_data = []
            for p in comp_packages:
                comp_table_data.append({
                    "Pacote de Origem": p.get("pacote_nome"),
                    "Ensaio (ID & Nome)": f"ID {p.get('exp_id')} — {p.get('exp_nome')}",
                    "Delineamento & Grade": f"{p.get('delineamento')} ({p.get('linhas')}x{p.get('colunas')} = {p.get('total_parcelas')} parcelas)",
                    "Qtd Tratamentos": f"{p.get('qtd_tratamentos')} trts",
                    "Estratificação Foliar": p.get("estratos_desc"),
                    "Fotos Coletadas": p.get("qtd_fotos"),
                    "Parcelas Amostradas": f"{len(p.get('parcelas_amostradas', []))} parcelas",
                    "Avaliadores": ", ".join(p.get("avaliadores", []))
                })
            st.markdown("##### 📋 Comparativo dos Pacotes Importados:")
            st.dataframe(pd.DataFrame(comp_table_data), use_container_width=True)
            
            # Painel de Resolução e Desbloqueio da Avaliação
            st.markdown("#### 🎯 Como Desbloquear a Avaliação:")
            st.write("Por regra agronômica, selecione qual experimento deseja manter ativo ou limpe a seleção de arquivos para recomeçar:")
            
            col_iso1, col_iso2 = st.columns([3, 2])
            with col_iso1:
                exp_options = {}
                for p in comp_packages:
                    lbl = f"Ensaio ID {p.get('exp_id')} ({p.get('exp_nome')}) — {p.get('linhas')}x{p.get('colunas')} ({p.get('total_parcelas')} parcelas) [{p.get('pacote_nome')}]"
                    exp_options[lbl] = p.get("pacote_nome")
                    
                selected_iso_label = st.selectbox(
                    "Selecione o experimento que deseja manter:",
                    list(exp_options.keys()),
                    help="Ao clicar no botão abaixo, os pacotes conflitantes serão removidos e o experimento selecionado será liberado para avaliação."
                )
                if st.button("⚡ Manter Apenas Este Experimento e Liberar Avaliação", type="primary", use_container_width=True):
                    isolate_single_package(exp_options[selected_iso_label])
                    st.toast("Experimento isolado com sucesso! Avaliação liberada.")
                    time.sleep(0.5)
                    st.rerun()
            with col_iso2:
                st.write("")
                st.write("")
                if st.button("🗑️ Limpar Toda a Seleção de Pacotes", use_container_width=True, help="Exclui todos os arquivos da área de trabalho para selecionar novos pacotes."):
                    clear_all_workspace_data()
                    st.toast("Seleção limpa com sucesso!")
                    time.sleep(0.5)
                    st.rerun()
            st.markdown("---")
            
        elif compatibility_report and compatibility_report.get("status") == "COMPATIVEL":
            st.markdown("""
            <div style="background-color: #064E3B; border: 1.5px solid #10B981; border-radius: 8px; padding: 12px 18px; margin-bottom: 20px; color: #ECFDF5; font-size: 0.95rem;">
                🟢 <b>CROQUIS IDÊNTICOS DETECTADOS:</b> Todos os pacotes pertencem ao mesmo experimento e possuem croqui compatível. <b>Avaliação autorizada!</b>
            </div>
            """, unsafe_allow_html=True)

        # 2. Seletor do Experimento / Pacote Ativo
        selected_pkg = None
        if len(comp_packages) > 1:
            col_sel1, col_sel2 = st.columns([3, 2])
            with col_sel1:
                pkg_options = [p["pacote_nome"] for p in comp_packages]
                selected_pkg = st.selectbox(
                    "🔎 Selecione o Experimento / Pacote para Visualizar no Croqui:",
                    pkg_options,
                    index=0,
                    help="O croqui abaixo se adaptará automaticamente às dimensões e estratificação deste pacote."
                )
            with col_sel2:
                sel_meta = next((p for p in comp_packages if p["pacote_nome"] == selected_pkg), None)
                if sel_meta:
                    st.info(f"**Ativo: ID {sel_meta.get('exp_id')} ({sel_meta.get('exp_nome')})** &bull; {sel_meta.get('delineamento')} {sel_meta.get('linhas')}x{sel_meta.get('colunas')} ({sel_meta.get('total_parcelas')} parcelas)")
        elif len(comp_packages) == 1:
            selected_pkg = comp_packages[0]["pacote_nome"]

        # Carrega dados filtrados e croqui correspondente ao pacote ativo
        if selected_pkg and "Pacote_Origem" in master_df.columns:
            active_df = master_df[master_df["Pacote_Origem"] == selected_pkg].copy()
            pkg_stem = Path(selected_pkg).stem
            croqui_candidate = CONSOLIDATED_DIR / "croquis" / f"{pkg_stem}_croqui.json"
            if not croqui_candidate.exists():
                croqui_candidate = CONSOLIDATED_DIR / "croqui_ensaio.json"
        else:
            active_df = master_df.copy()
            croqui_candidate = CONSOLIDATED_DIR / "croqui_ensaio.json"

        croqui_info = load_croqui_data(croqui_candidate)
        active_croqui_dict = croqui_info["dict"]
        grid_rows = croqui_info["rows"]
        grid_cols = croqui_info["cols"]
        total_plots = croqui_info["total"]
        stratification_levels = croqui_info["levels"]
        stratification_sublevels = croqui_info["sublevels"]
        planned_strata = [(lvl, sub) for lvl in stratification_levels for sub in stratification_sublevels]

        # Cards Métricos Dinâmicos
        m1, m2, m3, m4, m5 = st.columns(5)
        with m1:
            st.metric("Total de Fotos", len(active_df))
        with m2:
            num_av = active_df["Avaliador"].nunique() if "Avaliador" in active_df.columns else 1
            st.metric("Avaliadores", num_av)
        with m3:
            num_plots = active_df["Parcela"].nunique() if "Parcela" in active_df.columns else 0
            st.metric("Parcelas Coletadas", num_plots)
        with m4:
            num_blocks = active_df["Bloco"].nunique() if "Bloco" in active_df.columns else 0
            st.metric("Blocos Amostrados", num_blocks)
        with m5:
            coverage_pct = (num_plots / total_plots * 100) if total_plots > 0 else 0
            st.metric("Cobertura do Ensaio", f"{coverage_pct:.1f}%")
            
        st.markdown("---")
        
        # 3. Tabela Completa de Balanço por Avaliador
        st.subheader("👥 Balanço por Avaliador")
        if "Avaliador" in active_df.columns:
            def get_unique_sorted(series, prefix=""):
                vals = sorted(list(set(series.dropna().astype(int))))
                return ", ".join([f"{prefix}{v:02d}" for v in vals])
                
            av_summary = active_df.groupby("Avaliador").agg(
                Total_Fotos=("ID_Captura", "count"),
                Qtd_Parcelas=("Parcela", lambda x: len(set(x.dropna()))),
                Blocos_Cobertos=("Bloco", lambda x: get_unique_sorted(x, "B")),
                Parcelas_Amostradas=("Parcela", lambda x: get_unique_sorted(x, "P")),
                Estratos_Foliar=("Estrato", lambda x: ", ".join([f"{k}: {v}" for k, v in x.value_counts().items()])),
                Desfolha=("Desfolha_Ausente", lambda x: (x.astype(str).str.upper() == "SIM").sum() if "Desfolha_Ausente" in active_df.columns else 0),
                Reavaliacoes_DUP=("Status_Duplicacao", lambda x: (x.astype(str).str.contains("DUP", case=False, na=False)).sum() if "Status_Duplicacao" in active_df.columns else 0)
            ).reset_index()
            st.dataframe(av_summary, use_container_width=True)
            
        st.markdown("---")
        
        # 4. Croqui Experimental do Campo com Dimensões Dinâmicas
        grid_plots = np.arange(1, total_plots + 1).reshape((grid_rows, grid_cols))
        
        col_cr1, col_cr2 = st.columns([3, 1])
        with col_cr1:
            st.subheader(f"🗺️ Croqui Experimental do Campo ({croqui_info.get('design', 'DBC')}: {grid_rows} x {grid_cols} = {total_plots} Parcelas)")
            st.caption("Clique em qualquer parcela abaixo para inspecionar fotografias e estratos pendentes:")
        with col_cr2:
            croqui_text_lines = ["Linha\tColuna\tParcela\tTratamento\tFotos_Coletadas\tFotos_Planejadas\tStatus"]
            for r in range(grid_rows):
                for c in range(grid_cols):
                    p = int(grid_plots[r, c])
                    p_info = active_croqui_dict.get(p, {})
                    p_df = active_df[active_df["Parcela"] == p] if (active_df is not None and "Parcela" in active_df.columns) else pd.DataFrame()
                    n_col = len(p_df)
                    n_pln = len(planned_strata)
                    st_str = "COMPLETA" if n_col >= n_pln else ("PARCIAL" if n_col > 0 else "VAZIA")
                    croqui_text_lines.append(f"{r+1}\t{c+1}\tP{p:02d}\t{p_info.get('treatment_name', 'N/A')}\t{n_col}\t{n_pln}\t{st_str}")
            croqui_tsv = "\\n".join(croqui_text_lines)
            copy_html = f'''<button onclick="navigator.clipboard.writeText(`{croqui_tsv}`); this.innerText='✅ Croqui Copiado!';" style="background-color: #10B981; color: white; border: none; padding: 10px 18px; border-radius: 8px; font-weight: bold; cursor: pointer; width: 100%; margin-top: 10px; font-size: 0.95rem;">📋 Copiar Croqui</button>'''
            st.html(copy_html)
            
        # Barra de Legenda do Croqui
        leg_c1, leg_c2, leg_c3, leg_c4 = st.columns(4)
        with leg_c1:
            st.markdown('<div style="background-color: #064E3B; border: 1px solid #10B981; border-radius: 6px; padding: 6px 10px; text-align: center; color: #ECFDF5; font-size: 0.85rem;">🟢 <b>Todas Coletadas</b> (100% Concluída)</div>', unsafe_allow_html=True)
        with leg_c2:
            st.markdown('<div style="background-color: #334155; border: 1px solid #94A3B8; border-radius: 6px; padding: 6px 10px; text-align: center; color: #F8FAFC; font-size: 0.85rem;">⚪ <b>Parcial / Pendente</b> (Falta foto)</div>', unsafe_allow_html=True)
        with leg_c3:
            st.markdown('<div style="background-color: #450A0A; border: 1px solid #7F1D1D; border-radius: 6px; padding: 6px 10px; text-align: center; color: #FCA5A5; font-size: 0.85rem;">🔴 <b>Vazia</b> (Nenhuma foto coletada)</div>', unsafe_allow_html=True)
        with leg_c4:
            st.markdown('<div style="background-color: #0F172A; border: 2px solid #38BDF8; border-radius: 6px; padding: 6px 10px; text-align: center; color: #38BDF8; font-size: 0.85rem;">👉 <b>Borda Azul</b>: Selecionada Abaixo</div>', unsafe_allow_html=True)
            
        st.write("")
        
        # Validação da Parcela Selecionada para a grade ativa
        sampled_plots_list = sorted(list(set(active_df["Parcela"].dropna().astype(int)))) if (active_df is not None and "Parcela" in active_df.columns) else []
        if "selected_plot" not in st.session_state or st.session_state["selected_plot"] > total_plots or st.session_state["selected_plot"] < 1:
            if len(sampled_plots_list) > 0:
                st.session_state["selected_plot"] = sampled_plots_list[0]
            else:
                st.session_state["selected_plot"] = 1
                
        curr_selected = st.session_state["selected_plot"]
        
        # Injeção dinâmica de estilos no DOM principal via MutationObserver
        components.html("""
        <script>
        function applyCroquiStyles() {
            try {
                const doc = window.parent.document;
                const buttons = doc.querySelectorAll('div[data-testid="column"] button');
                buttons.forEach(btn => {
                    const txt = (btn.innerText || btn.textContent || "").trim();
                    if (!/P\\d{2}/.test(txt)) {
                        return;
                    }
                    
                    const isSelected = btn.getAttribute('kind') === 'primary' || 
                                       btn.getAttribute('data-testid') === 'stBaseButton-primary' || 
                                       (btn.className && btn.className.includes('primary')) ||
                                       txt.includes("👉");
                    
                    if (isSelected) {
                        btn.style.setProperty("border", "3px solid #38BDF8", "important");
                        btn.style.setProperty("outline", "2px solid #0284C7", "important");
                        btn.style.setProperty("box-shadow", "0 0 18px rgba(56, 189, 248, 0.95), inset 0 0 6px rgba(56, 189, 248, 0.4)", "important");
                        btn.style.setProperty("z-index", "10", "important");
                    } else {
                        btn.style.removeProperty("outline");
                        btn.style.removeProperty("box-shadow");
                        btn.style.removeProperty("z-index");
                    }
                    
                    if (txt.includes("🟢")) {
                        btn.style.setProperty("background", "linear-gradient(135deg, #065F46 0%, #047857 100%)", "important");
                        btn.style.setProperty("color", "#FFFFFF", "important");
                        if (!isSelected) btn.style.setProperty("border", "1.5px solid #10B981", "important");
                    } else if (txt.includes("⚪")) {
                        btn.style.setProperty("background", "linear-gradient(135deg, #334155 0%, #475569 100%)", "important");
                        btn.style.setProperty("color", "#F8FAFC", "important");
                        if (!isSelected) btn.style.setProperty("border", "1.5px solid #94A3B8", "important");
                    } else if (txt.includes("🔴")) {
                        btn.style.setProperty("background", "linear-gradient(135deg, #2A1215 0%, #450A0A 100%)", "important");
                        btn.style.setProperty("color", "#FCA5A5", "important");
                        if (!isSelected) btn.style.setProperty("border", "1.5px solid #7F1D1D", "important");
                    }
                });
            } catch(e) {}
        }
        
        applyCroquiStyles();
        const obs = new MutationObserver(applyCroquiStyles);
        obs.observe(window.parent.document.body, { childList: true, subtree: true });
        setInterval(applyCroquiStyles, 300);
        </script>
        """, height=0, width=0)
        
        # Grid Interativo Dinâmico de Botões Streamlit
        for r in range(grid_rows):
            btn_cols = st.columns(grid_cols)
            for c in range(grid_cols):
                plot_num = int(grid_plots[r, c])
                p_df = active_df[active_df["Parcela"] == plot_num] if (active_df is not None and "Parcela" in active_df.columns) else pd.DataFrame()
                n_col = len(p_df)
                n_pln = len(planned_strata)
                p_info = active_croqui_dict.get(plot_num, {})
                
                # Classificação de status
                if n_col >= n_pln:
                    emoji = "🟢"
                    desc = f"100% Coletada ({n_col}/{n_pln})"
                elif n_col > 0:
                    emoji = "⚪"
                    desc = f"Pendente ({n_col}/{n_pln})"
                else:
                    emoji = "🔴"
                    desc = f"Vazia (0/{n_pln})"
                    
                is_active = (plot_num == curr_selected)
                full_label = f"{emoji} P{plot_num:02d}"
                btn_type = "primary" if is_active else "secondary"
                
                with btn_cols[c]:
                    if st.button(
                        full_label,
                        key=f"plot_btn_{selected_pkg}_{plot_num}",
                        type=btn_type,
                        use_container_width=True,
                        help=f"Parcela P{plot_num:02d} | Bloco B0{p_info.get('block', 1)} | {p_info.get('treatment_name', '')} | Status: {desc}"
                    ):
                        st.session_state["selected_plot"] = plot_num
                        st.rerun()
                        
        st.markdown("---")
        
        # ======================================================================
        # PAINEL DE INSPEÇÃO DA PARCELA SELECIONADA
        # ======================================================================
        sel_plot = st.session_state["selected_plot"]
        sel_info = active_croqui_dict.get(sel_plot, {
            "pos": sel_plot, "block": 1, "treatment": 1, "treatment_name": f"Tratamento {sel_plot}", "row": 1, "col": 1
        })
        sel_df = active_df[active_df["Parcela"] == sel_plot] if (active_df is not None and "Parcela" in active_df.columns) else pd.DataFrame()
        n_coletadas = len(sel_df)
        n_planejadas = len(planned_strata)
        n_pendentes = max(0, n_planejadas - n_coletadas)
        
        # Badges de Status
        if n_coletadas >= n_planejadas:
            st_color = "#10B981"
            st_bg = "#064E3B"
            st_badge = f"🟢 100% CONCLUÍDA ({n_coletadas}/{n_planejadas} amostras)"
        elif n_coletadas > 0:
            st_color = "#94A3B8"
            st_bg = "#334155"
            st_badge = f"⚪ PARCIALMENTE COLETADA ({n_coletadas}/{n_planejadas} amostras | {n_pendentes} pendente(s))"
        else:
            st_color = "#EF4444"
            st_bg = "#450A0A"
            st_badge = f"🔴 SEM FOTOS COLETADAS (0/{n_planejadas} amostras)"
            
        # Card Superior com Metadados da Parcela
        st.html(f"""
        <div style="background-color: #161E2E; border: 1px solid #334155; border-radius: 12px; padding: 18px 22px; margin-bottom: 20px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                <div>
                    <h3 style="margin: 0; color: #F8FAFC; font-size: 1.45rem;">🔬 Auditoria da Parcela P{sel_plot:02d}</h3>
                    <p style="margin: 6px 0 0 0; color: #94A3B8; font-size: 0.95rem;">
                        <span style="color: #38BDF8; font-weight: bold;">{sel_info.get('treatment_name', 'N/A')}</span> (Tratamento {sel_info.get('treatment', 'N/A')}) &bull; 
                        <b>Bloco B0{sel_info.get('block', 1)}</b> &bull; 
                        Posição no Croqui: <b>Linha {sel_info.get('row', 1)}, Coluna {sel_info.get('col', 1)}</b>
                    </p>
                </div>
                <div style="background-color: {st_bg}; border: 1.5px solid {st_color}; color: white; padding: 8px 18px; border-radius: 20px; font-weight: bold; font-size: 0.92rem;">
                    {st_badge}
                </div>
            </div>
        </div>
        """)
        
        # 5. Auditoria Estruturada de Estratos Adaptativa
        st.markdown(f"#### 🌿 Estratificação Amostral da Parcela P{sel_plot:02d} (Amostras Coletadas vs. Pendentes)")
        st.caption(f"Visão detalhada por nível de amostragem ({', '.join(stratification_levels)}) detalhando cada amostra fotografada e ausente:")
        
        canopy_cols = st.columns(max(1, len(stratification_levels)))
        canopy_icons = ["🌱", "🌿", "🍃", "🌾", "🪴", "🌳"]
        
        for idx, lvl in enumerate(stratification_levels):
            with canopy_cols[idx]:
                icon = canopy_icons[idx % len(canopy_icons)]
                st.markdown(f"**{icon} {lvl}**")
                
                cards_html = []
                for sub in stratification_sublevels:
                    match_row = find_leaf_match(sel_df, lvl, sub)
                    
                    if match_row is not None:
                        # Folha Coletada
                        fname = match_row.get("Nome_Arquivo", "N/A")
                        av = match_row.get("Avaliador", "N/A")
                        tilt = match_row.get("Angulo_Inclinacao_Deg", "N/A")
                        aruco_qtd = match_row.get("Aruco_Qtd", 0)
                        
                        cards_html.append(f"""
                        <div style="background-color: #064E3B; border-left: 4px solid #10B981; border-radius: 6px; padding: 10px 12px; margin-bottom: 8px;">
                            <div style="display: flex; justify-content: space-between; align-items: center;">
                                <span style="font-weight: bold; color: #ECFDF5; font-size: 0.9rem;">✅ {sub}</span>
                                <span style="font-size: 0.72rem; background-color: #047857; color: white; padding: 2px 6px; border-radius: 4px;">COLETADA</span>
                            </div>
                            <div style="font-size: 0.74rem; color: #A7F3D0; margin-top: 4px; word-break: break-all; font-family: monospace;">📁 {fname}</div>
                            <div style="font-size: 0.72rem; color: #CBD5E1; margin-top: 3px;">
                                👤 <b>{av}</b> &bull; 📐 {tilt}° &bull; 🏷️ ArUco: {aruco_qtd} mk
                            </div>
                        </div>
                        """)
                    else:
                        # Folha Pendente / Não Coletada
                        cards_html.append(f"""
                        <div style="background-color: #1E293B; border-left: 4px solid #EF4444; border-radius: 6px; padding: 10px 12px; margin-bottom: 8px; opacity: 0.9;">
                            <div style="display: flex; justify-content: space-between; align-items: center;">
                                <span style="font-weight: bold; color: #FCA5A5; font-size: 0.9rem;">❌ {sub}</span>
                                <span style="font-size: 0.72rem; background-color: #7F1D1D; color: #FCA5A5; padding: 2px 6px; border-radius: 4px;">NÃO COLETADA</span>
                            </div>
                            <div style="font-size: 0.74rem; color: #94A3B8; margin-top: 4px;">
                                ⏳ Amostra ausente / pendente de captura em campo
                            </div>
                        </div>
                        """)
                        
                st.html("".join(cards_html))
                
        # 6. Tabela Técnica Completa dos Estratos
        with st.expander(f"📋 Ver Tabela Técnica Completa dos {len(planned_strata)} Estratos da Parcela P{sel_plot:02d}"):
            audit_rows = []
            for lvl, sub in planned_strata:
                m_row = find_leaf_match(sel_df, lvl, sub)
                if m_row is not None:
                    audit_rows.append({
                        "Estrato": lvl,
                        "Subamostra": sub,
                        "Status": "✅ COLETADA",
                        "Nome_Arquivo": m_row.get("Nome_Arquivo", ""),
                        "Avaliador": m_row.get("Avaliador", ""),
                        "Data_Hora": str(m_row.get("Data_Hora", "")),
                        "Aruco_Qtd": str(m_row.get("Aruco_Qtd", 0)),
                        "Inclinacao_Deg": f"{m_row.get('Angulo_Inclinacao_Deg', '')}°",
                        "Retificada": "SIM" if (RECTIFIED_DIR / f"rectified_{m_row.get('Nome_Arquivo', '')}").exists() else "NÃO"
                    })
                else:
                    audit_rows.append({
                        "Estrato": lvl,
                        "Subamostra": sub,
                        "Status": "❌ PENDENTE",
                        "Nome_Arquivo": "—",
                        "Avaliador": "—",
                        "Data_Hora": "—",
                        "Aruco_Qtd": "—",
                        "Inclinacao_Deg": "—",
                        "Retificada": "—"
                    })
            st.dataframe(pd.DataFrame(audit_rows), use_container_width=True)
            
    else:
        st.info("Nenhum dado importado ainda. Selecione os arquivos ou aponte a pasta na barra lateral e clique em **'Iniciar Importação'**.")

# ------------------------------------------------------------------------------
# TAB 2: RETIFICAÇÃO GEOMÉTRICA ARUCO (FASE 2)
# ------------------------------------------------------------------------------
with tab2:
    st.subheader("📐 Retificação Geométrica e Padronização Métrica ($10\\text{ px/mm}$)")
    st.write("Remove inclinações da câmera, calibra a escala métrica universal ($10\\text{ px/mm}$) e **isola a lâmina foliar eliminando os marcadores ArUco, dedos do avaliador e bordas da prancheta**.")
    
    rectified_images = sorted(list(RECTIFIED_DIR.glob("*.jpg")) + list(RECTIFIED_DIR.glob("*.png")))
    proc_settings_path = BASE_DIR / "config" / "processing_settings.json"
    
    # Carrega configurações atuais de retificação
    current_clean_mode = "isolate_leaf"
    if proc_settings_path.exists():
        try:
            with open(proc_settings_path, "r", encoding="utf-8") as f_proc:
                p_data = json.load(f_proc)
                current_clean_mode = p_data.get("rectification", {}).get("clean_mode", "isolate_leaf")
        except Exception:
            pass
            
    st.markdown("#### ✂️ Modo de Limpeza e Isolamento da Folha")
    st.caption("Escolha como os interferentes de campo (ArUcos e dedos do avaliador) serão tratados antes da fenotipagem:")
    
    clean_options = {
        "🌿 Isolamento da Lâmina Foliar (Remove Dedos, ArUcos e Fundo) [Recomendado]": "isolate_leaf",
        "🔲 Apenas Mascarar Marcadores ArUco (Fundo Branco nos Cantos)": "mask_aruco",
        "🤖 Modelo de IA Treinado (YOLO-Seg)": "ai_model",
        "📐 Prancheta Completa sem Mascaramento (Bruta)": "raw"
    }
    rev_clean_options = {v: k for k, v in clean_options.items()}
    default_label = rev_clean_options.get(current_clean_mode, list(clean_options.keys())[0])
    
    col_c1, col_c2 = st.columns([3, 2])
    with col_c1:
        sel_clean_label = st.selectbox(
            "Método de Tratamento de Interferentes:",
            list(clean_options.keys()),
            index=list(clean_options.keys()).index(default_label),
            key="sb_clean_mode"
        )
        selected_mode = clean_options[sel_clean_label]
        
        # Salva escolha no processing_settings.json se mudar
        if selected_mode != current_clean_mode and proc_settings_path.exists():
            try:
                with open(proc_settings_path, "r", encoding="utf-8") as f_proc:
                    p_data = json.load(f_proc)
                p_data.setdefault("rectification", {})["clean_mode"] = selected_mode
                with open(proc_settings_path, "w", encoding="utf-8") as f_proc:
                    json.dump(p_data, f_proc, indent=2, ensure_ascii=False)
            except Exception:
                pass
                
    with col_c2:
        ai_weights_path = BASE_DIR / "models" / "leaf_model.pt"
        if selected_mode == "ai_model":
            if ai_weights_path.exists():
                st.success("✅ Modelo YOLO-Seg ativo em `models/leaf_model.pt`!")
            else:
                st.info("ℹ️ Pesos `models/leaf_model.pt` ainda não encontrados. O sistema usará o **Isolador de Lâmina Foliar** até que o treinamento seja concluído.")
        elif selected_mode == "isolate_leaf":
            st.success("✅ **Modo Recomendado:** Remove ArUcos e dedos do avaliador via espaço de cor YCrCb/Croma foliar.")
        elif selected_mode == "mask_aruco":
            st.info("ℹ️ Os 4 cantos ArUco serão preenchidos com branco puro.")
        else:
            st.warning("⚠️ Os marcadores ArUco e dedos permanecerão na foto e podem interferir no pliman.")

    # Expander de Treinamento de IA
    with st.expander("🤖 Como Treinar um Modelo de Inteligência Artificial para Segmentação de Folhas (YOLOv8-Seg)", expanded=False):
        st.markdown("""
        ### Treinamento de Modelo Dedicado de IA (YOLOv8-Seg / YOLO11-Seg)
        Um modelo de inteligência artificial de segmentação de instância é a **solução definitiva** para ignorar completamente dedos, sombras, pranchetas e clips de fixação.
        
        #### 📋 Passo a Passo para Treinar com suas Próprias Fotos:
        1. **Anotação de Imagens:**
           - Selecione de 30 a 50 fotos retificadas do ensaio.
           - Utilize uma ferramenta gratuita de anotação de polígonos (ex.: [Roboflow](https://roboflow.com/) ou [AnyLabeling](https://github.com/vietanhdev/anylabeling) com suporte a Segment Anything).
           - Crie uma única classe: `folha` (ou `leaf`), contornando apenas a lâmina vegetal e passando por fora dos dedos do avaliador.
        2. **Exportar Dataset:**
           - Exporte no formato **YOLOv8 Segmentation** (gera as pastas `images/` e `labels/` com o arquivo `data.yaml`).
        3. **Executar o Treinamento no Computador:**
           - No terminal, execute o script pronto disponível no projeto:
             ```bash
             python scripts/train_leaf_model.py --data caminho/do/data.yaml --epochs 50 --imgsz 640
             ```
        4. **Ativação Automática:**
           - O script salvará os melhores pesos em `sevfield-processor/models/leaf_model.pt`.
           - Ao selecionar **'Modelo de IA Treinado (YOLO-Seg)'** acima, o SevField Desktop utilizará a rede neural automaticamente para todas as retificações!
        """)

    st.markdown("---")

    if not allow_evaluation:
        st.error("⛔ **Retificação Bloqueada:** Apenas croquis idênticos do mesmo experimento podem ser avaliados. Na Aba 1, resolva a divergência de croquis isolando um experimento ou use o botão 'Limpar Seleção' na barra lateral.")
        col_r1, col_r2 = st.columns([1, 3])
        with col_r1:
            btn_rectify = st.button("⚡ Executar Retificação ArUco & Isolamento", disabled=True, use_container_width=True)
    else:
        col_r1, col_r2 = st.columns([1, 3])
        with col_r1:
            btn_rectify = st.button("⚡ Executar Retificação ArUco & Isolamento", type="primary", use_container_width=True)
    
    if allow_evaluation and btn_rectify:
        progress_bar = st.progress(0)
        status_text = st.empty()
        status_text.text("Executando detecção ArUco, homografia métrica e isolamento da lâmina foliar...")
        
        py_bin = sys.executable
        r_script_p = SCRIPTS_DIR / "02_rectify_aruco.py"
        proc = subprocess.run([py_bin, str(r_script_p)], capture_output=True, text=True)
        progress_bar.progress(100)
        
        if proc.returncode == 0:
            st.success("Retificação e isolamento da lâmina foliar concluídos com sucesso!")
            time.sleep(1)
            st.rerun()
        else:
            st.error(f"Erro durante a retificação geométrica: {proc.stderr or proc.stdout}")
            
    st.markdown("---")
    
    if rectified_images:
        st.subheader("🔍 Inspeção Visual Comparativa (Antes vs. Depois)")
        st.caption("Selecione uma imagem para auditar a remoção dos marcadores ArUco, dedos e escala métrica:")
        
        # Mapeia nomes
        rect_map = {p.name: p for p in rectified_images}
        selected_rect_name = st.selectbox("Selecione a Imagem:", list(rect_map.keys()))
        
        orig_name = selected_rect_name.replace("rectified_", "")
        orig_path = IMAGES_DIR / orig_name
        rect_path = rect_map[selected_rect_name]
        
        col_v1, col_v2 = st.columns(2)
        with col_v1:
            st.markdown(f"**Foto Original Bruta:** `{orig_name}`")
            if orig_path.exists():
                st.image(str(orig_path), use_container_width=True)
            else:
                st.warning("Original não encontrada.")
                
        with col_v2:
            st.markdown(f"**Foto Retificada & Isolada ($10\\text{{ px/mm}}$):** `{selected_rect_name}`")
            st.image(str(rect_path), use_container_width=True)
            st.caption("✅ Perspectiva ortogonal a 90°. Marcadores ArUco e dedos removidos com sucesso.")
            
    else:
        st.info("Nenhuma imagem retificada ainda. Clique no botão acima para iniciar a retificação ArUco.")

# ------------------------------------------------------------------------------
# TAB 3: SEVERIDADE COM PLIMAN (FASE 3)
# ------------------------------------------------------------------------------
with tab3:
    st.subheader("🧪 Fenotipagem de Severidade com pliman (R)")
    st.write("Quantificação de severidade foliar com o motor R (`pliman`). Ajuste os índices espectrais, métodos de limiarização, filtros morfológicos e realize testes instantâneos de calibração.")

    # Carrega configurações do pliman no session_state
    if "pliman_settings" not in st.session_state:
        st.session_state["pliman_settings"] = pliman_params.load_pliman_settings()
    p_cfg = st.session_state["pliman_settings"]

    # Barra Superior de Status e Ações
    col_st1, col_st2, col_st3 = st.columns([2, 1, 1])
    with col_st1:
        st.markdown(f"**Fotos retificadas prontas:** `{len(rectified_images)}` foto(s) &bull; **Motor:** `pliman::measure_disease()`")
    with col_st2:
        if st.button("🔄 Restaurar Padrões SevField", use_container_width=True, help="Restaura B + GR + Otsu + 1.13"):
            st.session_state["pliman_settings"] = dict(pliman_params.DEFAULT_SETTINGS)
            pliman_params.save_pliman_settings(pliman_params.DEFAULT_SETTINGS)
            st.toast("Parâmetros redefinidos para os padrões SevField!")
            time.sleep(0.3)
            st.rerun()
    with col_st3:
        if st.button("💾 Salvar Parâmetros", use_container_width=True, help="Salva os parâmetros atuais como padrão"):
            pliman_params.save_pliman_settings(p_cfg)
            st.toast("Configurações salvas em config/pliman_settings.json!")

    st.markdown("---")

    # ==========================================================================
    # 1. SELEÇÃO DE ÍNDICES ESPECTRAIS (PLIMAN)
    # ==========================================================================
    st.markdown("#### 🌿 1. Índices Espectrais de Segmentação")
    
    col_filter, col_band_desc = st.columns([1, 2])
    with col_filter:
        band_filter = st.radio(
            "Filtrar por Família Espectral:",
            ["Todos (56 Índices)", "RGB", "CIELab", "HSB"],
            index=0,
            horizontal=True,
            key="pliman_band_filter",
            help="Filtra as opções de índices exibidas nas caixas de seleção abaixo."
        )
    
    band_key = "ALL" if "Todos" in band_filter else band_filter
    index_options = pliman_params.get_all_index_options(filter_band=band_key)
    
    # Mapeamentos para as caixas de seleção
    idx_keys = [opt[0] for opt in index_options]
    idx_labels = [opt[1] for opt in index_options]
    idx_eqs = {opt[0]: opt[2] for opt in index_options}
    idx_descs = {opt[0]: opt[3] for opt in index_options}
    
    col_idx1, col_idx2 = st.columns(2)
    
    with col_idx1:
        st.markdown("**Separar Folha do Fundo da Prancheta (`index_lb`):**")
        curr_lb = p_cfg.get("index_lb", "B")
        lb_idx = idx_keys.index(curr_lb) if curr_lb in idx_keys else 0
        
        sel_lb_label = st.selectbox(
            "Índice Folha vs. Fundo:",
            idx_labels,
            index=lb_idx,
            key="sb_index_lb",
            help="Índice que maximiza o contraste entre a folha e a prancheta de amostragem."
        )
        sel_lb_key = idx_keys[idx_labels.index(sel_lb_label)]
        p_cfg["index_lb"] = sel_lb_key
        
        # Card informativo da equação e objetivo
        eq_lb = idx_eqs.get(sel_lb_key, "")
        desc_lb = idx_descs.get(sel_lb_key, "Índice espectral pliman.")
        st.html(f"""
        <div style="background-color: #161E2E; border-left: 3px solid #10B981; border-radius: 6px; padding: 8px 12px; margin-top: 4px; margin-bottom: 10px;">
            <div style="font-size: 0.82rem; color: #10B981; font-weight: bold;">Fórmula: <code style="color: #6EE7B7; background: #064E3B; padding: 2px 5px; border-radius: 4px;">{eq_lb}</code></div>
            <div style="font-size: 0.76rem; color: #94A3B8; margin-top: 4px;">{desc_lb}</div>
        </div>
        """)
        
    with col_idx2:
        st.markdown("**Separar Lesão do Tecido Sadio (`index_dh`):**")
        curr_dh = p_cfg.get("index_dh", "GR")
        dh_idx = idx_keys.index(curr_dh) if curr_dh in idx_keys else 0
        
        sel_dh_label = st.selectbox(
            "Índice Lesão vs. Sadio:",
            idx_labels,
            index=dh_idx,
            key="sb_index_dh",
            help="Índice que detecta as pústulas, urédias ou manchas sintomáticas na lâmina foliar."
        )
        sel_dh_key = idx_keys[idx_labels.index(sel_dh_label)]
        p_cfg["index_dh"] = sel_dh_key
        
        # Card informativo da equação e objetivo
        eq_dh = idx_eqs.get(sel_dh_key, "")
        desc_dh = idx_descs.get(sel_dh_key, "Índice espectral pliman.")
        st.html(f"""
        <div style="background-color: #161E2E; border-left: 3px solid #EF4444; border-radius: 6px; padding: 8px 12px; margin-top: 4px; margin-bottom: 10px;">
            <div style="font-size: 0.82rem; color: #FCA5A5; font-weight: bold;">Fórmula: <code style="color: #FCA5A5; background: #450A0A; padding: 2px 5px; border-radius: 4px;">{eq_dh}</code></div>
            <div style="font-size: 0.76rem; color: #94A3B8; margin-top: 4px;">{desc_dh}</div>
        </div>
        """)

    # ==========================================================================
    # 2. LIMIARIZAÇÃO (THRESHOLDING) & SENSIBILIDADE
    # ==========================================================================
    st.markdown("#### 🎚️ 2. Métodos de Limiarização (Thresholding)")
    col_th1, col_th2 = st.columns(2)
    
    with col_th1:
        st.markdown("**Limiar Folha/Fundo (`threshold[1]`):**")
        th_lb_type_opts = ["Otsu (Automático Bimodal)", "adaptive (Adaptativo Local)", "Manual (Numérico)"]
        curr_lb_type = p_cfg.get("threshold_lb_type", "Otsu")
        type_idx1 = 0
        if "adaptive" in str(curr_lb_type).lower(): type_idx1 = 1
        elif "manual" in str(curr_lb_type).lower(): type_idx1 = 2
        
        sel_th_lb_type = st.selectbox("Método Fundo/Folha:", th_lb_type_opts, index=type_idx1, key="sb_th_lb_type")
        if "manual" in sel_th_lb_type.lower():
            p_cfg["threshold_lb_type"] = "Manual"
            p_cfg["threshold_lb_val"] = st.number_input(
                "Valor do Limiar Fundo/Folha:",
                value=float(p_cfg.get("threshold_lb_val", 0.5)),
                step=0.05,
                key="num_th_lb_val"
            )
        elif "adaptive" in sel_th_lb_type.lower():
            p_cfg["threshold_lb_type"] = "adaptive"
        else:
            p_cfg["threshold_lb_type"] = "Otsu"
            
        p_cfg["invert_lb"] = st.checkbox(
            "Inverter Polaridade Fundo/Folha",
            value=bool(p_cfg.get("invert_lb", False)),
            key="chk_invert_lb",
            help="Marque se a folha apresentar valor menor no índice do que o fundo."
        )
        
    with col_th2:
        st.markdown("**Limiar Sadio/Lesão (`threshold[2]`):**")
        th_dh_type_opts = ["Manual (Sensibilidade Numérica)", "Otsu (Automático Bimodal)", "adaptive (Adaptativo Local)"]
        curr_dh_type = p_cfg.get("threshold_dh_type", "Manual")
        type_idx2 = 0
        if "otsu" in str(curr_dh_type).lower(): type_idx2 = 1
        elif "adaptive" in str(curr_dh_type).lower(): type_idx2 = 2
        
        sel_th_dh_type = st.selectbox("Método Sadio/Lesão:", th_dh_type_opts, index=type_idx2, key="sb_th_dh_type")
        if "manual" in sel_th_dh_type.lower():
            p_cfg["threshold_dh_type"] = "Manual"
            val_col1, val_col2 = st.columns([3, 2])
            with val_col1:
                p_cfg["threshold_dh_val"] = st.slider(
                    "Limiar Numérico de Severidade:",
                    min_value=0.10,
                    max_value=3.50,
                    value=float(p_cfg.get("threshold_dh_val", 1.13)),
                    step=0.01,
                    key="slider_th_dh_val",
                    help="Valores menores detectam apenas lesões escuras; valores maiores capturam halos e manchas incipientes (Padrão SevField: 1.13)."
                )
            with val_col2:
                st.metric("Sensibilidade Ativa", f"{p_cfg['threshold_dh_val']:.2f}")
        elif "adaptive" in sel_th_dh_type.lower():
            p_cfg["threshold_dh_type"] = "adaptive"
        else:
            p_cfg["threshold_dh_type"] = "Otsu"
            
        p_cfg["invert_dh"] = st.checkbox(
            "Inverter Polaridade Sadio/Lesão",
            value=bool(p_cfg.get("invert_dh", False)),
            key="chk_invert_dh",
            help="Marque se os sintomas apresentarem valores maiores do índice que o tecido verde."
        )

    # ==========================================================================
    # 3. EXPANDERS PARA PARÂMETROS AVANÇADOS (FILTROS, WATERSHED E CORES)
    # ==========================================================================
    with st.expander("🧹 3. Filtros Morfológicos & Redução de Ruído (Limpeza de Artefatos)", expanded=False):
        f_col1, f_col2 = st.columns(2)
        with f_col1:
            st.markdown("**Filtros na Folha:**")
            p_cfg["opening_lb"] = st.slider("Abertura Morfológica da Folha (px):", 0, 30, int(p_cfg.get("opening_lb", 10)), key="sl_open_lb", help="Remove pequenas imperfeições e ruídos no contorno da folha.")
            p_cfg["closing_lb"] = st.slider("Fechamento Morfológico da Folha (px):", 0, 20, int(p_cfg.get("closing_lb", 0)), key="sl_close_lb", help="Fecha pequenos buracos isolados.")
            p_cfg["filter_lb"] = st.slider("Filtro Mediano Folha:", 0, 10, int(p_cfg.get("filter_lb", 0)), key="sl_filt_lb")
            p_cfg["fill_hull"] = st.checkbox("Preenchimento de Furos no Interior da Folha (fill_hull)", value=bool(p_cfg.get("fill_hull", True)), key="chk_fill_hull", help="Preenche orifícios causados por insetos ou sombras dentro da lâmina foliar.")
        with f_col2:
            st.markdown("**Filtros nas Lesões e Pústulas:**")
            p_cfg["opening_dh"] = st.slider("Abertura Morfológica da Lesão (px):", 0, 15, int(p_cfg.get("opening_dh", 0)), key="sl_open_dh", help="Elimina pontos isolados menores que o raio definido.")
            p_cfg["closing_dh"] = st.slider("Fechamento Morfológico da Lesão (px):", 0, 15, int(p_cfg.get("closing_dh", 0)), key="sl_close_dh")
            p_cfg["lower_noise"] = st.slider("Limiar Mínimo de Ruído (%):", 0.0, 3.0, float(p_cfg.get("lower_noise", 0.1)), step=0.05, key="sl_noise", help="Ignora manchas com área inferior a essa porcentagem da folha.")
            p_cfg["has_white_bg"] = st.checkbox("Prancheta de Fundo Branco Puro (has_white_bg)", value=bool(p_cfg.get("has_white_bg", False)), key="chk_white_bg")

    with st.expander("🔬 4. Segmentação Individual de Pústulas (Algoritmo Watershed)", expanded=False):
        w_col1, w_col2 = st.columns(2)
        with w_col1:
            p_cfg["watershed"] = st.checkbox(
                "Ativar Algoritmo Watershed",
                value=bool(p_cfg.get("watershed", False)),
                key="chk_watershed",
                help="Desagrupa pústulas e manchas sobrepostas em lesões individuais para contagem e análise morfométrica."
            )
        with w_col2:
            lesion_opts = ["small", "medium", "large"]
            curr_lsize = p_cfg.get("lesion_size", "medium")
            l_idx = lesion_opts.index(curr_lsize) if curr_lsize in lesion_opts else 1
            p_cfg["lesion_size"] = st.selectbox(
                "Porte Estimado das Lesões:",
                lesion_opts,
                index=l_idx,
                disabled=not p_cfg["watershed"],
                key="sb_lesion_size",
                help="Tamanho característico das lesões fitopatológicas (ex.: small para urédias de ferrugem, large para mancha-alvo)."
            )

    with st.expander("🎨 5. Estilo Visual das Máscaras e Contornos Exportados", expanded=False):
        c_col1, c_col2, c_col3 = st.columns(3)
        with c_col1:
            color_map = {
                "Vermelho (Padrão)": "red",
                "Branco": "white",
                "Amarelo": "yellow",
                "Ciano": "cyan",
                "Verde Esmeralda": "green",
                "Magenta": "magenta",
                "Azul Cobalto": "blue"
            }
            rev_color_map = {v: k for k, v in color_map.items()}
            curr_col_name = rev_color_map.get(p_cfg.get("contour_col", "red"), "Vermelho (Padrão)")
            sel_col_label = st.selectbox("Cor do Contorno das Lesões:", list(color_map.keys()), index=list(color_map.keys()).index(curr_col_name), key="sb_contour_col")
            p_cfg["contour_col"] = color_map[sel_col_label]
            
        with c_col2:
            p_cfg["contour_size"] = st.slider("Espessura do Traço do Contorno (px):", 1, 4, int(p_cfg.get("contour_size", 1)), key="sl_contour_size")
            p_cfg["show_contour"] = st.checkbox("Exibir Contorno na Máscara Salva", value=bool(p_cfg.get("show_contour", True)), key="chk_show_contour")
            
        with c_col3:
            bg_opts = {"Branco (#FFFFFF)": "white", "Preto (#000000)": "black"}
            rev_bg_map = {v: k for k, v in bg_opts.items()}
            curr_bg_name = rev_bg_map.get(p_cfg.get("col_background", "white"), "Branco (#FFFFFF)")
            sel_bg_label = st.selectbox("Cor de Fundo da Máscara:", list(bg_opts.keys()), index=list(bg_opts.keys()).index(curr_bg_name), key="sb_col_bg")
            p_cfg["col_background"] = bg_opts[sel_bg_label]

    # Salva sempre qualquer alteração no JSON
    pliman_params.save_pliman_settings(p_cfg)

    st.markdown("---")

    # ==========================================================================
    # 6. CALIBRAÇÃO RÁPIDA EM 1 IMAGEM (PRÉVIA INSTANTÂNEA)
    # ==========================================================================
    st.subheader("🎯 Calibração Rápida em 1 Imagem (Prévia Instantânea)")
    st.caption("Ajuste os parâmetros acima e teste nesta amostra antes de processar o ensaio completo:")
    
    if rectified_images:
        rect_names = [p.name for p in rectified_images]
        col_prev_sel, col_prev_act = st.columns([3, 1])
        with col_prev_sel:
            sel_preview_img = st.selectbox("Escolha uma foto retificada para testar:", rect_names, key="sb_preview_img")
        with col_prev_act:
            st.write("")
            btn_run_preview = st.button("🎯 Testar Parâmetros", type="secondary", use_container_width=True, help="Executa o teste rápido apenas nesta imagem em ~1.5s")

        if btn_run_preview:
            with st.spinner("Executando pliman na imagem selecionada..."):
                target_img_p = RECTIFIED_DIR / sel_preview_img
                target_mask_p = MASKS_DIR / f"preview_test_{target_img_p.stem}.jpg"
                r_exe = r"C:\Program Files\R\R-4.5.2\bin\Rscript.exe"
                preview_script = SCRIPTS_DIR / "preview_single_pliman.R"
                
                prev_res = pliman_params.run_single_preview(target_img_p, target_mask_p, r_exe, preview_script)
                st.session_state["last_preview_data"] = prev_res
                st.session_state["last_preview_img"] = str(target_img_p)
                st.session_state["last_preview_mask"] = str(target_mask_p)

        if "last_preview_data" in st.session_state and Path(st.session_state.get("last_preview_mask", "")).exists():
            prev_data = st.session_state["last_preview_data"]
            if prev_data.get("status") == "SUCCESS":
                p_c_img, p_c_mask = st.columns(2)
                with p_c_img:
                    st.markdown(f"**Entrada Retificada:** `{Path(st.session_state['last_preview_img']).name}`")
                    st.image(st.session_state["last_preview_img"], use_container_width=True)
                with p_c_mask:
                    st.markdown("**Máscara Gerada pelo pliman:**")
                    st.image(st.session_state["last_preview_mask"], use_container_width=True)
                    
                sev_p = prev_data.get("severity", 0.0)
                hlth_p = prev_data.get("healthy", 0.0)
                st.html(f"""
                <div style="display: flex; gap: 16px; margin-top: 10px; flex-wrap: wrap;">
                    <div style="background-color: #450A0A; border: 1.5px solid #EF4444; border-radius: 8px; padding: 10px 18px; text-align: center;">
                        <span style="font-size: 0.8rem; color: #FCA5A5; text-transform: uppercase;">Severidade Foliar</span>
                        <div style="font-size: 1.5rem; font-weight: bold; color: #FFFFFF;">{sev_p:.2f}%</div>
                    </div>
                    <div style="background-color: #064E3B; border: 1.5px solid #10B981; border-radius: 8px; padding: 10px 18px; text-align: center;">
                        <span style="font-size: 0.8rem; color: #A7F3D0; text-transform: uppercase;">Tecido Sadio</span>
                        <div style="font-size: 1.5rem; font-weight: bold; color: #FFFFFF;">{hlth_p:.2f}%</div>
                    </div>
                    <div style="background-color: #161E2E; border: 1.5px solid #334155; border-radius: 8px; padding: 10px 18px; display: flex; align-items: center;">
                        <span style="color: #94A3B8; font-size: 0.85rem;">Índices Ativos: <b>{p_cfg['index_lb']}</b> (Fundo) &bull; <b>{p_cfg['index_dh']}</b> (Lesão) &bull; Limiar: <b>{p_cfg['threshold_dh_val']}</b></span>
                    </div>
                </div>
                """)
            else:
                st.error(f"Erro na prévia rápida: {prev_data.get('message')}")
    else:
        st.info("Nenhuma imagem retificada disponível para teste. Conclua a Etapa 2 na Aba 'Retificação ArUco'.")

    st.markdown("---")

    # ==========================================================================
    # 7. EXECUÇÃO EM LOTE PARA TODAS AS IMAGENS DO ENSAIO
    # ==========================================================================
    st.subheader("🚀 Quantificação em Lote e Análise Estatística")
    col_batch1, col_batch2 = st.columns([1, 2])
    with col_batch1:
        if not allow_evaluation:
            st.error("⛔ **Fenotipagem Bloqueada:** Resolva a divergência de croquis na Aba 1 antes de executar.")
            btn_run_pliman = st.button("🔬 Executar Quantificação em Lote", disabled=True, use_container_width=True)
        else:
            btn_run_pliman = st.button("🔬 Executar Quantificação em Lote", type="primary", use_container_width=True, help="Aplica os índices e parâmetros configurados para todas as imagens retificadas")
            
        if allow_evaluation and btn_run_pliman:
            with st.spinner("Executando pliman em lote no R, calculando ANOVA e Teste de Tukey..."):
                pliman_params.save_pliman_settings(p_cfg)
                r_exe = r"C:\Program Files\R\R-4.5.2\bin\Rscript.exe"
                r_script = SCRIPTS_DIR / "03_pliman_severity.R"
                proc = subprocess.run([r_exe, str(r_script)], capture_output=True, text=True)
                if proc.returncode == 0:
                    st.success("Fenotipagem pliman e análise estatística geradas com sucesso!")
                    time.sleep(1)
                    st.rerun()
                else:
                    st.error(f"Erro ao executar script R do pliman: {proc.stderr or proc.stdout}")
                    
    with col_batch2:
        st.info(f"Ao clicar, o script executará a quantificação em todas as **{len(rectified_images)} fotos**, salvará as máscaras em `data/04_masks/`, rodará a ANOVA e o Teste de Tukey (p < 0.05) e atualizará o gráfico oficial.")

    st.markdown("---")
    
    # 1. Exibição do Gráfico Oficial (Molde do Usuário)
    grafico_png = OUTPUT_DIR / "grafico_severidade_tratamentos.png"
    tabela_xlsx = OUTPUT_DIR / "severidade_consolidada_pliman.xlsx"
    
    if grafico_png.exists():
        st.subheader("📊 Gráfico Oficial de Severidade por Tratamento (Eixo X)")
        st.caption("Padrão de publicação: dispersão de folhas (jitter), médias amostrais por tratamento, barra de erro padrão (SE) e agrupamento pelo teste de Tukey (p < 0.05) sob o tema theme_erw.")
        
        col_g1, col_g2 = st.columns([3, 1])
        with col_g1:
            st.image(str(grafico_png), use_container_width=True)
        with col_g2:
            st.markdown("#### 📥 Exportação")
            if tabela_xlsx.exists():
                with open(tabela_xlsx, "rb") as f_xl:
                    st.download_button(
                        label="📗 Baixar Tabela Excel (.xlsx)",
                        data=f_xl.read(),
                        file_name="severidade_consolidada_pliman.xlsx",
                        mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        use_container_width=True
                    )
            grafico_pdf = OUTPUT_DIR / "grafico_severidade_tratamentos.pdf"
            if grafico_pdf.exists():
                with open(grafico_pdf, "rb") as f_pdf:
                    st.download_button(
                        label="📄 Baixar Gráfico em Vetor (.pdf)",
                        data=f_pdf.read(),
                        file_name="grafico_severidade_tratamentos.pdf",
                        mime="application/pdf",
                        use_container_width=True
                    )

        # 2. Tabela de Médias por Tratamento
        tabela_csv = OUTPUT_DIR / "severidade_consolidada_pliman.csv"
        if tabela_csv.exists():
            try:
                df_res = pd.read_csv(tabela_csv, sep=";")
                # Converte coluna severidade de string com vírgula para float numérico
                df_res["severidade"] = pd.to_numeric(df_res["severidade"].astype(str).str.replace(",", "."), errors="coerce")
                st.subheader("📋 Resumo Estatístico por Tratamento")
                
                resumo_df = df_res.groupby("tratamento_label").agg(
                    Qtd_Folhas=("severidade", "count"),
                    Severidade_Media_Pct=("severidade", lambda x: f"{x.mean():.2f}%"),
                    Desvio_Padrao_Pct=("severidade", lambda x: f"{x.std():.2f}%" if pd.notna(x.std()) else "0.00%"),
                    Min_Pct=("severidade", lambda x: f"{x.min():.2f}%"),
                    Max_Pct=("severidade", lambda x: f"{x.max():.2f}%")
                ).reset_index()
                st.dataframe(resumo_df, use_container_width=True)
            except Exception as e:
                st.warning(f"Resumo estatístico: {e}")
            
            # 3. Inspeção das Máscaras de Segmentação (data/04_masks/)
            st.subheader("🔍 Auditoria Visual das Máscaras pliman")
            masks = sorted(list(MASKS_DIR.glob("*.jpg")) + list(MASKS_DIR.glob("*.png")))
            if masks:
                mask_map = {m.name: m for m in masks}
                sel_mask_name = st.selectbox("Selecione a Máscara para Auditar Contornos:", list(mask_map.keys()))
                
                col_m1, col_m2 = st.columns(2)
                with col_m1:
                    st.markdown("**Foto Retificada (Entrada):**")
                    rect_corr_path = RECTIFIED_DIR / sel_mask_name
                    if rect_corr_path.exists():
                        st.image(str(rect_corr_path), use_container_width=True)
                    else:
                        st.info("Visualização padrão.")
                with col_m2:
                    st.markdown("**Máscara Segmentada pliman (Contorno Vermelho):**")
                    st.image(str(mask_map[sel_mask_name]), use_container_width=True)
                    st.caption("Área avermelhada demarcada como lesão sintomática de ferrugem.")
    else:
        st.info("Nenhuma análise pliman executada ainda. Clique no botão acima para quantificar a severidade das imagens retificadas.")

# ------------------------------------------------------------------------------
# TAB 4: RELATÓRIOS E AUDITORIA
# ------------------------------------------------------------------------------
with tab4:
    st.subheader("📑 Relatórios de Observabilidade por Etapa")
    
    rep1_path = REPORTS_DIR / "01_relatorio_ingestao.md"
    rep2_path = REPORTS_DIR / "02_relatorio_retificacao.md"
    rep3_path = REPORTS_DIR / "03_relatorio_pliman.md"
    
    subtab1, subtab2, subtab3 = st.tabs([
        "Relatório 1: Ingestão",
        "Relatório 2: Retificação ArUco",
        "Relatório 3: Severidade pliman"
    ])
    
    with subtab1:
        if rep1_path.exists():
            st.markdown(rep1_path.read_text(encoding="utf-8"))
        else:
            st.info("Relatório de ingestão ainda não gerado.")
            
    with subtab2:
        if rep2_path.exists():
            st.markdown(rep2_path.read_text(encoding="utf-8"))
        else:
            st.info("Relatório de retificação ainda não gerado.")
            
    with subtab3:
        if rep3_path.exists():
            st.markdown(rep3_path.read_text(encoding="utf-8"))
        else:
            st.info("Relatório pliman ainda não gerado.")
