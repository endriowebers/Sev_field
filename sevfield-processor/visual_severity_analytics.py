"""
SevField Processor — Módulo de Análise e Pós-Tratamento de Severidade Visual
=============================================================================
Fornece funções analíticas avançadas para dados tabulares de severidade observada
a campo, consolidação multi-avaliador, estatística descritiva (ANOVA/Tukey),
heatmaps espaciais interativos e exportação para Excel e R.
"""

import io
import json
from pathlib import Path
from typing import Dict, List, Optional, Tuple, Any
import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils.dataframe import dataframe_to_rows


def extract_visual_metrics(df: pd.DataFrame, defoliation_treatment: str = "exclude") -> pd.DataFrame:
    """
    Higieniza e prepara os dados de severidade visual para análise estatística.
    Opções para desfolha:
      - 'exclude': Desfolhas são tratadas como tecido ausente (NaN no cálculo de severidade das folhas restantes)
      - 'assign_100': Desfolha atribuída como 100% de severidade (perda total da área foliar)
    """
    df_clean = df.copy()

    # Garante colunas mínimas
    if "Severidade_Visual_Pct" not in df_clean.columns:
        df_clean["Severidade_Visual_Pct"] = np.nan
    else:
        df_clean["Severidade_Visual_Pct"] = pd.to_numeric(df_clean["Severidade_Visual_Pct"], errors="coerce")

    # Identifica desfolha
    if "Desfolha_Ausente" in df_clean.columns:
        is_defol = df_clean["Desfolha_Ausente"].astype(str).str.upper().str.contains("SIM|TRUE|1")
    else:
        is_defol = df_clean["Nome_Arquivo"].astype(str).str.contains("DESFOLHA")
    df_clean["is_defoliated"] = is_defol

    # Severidade ajustada conforme critério fitopatológico
    if defoliation_treatment == "assign_100":
        df_clean["Severidade_Ajustada"] = np.where(is_defol, 100.0, df_clean["Severidade_Visual_Pct"])
    else:
        df_clean["Severidade_Ajustada"] = np.where(is_defol, np.nan, df_clean["Severidade_Visual_Pct"])

    return df_clean


def compute_treatment_summary(df_clean: pd.DataFrame) -> pd.DataFrame:
    """
    Calcula o sumário fitopatológico e estatístico descritivo por tratamento.
    """
    if df_clean is None or len(df_clean) == 0:
        return pd.DataFrame()

    results = []
    # Agrupa por Tratamento
    trt_cols = [c for c in ["Tratamento_Num"] if c in df_clean.columns]
    if not trt_cols:
        return pd.DataFrame()

    for trt_num, grp in df_clean.groupby("Tratamento_Num"):
        desc = grp["Tratamento_Desc"].dropna().iloc[0] if "Tratamento_Desc" in grp.columns and len(grp["Tratamento_Desc"].dropna()) > 0 else f"Tratamento {trt_num}"
        total_samples = len(grp)
        defol_count = int(grp["is_defoliated"].sum())
        pct_defol = (defol_count / total_samples * 100.0) if total_samples > 0 else 0.0

        # Amostras válidas (folhas verdes/com lesão avaliadas)
        valid_leaves = grp[~grp["is_defoliated"]]["Severidade_Visual_Pct"].dropna()
        n_eval = len(valid_leaves)

        media_folhas = valid_leaves.mean() if n_eval > 0 else 0.0
        desv_folhas = valid_leaves.std() if n_eval > 1 else 0.0
        erro_folhas = (desv_folhas / np.sqrt(n_eval)) if n_eval > 1 else 0.0
        cv_folhas = (desv_folhas / media_folhas * 100.0) if media_folhas > 0 else 0.0
        min_folhas = valid_leaves.min() if n_eval > 0 else 0.0
        max_folhas = valid_leaves.max() if n_eval > 0 else 0.0

        # Média integrando desfolha como 100%
        sev_with_100 = grp["Severidade_Visual_Pct"].fillna(100.0) if defol_count > 0 else valid_leaves
        media_total = sev_with_100.mean() if len(sev_with_100) > 0 else 0.0

        # Número de parcelas distintas avaliadas para este tratamento
        n_plots = grp["Parcela"].nunique() if "Parcela" in grp.columns else 1

        results.append({
            "Tratamento": trt_num,
            "Descrição": str(desc),
            "Nº Parcelas": n_plots,
            "Total Amostras": total_samples,
            "Folhas Avaliadas": n_eval,
            "Desfolhas": defol_count,
            "Desfolha (%)": round(pct_defol, 1),
            "Severidade Média (%)": round(media_folhas, 2),
            "Desvio Padrão": round(desv_folhas, 2),
            "Erro Padrão": round(erro_folhas, 2),
            "CV (%)": round(cv_folhas, 1),
            "Mín (%)": round(min_folhas, 1),
            "Máx (%)": round(max_folhas, 1),
            "Média com Desfolha=100%": round(media_total, 2)
        })

    res_df = pd.DataFrame(results)
    if not res_df.empty:
        res_df = res_df.sort_values(by="Tratamento").reset_index(drop=True)
    return res_df


def compute_plot_summary(df_clean: pd.DataFrame) -> pd.DataFrame:
    """
    Calcula a média e resumo de cada parcela individual do ensaio.
    """
    if df_clean is None or "Parcela" not in df_clean.columns:
        return pd.DataFrame()

    results = []
    for plot_num, grp in df_clean.groupby("Parcela"):
        bloco = grp["Bloco"].iloc[0] if "Bloco" in grp.columns else 1
        trt = grp["Tratamento_Num"].iloc[0] if "Tratamento_Num" in grp.columns else 1
        desc = grp["Tratamento_Desc"].dropna().iloc[0] if "Tratamento_Desc" in grp.columns and len(grp["Tratamento_Desc"].dropna()) > 0 else f"T{trt}"
        row_pos = grp["Linha_Croqui"].iloc[0] if "Linha_Croqui" in grp.columns else bloco
        col_pos = grp["Coluna_Croqui"].iloc[0] if "Coluna_Croqui" in grp.columns else trt

        evaluator = ", ".join(sorted(list(set(grp["Avaliador"].dropna().astype(str))))) if "Avaliador" in grp.columns else "N/A"
        tot_samples = len(grp)
        defol_cnt = int(grp["is_defoliated"].sum())
        valid_sev = grp[~grp["is_defoliated"]]["Severidade_Visual_Pct"].dropna()

        mean_sev = valid_sev.mean() if len(valid_sev) > 0 else 0.0
        min_sev = valid_sev.min() if len(valid_sev) > 0 else 0.0
        max_sev = valid_sev.max() if len(valid_sev) > 0 else 0.0

        results.append({
            "Parcela": int(plot_num),
            "Bloco": int(bloco),
            "Linha": int(row_pos),
            "Coluna": int(col_pos),
            "Tratamento": int(trt),
            "Descrição": str(desc),
            "Avaliador": evaluator,
            "Total Amostras": tot_samples,
            "Avaliadas": len(valid_sev),
            "Desfolhas": defol_cnt,
            "Severidade Média (%)": round(mean_sev, 2),
            "Mín (%)": round(min_sev, 1),
            "Máx (%)": round(max_sev, 1),
        })

    res_df = pd.DataFrame(results)
    if not res_df.empty:
        res_df = res_df.sort_values(by="Parcela").reset_index(drop=True)
    return res_df


def build_field_heatmap_croqui(plot_summary_df: pd.DataFrame, croqui_meta: dict) -> go.Figure:
    """
    Cria uma matriz de calor (Spatial Heatmap) interativa representando a grade de campo
    com gradiente contínuo de severidade, permitindo visualizar gradientes de infestação no talhão.
    """
    rows = croqui_meta.get("rows", 4)
    cols = croqui_meta.get("cols", 5)

    # Matrizes para o heatmap
    z_matrix = np.full((rows, cols), np.nan)
    text_matrix = np.empty((rows, cols), dtype=object)
    hover_matrix = np.empty((rows, cols), dtype=object)

    plot_map = {}
    if plot_summary_df is not None and not plot_summary_df.empty:
        for _, r in plot_summary_df.iterrows():
            plot_map[int(r["Parcela"])] = r

    c_dict = croqui_meta.get("dict", {})

    for r_idx in range(rows):
        row_num = r_idx + 1
        for c_idx in range(cols):
            col_num = c_idx + 1
            # Procura a parcela na posição da grade
            pos = None
            trt_num = col_num
            trt_desc = f"T{trt_num}"
            bloco_num = row_num

            # Tenta encontrar no croqui oficial
            for p_pos, p_info in c_dict.items():
                if p_info.get("row") == row_num and p_info.get("col") == col_num:
                    pos = p_pos
                    trt_num = p_info.get("treatment", trt_num)
                    trt_desc = p_info.get("treatment_name", trt_desc)
                    bloco_num = p_info.get("block", bloco_num)
                    break

            if pos is None:
                pos = (r_idx * cols) + col_num

            if pos in plot_map:
                p_data = plot_map[pos]
                sev = p_data["Severidade Média (%)"]
                z_matrix[r_idx, c_idx] = sev
                text_matrix[r_idx, c_idx] = (
                    f"<b>P{pos:02d}</b><br>"
                    f"<span style='font-size:13px; font-weight:bold;'>{sev:.1f}%</span><br>"
                    f"<span style='font-size:10px;'>T{trt_num} • {p_data['Avaliadas']} folh.</span>"
                )
                hover_matrix[r_idx, c_idx] = (
                    f"<b>Parcela #{pos:02d}</b> (Bloco {bloco_num})<br>"
                    f"<b>Tratamento {trt_num}:</b> {trt_desc}<br>"
                    f"<b>Severidade Média:</b> {sev:.2f}%<br>"
                    f"<b>Folhas Avaliadas:</b> {p_data['Avaliadas']}<br>"
                    f"<b>Desfolhas:</b> {p_data['Desfolhas']}<br>"
                    f"<b>Avaliador:</b> {p_data['Avaliador']}"
                )
            else:
                z_matrix[r_idx, c_idx] = np.nan
                text_matrix[r_idx, c_idx] = (
                    f"<b>P{pos:02d}</b><br>"
                    f"<span style='font-size:11px; color:#64748B;'>Pendente</span><br>"
                    f"<span style='font-size:10px; color:#94A3B8;'>T{trt_num}</span>"
                )
                hover_matrix[r_idx, c_idx] = (
                    f"<b>Parcela #{pos:02d}</b> (Bloco {bloco_num})<br>"
                    f"<b>Tratamento {trt_num}:</b> {trt_desc}<br>"
                    f"<i>Status: Pendente de Avaliação</i>"
                )

    # Cores fitopatológicas: Verde (0-5%) -> Amarelo (20%) -> Laranja (40%) -> Vermelho Vivo (70%+)
    colorscale = [
        [0.0, "#059669"],     # Sadio (Verde escuro)
        [0.15, "#10B981"],    # Leve (Verde esmeralda)
        [0.35, "#FBBF24"],    # Moderado (Amarelo)
        [0.60, "#F97316"],    # Severo (Laranja)
        [1.0, "#DC2626"]      # Extremo (Vermelho escuro)
    ]

    fig = go.Figure(
        data=go.Heatmap(
            z=z_matrix,
            text=text_matrix,
            texttemplate="%{text}",
            textfont={"size": 11, "family": "Inter, sans-serif"},
            hovertext=hover_matrix,
            hoverinfo="text",
            colorscale=colorscale,
            zmin=0,
            zmax=100,
            colorbar=dict(
                title=dict(text="Severidade (%)", font=dict(color="#FFF", size=12)),
                tickfont=dict(color="#FFF"),
                tickvals=[0, 20, 40, 60, 80, 100],
                ticktext=["0%", "20%", "40%", "60%", "80%", "100%"],
                len=0.9,
            ),
            showscale=True,
            xgap=6,
            ygap=6,
        )
    )

    y_labels = [f"Bloco {r}" for r in range(1, rows + 1)]
    x_labels = [f"Coluna {c}" for c in range(1, cols + 1)]

    fig.update_layout(
        title=dict(
            text="🗺️ Mapa Espacial de Severidade de Campo (Croqui Matricial)",
            font=dict(color="#10B981", size=17, family="Inter, sans-serif"),
        ),
        xaxis=dict(
            tickmode="array",
            tickvals=list(range(cols)),
            ticktext=x_labels,
            tickfont=dict(color="#94A3B8"),
            gridcolor="#1E293B",
            side="top",
        ),
        yaxis=dict(
            tickmode="array",
            tickvals=list(range(rows)),
            ticktext=y_labels,
            tickfont=dict(color="#94A3B8"),
            gridcolor="#1E293B",
            autorange="reversed",  # Linha 1 no topo
        ),
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        margin=dict(l=60, r=40, t=70, b=30),
        height=max(360, rows * 85),
    )

    return fig


def build_treatment_bar_chart(treatment_df: pd.DataFrame) -> go.Figure:
    """
    Gráfico de barras de alta resolução com médias de severidade e barras de erro padrão.
    """
    if treatment_df.empty:
        return go.Figure()

    df_plot = treatment_df.copy()
    df_plot["Rotulo"] = "T" + df_plot["Tratamento"].astype(str) + ": " + df_plot["Descrição"].str.slice(0, 22)

    fig = px.bar(
        df_plot,
        x="Rotulo",
        y="Severidade Média (%)",
        error_y="Erro Padrão",
        text="Severidade Média (%)",
        color="Severidade Média (%)",
        color_continuous_scale=[[0, "#10B981"], [0.4, "#F59E0B"], [1, "#EF4444"]],
        title="📈 Severidade Média por Tratamento (com Barra de Erro Padrão)",
    )

    fig.update_traces(
        texttemplate="%{text:.1f}%",
        textposition="outside",
        marker_line_color="#0F172A",
        marker_line_width=1.5,
    )

    fig.update_layout(
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="#111827",
        font=dict(color="#F8FAFC", family="Inter, sans-serif"),
        xaxis=dict(title="Tratamento Agronômico", tickangle=-30, gridcolor="#1E293B"),
        yaxis=dict(title="Severidade Foliar (%)", range=[0, min(100, max(10, df_plot["Severidade Média (%)"].max() * 1.35)), ], gridcolor="#1E293B"),
        coloraxis_showscale=False,
        height=420,
        margin=dict(l=40, r=20, t=50, b=90),
    )
    return fig


def build_stratum_comparison_chart(df_clean: pd.DataFrame) -> Optional[go.Figure]:
    """
    Compara a severidade por estrato foliar (ex: Baixeiro vs Médio vs Superior).
    """
    if "Estrato" not in df_clean.columns and "Caminho_Hierarquico" not in df_clean.columns:
        return None

    # Normaliza estrato
    df_s = df_clean.copy()
    if df_s["Estrato"].isna().all() and "Caminho_Hierarquico" in df_s.columns:
        def extract_strata(p):
            p = str(p)
            for target in ["Baixeiro", "Médio", "Superior", "Ponteiro"]:
                if target.lower() in p.lower():
                    return target
            return "Geral"
        df_s["Estrato_Norm"] = df_s["Caminho_Hierarquico"].apply(extract_strata)
    else:
        df_s["Estrato_Norm"] = df_s["Estrato"].fillna("Geral")

    valid = df_s[~df_s["is_defoliated"]].dropna(subset=["Severidade_Visual_Pct"])
    if valid.empty or valid["Estrato_Norm"].nunique() <= 1:
        return None

    grp = valid.groupby(["Tratamento_Num", "Estrato_Norm"])["Severidade_Visual_Pct"].mean().reset_index()
    grp["Tratamento"] = "T" + grp["Tratamento_Num"].astype(str)

    fig = px.bar(
        grp,
        x="Tratamento",
        y="Severidade_Visual_Pct",
        color="Estrato_Norm",
        barmode="group",
        title="🌿 Severidade por Estrato da Planta (Baixeiro vs Médio vs Superior)",
        color_discrete_sequence=["#059669", "#3B82F6", "#F59E0B", "#8B5CF6"],
    )

    fig.update_layout(
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="#111827",
        font=dict(color="#F8FAFC"),
        xaxis=dict(title="Tratamento", gridcolor="#1E293B"),
        yaxis=dict(title="Severidade (%)", gridcolor="#1E293B"),
        legend=dict(title="Estrato Foliar", bgcolor="#1E293B"),
        height=380,
    )
    return fig


def build_evaluator_audit_summary(df_clean: pd.DataFrame) -> Tuple[pd.DataFrame, Optional[go.Figure]]:
    """
    Audita o desempenho e cobertura de cada avaliador da equipe.
    """
    if "Avaliador" not in df_clean.columns:
        return pd.DataFrame(), None

    rows = []
    for av, grp in df_clean.groupby("Avaliador"):
        tot = len(grp)
        visual = (grp["Tipo_Avaliacao"] == "visual").sum() if "Tipo_Avaliacao" in grp.columns else tot
        photo = (grp["Tipo_Avaliacao"] == "photo").sum() if "Tipo_Avaliacao" in grp.columns else 0
        defol = int(grp["is_defoliated"].sum())
        plots = grp["Parcela"].nunique() if "Parcela" in grp.columns else 0

        valid_sev = grp[~grp["is_defoliated"]]["Severidade_Visual_Pct"].dropna()
        mean_sev = valid_sev.mean() if len(valid_sev) > 0 else 0.0

        rows.append({
            "Avaliador": av,
            "Total Amostras": tot,
            "Notas Visuais (%)": visual,
            "Fotos Físicas": photo,
            "Desfolhas": defol,
            "Parcelas Cobertas": plots,
            "Média Atribuída (%)": round(mean_sev, 2),
        })

    av_df = pd.DataFrame(rows)

    fig = None
    if len(av_df) > 1 and "Parcela" in df_clean.columns:
        # Gráfico comparativo de distribuição
        valid = df_clean[~df_clean["is_defoliated"]].dropna(subset=["Severidade_Visual_Pct"])
        if not valid.empty:
            fig = px.box(
                valid,
                x="Avaliador",
                y="Severidade_Visual_Pct",
                color="Avaliador",
                points="all",
                title="👥 Distribuição de Notas por Avaliador (Detecção de Viés)",
            )
            fig.update_layout(
                paper_bgcolor="rgba(0,0,0,0)",
                plot_bgcolor="#111827",
                font=dict(color="#FFF"),
                yaxis=dict(title="Severidade (%)", gridcolor="#1E293B"),
                xaxis=dict(gridcolor="#1E293B"),
                showlegend=False,
                height=350,
            )

    return av_df, fig


def generate_excel_workbook(df_master: pd.DataFrame, trt_summary: pd.DataFrame, plot_summary: pd.DataFrame) -> bytes:
    """
    Gera uma planilha Excel (.xlsx) profissional e formatada com abas separadas.
    """
    wb = Workbook()

    # Estilos Excel
    header_fill = PatternFill(start_color="10B981", end_color="10B981", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    data_font = Font(name="Calibri", size=11)
    center_align = Alignment(horizontal="center", vertical="center")
    thin_border = Border(
        left=Side(style='thin', color='D1D5DB'),
        right=Side(style='thin', color='D1D5DB'),
        top=Side(style='thin', color='D1D5DB'),
        bottom=Side(style='thin', color='D1D5DB')
    )

    # 1. ABA RESUMO TRATAMENTOS
    ws1 = wb.active
    ws1.title = "Resumo_Tratamentos"
    ws1.views.sheetView[0].showGridLines = True

    if not trt_summary.empty:
        for r in dataframe_to_rows(trt_summary, index=False, header=True):
            ws1.append(r)
        for col_idx in range(1, len(trt_summary.columns) + 1):
            cell = ws1.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = center_align

    # 2. ABA RESUMO PARCELAS
    ws2 = wb.create_sheet(title="Resumo_Parcelas")
    ws2.views.sheetView[0].showGridLines = True
    if not plot_summary.empty:
        for r in dataframe_to_rows(plot_summary, index=False, header=True):
            ws2.append(r)
        for col_idx in range(1, len(plot_summary.columns) + 1):
            cell = ws2.cell(row=1, column=col_idx)
            cell.fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
            cell.font = header_font
            cell.alignment = center_align

    # 3. ABA DADOS BRUTOS CONSOLIDADOS
    ws3 = wb.create_sheet(title="Dados_Brutos_Mestre")
    ws3.views.sheetView[0].showGridLines = True
    if df_master is not None and not df_master.empty:
        cols_export = [
            "ID_Captura", "Data_Hora", "Experimento", "Avaliador", "Cultura", "Alvo",
            "Bloco", "Tratamento_Num", "Tratamento_Desc", "Parcela", "Linha_Croqui", "Coluna_Croqui",
            "Estrato", "Subamostra", "Caminho_Hierarquico", "Severidade_Visual_Pct", "Tipo_Avaliacao",
            "Desfolha_Ausente", "Status_Duplicacao"
        ]
        available_cols = [c for c in cols_export if c in df_master.columns]
        sub_df = df_master[available_cols]

        for r in dataframe_to_rows(sub_df, index=False, header=True):
            ws3.append(r)
        for col_idx in range(1, len(sub_df.columns) + 1):
            cell = ws3.cell(row=1, column=col_idx)
            cell.fill = PatternFill(start_color="2563EB", end_color="2563EB", fill_type="solid")
            cell.font = header_font
            cell.alignment = center_align

    # Ajusta largura das colunas
    for sheet in [ws1, ws2, ws3]:
        for col in sheet.columns:
            max_len = 0
            col_letter = col[0].column_letter
            for cell in col:
                val = str(cell.value or "")
                if len(val) > max_len:
                    max_len = len(val)
            sheet.column_dimensions[col_letter].width = min(40, max(12, max_len + 3))

    stream = io.BytesIO()
    wb.save(stream)
    return stream.getvalue()


def generate_r_anova_script(experiment_name: str, design: str = "DBC") -> str:
    """
    Gera um script em R pronto para análise de variância (ANOVA) e teste de Tukey
    para o experimento, pronto para carregar o metadata_master.csv.
    """
    clean_exp = (experiment_name or "Ensaio").replace(" ", "_")
    return f"""# ==============================================================================
# SEVFIELD — SCRIPT DE ANÁLISE ESTATÍSTICA FITOPATOLÓGICA (R)
# Experimento: {clean_exp} | Delineamento: {design}
# ==============================================================================

# 1. Carregamento de Pacotes Agronômicos
if (!require("tidyverse")) install.packages("tidyverse")
if (!require("ExpDes.pt")) install.packages("ExpDes.pt")  # Pacote brasileiro para delineamentos
library(tidyverse)
library(ExpDes.pt)

# 2. Leitura da Base Mestre Consolidada do SevField
caminho_csv <- "metadata_master.csv"
dados <- read.csv2(caminho_csv, encoding = "UTF-8", stringsAsFactors = FALSE)

# Higienização de tipos
dados <- dados %>%
  mutate(
    Bloco = as.factor(Bloco),
    Tratamento = as.factor(Tratamento_Num),
    Severidade = as.numeric(as.character(Severidade_Visual_Pct))
  )

# Filtra amostras válidas (desconsidera desfolha ou atribui conforme protocolo)
dados_validos <- dados %>% filter(!is.na(Severidade))

# 3. Sumarização por Parcela (Média da Parcela)
dados_parcela <- dados_validos %>%
  group_by(Bloco, Parcela, Tratamento, Tratamento_Desc) %>%
  summarise(
    Severidade_Media = mean(Severidade, na_rm = TRUE),
    N_Folhas = n(),
    .groups = "drop"
  )

print("--- Resumo das Parcelas ---")
head(dados_parcela)

# 4. Análise de Variância (ANOVA) e Teste de Tukey
# Usando o pacote ExpDes.pt:
cat("\\n=======================================================\\n")
cat("RESULTADO DO TESTE DE TUKEY E ANOVA ({design})\\n")
cat("=======================================================\\n")

{
  "dbc(trat = dados_parcela$Tratamento, bloco = dados_parcela$Bloco, resp = dados_parcela$Severidade_Media, mcomp = 'tukey', sigT = 0.05)"
  if design.upper() == "DBC" else
  "dic(trat = dados_parcela$Tratamento, resp = dados_parcela$Severidade_Media, mcomp = 'tukey', sigT = 0.05)"
}

# 5. Gráfico de Médias com Intervalo de Confiança (ggplot2)
ggplot(dados_parcela, aes(x = Tratamento, y = Severidade_Media, fill = Tratamento)) +
  geom_boxplot(alpha = 0.4, outlier.shape = NA) +
  geom_jitter(width = 0.15, size = 2.5, alpha = 0.8) +
  labs(
    title = "Severidade Fitopatológica por Tratamento - {clean_exp}",
    subtitle = "Delineamento: {design} | Avaliações consolidadas pelo SevField",
    x = "Tratamento",
    y = "Severidade Média da Parcela (%)"
  ) +
  theme_minimal(base_size = 14) +
  theme(legend.position = "none")

# Salva gráfico
ggsave("grafico_severidade_tratamentos.png", width = 8, height = 5, dpi = 300)
cat("\\nScript concluído! Gráfico gerado em 'grafico_severidade_tratamentos.png'\\n")
"""


def render_visual_severity_dashboard(
    master_df: Optional[pd.DataFrame],
    compatibility_report: Optional[dict],
    consolidated_dir: Path,
    raw_zips_dir: Path,
    croqui_loader
):
    """
    Renderiza a interface gráfica completa do Modo de Severidade Visual (%) no Streamlit.
    """
    import streamlit as st
    import time
    import shutil

    st.markdown("### 📊 Estação de Análise de Severidade Visual (%)")
    st.markdown(
        "Consolidação estatística e espacial de notas fitopatológicas observadas a campo, "
        "com suporte a múltiplos avaliadores simultâneos, mapas de calor interativos, ANOVA e relatórios."
    )

    if master_df is None or len(master_df) == 0:
        st.warning("⚠️ Nenhum pacote de dados carregado na área de trabalho.")
        st.info("Utilize a barra lateral à esquerda para carregar arquivos ZIP exportados pelo celular/tablet ou indicar uma pasta com os dados.")

        sample_zip = Path(r"c:\Users\Usuario\Desktop\Apps\Sev_field\SevField\fotos teste campo\S26_Pacote_Completo- apenas valores de severidade.zip")
        if sample_zip.exists():
            if st.button("🧪 Carregar Pacote de Teste de Campo (S26 - Severidade)", type="primary"):
                shutil.copy2(sample_zip, raw_zips_dir / sample_zip.name)
                import importlib
                ingest_mod = importlib.import_module("01_ingest_and_merge")
                importlib.reload(ingest_mod)
                ingest_mod.main()
                st.toast("Pacote de teste carregado com sucesso!")
                time.sleep(0.5)
                st.rerun()
        return

    # Croqui info
    croqui_candidate = consolidated_dir / "croqui_ensaio.json"
    croqui_info = croqui_loader(croqui_candidate)

    # 1. Painel de Controle Superior
    c_ctrl1, c_ctrl2 = st.columns([2, 1.2])
    with c_ctrl1:
        defol_mode = st.radio(
            "Critério de Cálculo para Folhas Desfolhadas:",
            options=[
                "Excluir desfolhas do cálculo de severidade das folhas restantes",
                "Atribuir 100% de severidade para desfolhas (perda total de tecido)"
            ],
            index=0,
            horizontal=False,
            help="Em fitopatologia, desfolhas precoces podem ser computadas como 100% de severidade ou tratadas separadamente como perda de área foliar."
        )
        defol_key = "assign_100" if "100%" in defol_mode else "exclude"

    with c_ctrl2:
        # Filtro de pacotes se houver múltiplos
        if "Pacote_Origem" in master_df.columns and master_df["Pacote_Origem"].nunique() > 1:
            all_pkgs = ["Todos os Pacotes (Consolidado)"] + list(master_df["Pacote_Origem"].dropna().unique())
            sel_pkg = st.selectbox("📦 Filtrar por Pacote de Origem:", all_pkgs)
            if sel_pkg != "Todos os Pacotes (Consolidado)":
                working_df = master_df[master_df["Pacote_Origem"] == sel_pkg].copy()
            else:
                working_df = master_df.copy()
        else:
            working_df = master_df.copy()

    # Prepara métricas
    clean_df = extract_visual_metrics(working_df, defol_key)
    trt_summary = compute_treatment_summary(clean_df)
    plot_summary = compute_plot_summary(clean_df)

    # Cards Métricos Gerais
    m1, m2, m3, m4, m5, m6 = st.columns(6)
    with m1:
        st.metric("Total Parcelas", croqui_info.get("total", len(plot_summary)))
    with m2:
        evaluated_plots = plot_summary["Parcela"].nunique() if not plot_summary.empty else 0
        st.metric("Parcelas Cobertas", evaluated_plots)
    with m3:
        n_folhas = int((~clean_df["is_defoliated"]).sum())
        st.metric("Folhas Avaliadas", n_folhas)
    with m4:
        n_defol = int(clean_df["is_defoliated"].sum())
        st.metric("Desfolhas", n_defol)
    with m5:
        valid_sevs = clean_df[~clean_df["is_defoliated"]]["Severidade_Visual_Pct"].dropna()
        mean_all = valid_sevs.mean() if len(valid_sevs) > 0 else 0.0
        st.metric("Severidade Global", f"{mean_all:.1f}%")
    with m6:
        n_evaluators = clean_df["Avaliador"].nunique() if "Avaliador" in clean_df.columns else 1
        st.metric("Avaliadores", n_evaluators)

    st.markdown("---")

    # Abas do Modo Visual
    vtab1, vtab2, vtab3, vtab4 = st.tabs([
        "🗺️ 1. Croqui Espacial & Heatmap",
        "📈 2. Estatística & Tratamentos",
        "👥 3. Auditoria Multi-Avaliador",
        "💾 4. Central de Exportação (Excel & R)"
    ])

    # --------------------------------------------------------------------------
    # ABA 1: CROQUI & HEATMAP
    # --------------------------------------------------------------------------
    with vtab1:
        st.plotly_chart(build_field_heatmap_croqui(plot_summary, croqui_info), use_container_width=True)

        st.markdown("#### 🔍 Inspetor Detalhado de Parcela")
        if not plot_summary.empty:
            plot_list = sorted(list(plot_summary["Parcela"].unique()))
            selected_plot = st.selectbox(
                "Selecione uma Parcela para inspecionar:",
                plot_list,
                format_func=lambda p: f"Parcela #{p:02d} — Bloco {plot_summary.loc[plot_summary['Parcela'] == p, 'Bloco'].iloc[0]} (Tratamento {plot_summary.loc[plot_summary['Parcela'] == p, 'Tratamento'].iloc[0]}: {plot_summary.loc[plot_summary['Parcela'] == p, 'Descrição'].iloc[0]})"
            )

            p_data = clean_df[clean_df["Parcela"] == selected_plot].copy()
            if not p_data.empty:
                col_det1, col_det2, col_det3 = st.columns(3)
                p_summary_row = plot_summary[plot_summary["Parcela"] == selected_plot].iloc[0]
                with col_det1:
                    st.info(f"**Tratamento:** {p_summary_row['Tratamento']} ({p_summary_row['Descrição']})")
                with col_det2:
                    st.info(f"**Severidade Média da Parcela:** `{p_summary_row['Severidade Média (%)']:.1f}%`")
                with col_det3:
                    st.info(f"**Avaliador:** `{p_summary_row['Avaliador']}` | **Desfolhas:** `{p_summary_row['Desfolhas']}`")

                # Tabela das folhas da parcela
                cols_to_disp = [c for c in ["ID_Captura", "Caminho_Hierarquico", "Estrato", "Subamostra", "Severidade_Visual_Pct", "Desfolha_Ausente", "Data_Hora", "Avaliador"] if c in p_data.columns]
                st.dataframe(p_data[cols_to_disp], use_container_width=True, hide_index=True)
        else:
            st.info("Nenhuma parcela avaliada encontrada.")

    # --------------------------------------------------------------------------
    # ABA 2: ESTATÍSTICA & TRATAMENTOS
    # --------------------------------------------------------------------------
    with vtab2:
        st.markdown("#### 📊 Desempenho Fitopatológico por Tratamento")
        if not trt_summary.empty:
            st.plotly_chart(build_treatment_bar_chart(trt_summary), use_container_width=True)

            fig_strata = build_stratum_comparison_chart(clean_df)
            if fig_strata:
                st.plotly_chart(fig_strata, use_container_width=True)

            st.markdown("##### 📋 Tabela Resumo Fitopatológico Consolidada")
            st.dataframe(
                trt_summary.style.background_gradient(
                    subset=["Severidade Média (%)"],
                    cmap="YlOrRd",
                    vmin=0,
                    vmax=100
                ).format({
                    "Severidade Média (%)": "{:.2f}%",
                    "Desvio Padrão": "{:.2f}",
                    "Erro Padrão": "{:.2f}",
                    "CV (%)": "{:.1f}%",
                    "Desfolha (%)": "{:.1f}%",
                    "Mín (%)": "{:.1f}%",
                    "Máx (%)": "{:.1f}%",
                    "Média com Desfolha=100%": "{:.2f}%"
                }),
                use_container_width=True,
                hide_index=True
            )

            st.markdown("##### 📦 Médias por Parcela Individual")
            st.dataframe(
                plot_summary.style.background_gradient(
                    subset=["Severidade Média (%)"],
                    cmap="YlOrRd",
                    vmin=0,
                    vmax=100
                ).format({
                    "Severidade Média (%)": "{:.2f}%",
                    "Mín (%)": "{:.1f}%",
                    "Máx (%)": "{:.1f}%"
                }),
                use_container_width=True,
                hide_index=True
            )
        else:
            st.info("Nenhum dado numérico de severidade disponível para estatística.")

    # --------------------------------------------------------------------------
    # ABA 3: AUDITORIA MULTI-AVALIADOR
    # --------------------------------------------------------------------------
    with vtab3:
        st.markdown("#### 👥 Auditoria e Concordância da Equipe de Campo")
        st.markdown(
            "Quando múltiplos avaliadores operam simultaneamente com tablets/celulares diferentes, "
            "o SevField consolida todas as parcelas e audita a distribuição das notas atribuídas por cada profissional."
        )

        av_df, fig_av = build_evaluator_audit_summary(clean_df)
        if not av_df.empty:
            st.dataframe(av_df, use_container_width=True, hide_index=True)

            if fig_av:
                st.plotly_chart(fig_av, use_container_width=True)

            # Checagem de avaliações em duplicata / duplo-cego
            st.markdown("##### 🤝 Avaliações Cruzadas / Reprodutibilidade")
            plot_evaluators = clean_df.groupby("Parcela")["Avaliador"].nunique()
            shared_plots = plot_evaluators[plot_evaluators > 1].index.tolist()

            if shared_plots:
                st.success(f"Foram identificadas {len(shared_plots)} parcela(s) avaliadas por mais de um avaliador (avaliação cruzada): {shared_plots}")
                shared_df = clean_df[clean_df["Parcela"].isin(shared_plots)]
                p_comp = shared_df.groupby(["Parcela", "Avaliador"])["Severidade_Visual_Pct"].mean().unstack()
                st.dataframe(p_comp, use_container_width=True)
            else:
                st.info("As parcelas foram distribuídas de forma exclusiva entre os avaliadores (cada parcela avaliada por 1 único profissional), sem sobreposição.")
        else:
            st.info("Nenhum avaliador identificado.")

    # --------------------------------------------------------------------------
    # ABA 4: CENTRAL DE EXPORTAÇÃO (EXCEL & R)
    # --------------------------------------------------------------------------
    with vtab4:
        st.markdown("#### 💾 Exportação de Relatórios e Análise Estatística Pronta")
        st.markdown(
            "Baixe a base de dados consolidada já formatada para apresentação executiva em Excel, "
            "ou baixe o script em R pronto para rodar a Análise de Variância (ANOVA) e Teste de Tukey oficial."
        )

        col_d1, col_d2, col_d3 = st.columns(3)

        # 1. Excel Workbook
        with col_d1:
            excel_bytes = generate_excel_workbook(clean_df, trt_summary, plot_summary)
            exp_name = croqui_info.get("exp_name", "Ensaio")
            st.download_button(
                label="📥 Baixar Planilha Excel (.xlsx)",
                data=excel_bytes,
                file_name=f"SevField_{exp_name}_Consolidado_Estatistica.xlsx",
                mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                help="Planilha completa formatada com abas de Resumo de Tratamentos, Resumo de Parcelas e Dados Brutos.",
                use_container_width=True,
                type="primary"
            )

        # 2. CSV Mestre
        with col_d2:
            csv_buf = io.StringIO()
            clean_df.to_csv(csv_buf, sep=";", index=False, encoding="utf-8-sig")
            st.download_button(
                label="📄 Baixar Base CSV Mestre",
                data=csv_buf.getvalue(),
                file_name=f"SevField_{exp_name}_metadata_master.csv",
                mime="text/csv",
                use_container_width=True
            )

        # 3. Script em R
        with col_d3:
            r_code = generate_r_anova_script(croqui_info.get("exp_name", "Ensaio"), croqui_info.get("design", "DBC"))
            st.download_button(
                label="📊 Baixar Script em R (ANOVA + Tukey)",
                data=r_code,
                file_name=f"analise_estatistica_{exp_name}.R",
                mime="text/plain",
                use_container_width=True
            )

        st.markdown("---")
        st.markdown("##### 📜 Pré-visualização do Script R Gerado (ExpDes.pt / ANOVA)")
        st.code(r_code, language="r")
