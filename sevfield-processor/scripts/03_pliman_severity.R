# ==============================================================================
# SEVFIELD PROCESSOR — SCRIPT 03: FENOTIPAGEM PLIMAN E GRÁFICO DE TRATAMENTOS
# ==============================================================================
# Autor: SevField Core Team (baseado no molde dos scripts do usuário)
# Função:
#   1. Quantifica severidade foliar com pliman::measure_disease() nas imagens retificadas
#   2. Salva máscaras de contorno em data/04_masks/
#   3. Faz o merge com metadata_master.csv (Bloco, Tratamento, Parcela, Estrato)
#   4. Executa ANOVA e Teste de Tukey (agricolae)
#   5. Gera o GRÁFICO EXPLORATÓRIO OFICIAL com Tratamento no Eixo X (molde theme_erw)
#   6. Exporta tabela Excel/CSV e Relatório 3 em Markdown
# ==============================================================================

suppressPackageStartupMessages({
  library(pliman)
  library(tidyverse)
  library(ggplot2)
  library(readxl)
  library(writexl)
  library(agricolae)
  library(jsonlite)
})

set.seed(123)

# ------------------------------------------------------------------------------
# 1. Definição de Diretórios
# ------------------------------------------------------------------------------
find_base_dir <- function() {
  cands <- c(
    file.path(getwd(), "sevfield-processor"),
    getwd(),
    file.path(getwd(), "..", "sevfield-processor")
  )
  for (c in cands) {
    if (dir.exists(file.path(c, "data", "03_rectified"))) {
      return(normalizePath(c, winslash = "/"))
    }
  }
  return(normalizePath(file.path(getwd(), "sevfield-processor"), winslash = "/"))
}
base_dir <- find_base_dir()

dir_rectified <- file.path(base_dir, "data", "03_rectified")
dir_masks <- file.path(base_dir, "data", "04_masks")
dir_output <- file.path(base_dir, "data", "05_output")
dir_reports <- file.path(base_dir, "reports")
master_csv_path <- file.path(base_dir, "data", "02_consolidated_raw", "metadata_master.csv")
settings_path <- file.path(base_dir, "config", "pliman_settings.json")

# Carrega parâmetros de configuração do usuário ou usa padrões recomendados SevField
params <- list(
  index_lb = "B",
  index_dh = "GR",
  threshold_lb_type = "Otsu",
  threshold_lb_val = 0.0,
  threshold_dh_type = "Manual",
  threshold_dh_val = 1.13,
  invert_lb = FALSE,
  invert_dh = FALSE,
  has_white_bg = FALSE,
  fill_hull = TRUE,
  opening_lb = 10,
  opening_dh = 0,
  closing_lb = 0,
  closing_dh = 0,
  filter_lb = 0,
  filter_dh = 0,
  lower_noise = 0.1,
  watershed = FALSE,
  lesion_size = "medium",
  show_contour = TRUE,
  contour_col = "red",
  contour_size = 1,
  col_background = "white"
)

if (file.exists(settings_path)) {
  tryCatch({
    user_cfg <- jsonlite::fromJSON(settings_path)
    for (k in names(user_cfg)) {
      params[[k]] <- user_cfg[[k]]
    }
    cat("[CONFIG] Parametros pliman carregados de:", settings_path, "\n")
  }, error = function(e) {
    cat("[AVISO] Falha ao carregar pliman_settings.json, usando padroes:", e$message, "\n")
  })
}

th_lb <- if (params$threshold_lb_type == "Manual") as.character(params$threshold_lb_val) else as.character(params$threshold_lb_type)
th_dh <- if (params$threshold_dh_type == "Manual") as.character(params$threshold_dh_val) else as.character(params$threshold_dh_type)
inv_vec <- c(isTRUE(params$invert_lb), isTRUE(params$invert_dh))
open_vec <- c(as.numeric(params$opening_lb), as.numeric(params$opening_dh))
close_vec <- c(as.numeric(params$closing_lb), as.numeric(params$closing_dh))
filter_vec <- c(as.numeric(params$filter_lb), as.numeric(params$filter_dh))

dir.create(dir_masks, recursive = TRUE, showWarnings = FALSE)
dir.create(dir_output, recursive = TRUE, showWarnings = FALSE)
dir.create(dir_reports, recursive = TRUE, showWarnings = FALSE)

cat("================================================================================\n")
cat("SEVFIELD PROCESSOR — ETAPA 3: FENOTIPAGEM PLIMAN E ANALISE EXPLORATORIA\n")
cat("================================================================================\n")

# ------------------------------------------------------------------------------
# 2. Tema Visual Padrão Científico do Usuário (theme_erw)
# ------------------------------------------------------------------------------
theme_erw <- theme_bw(base_size = 14) +
  theme(
    panel.grid.minor = element_blank(),
    panel.background = element_blank(),
    axis.line = element_line(color = "black", linewidth = 0.5),
    axis.ticks = element_line(color = "black"),
    axis.text = element_text(color = "black", face = "bold"),
    axis.title = element_text(color = "black", face = "bold"),
    legend.position = "bottom",
    legend.background = element_blank(),
    legend.key = element_blank(),
    strip.background = element_rect(fill = "white", color = "black", linewidth = 0.5),
    strip.text = element_text(color = "black", face = "bold")
  )

# ------------------------------------------------------------------------------
# 3. Identificação das Imagens Retificadas
# ------------------------------------------------------------------------------
img_files <- list.files(dir_rectified, pattern = "^rectified_.*\\.(jpg|jpeg|png)$", full.names = TRUE)

if (length(img_files) == 0) {
  stop("Nenhuma imagem retificada encontrada em: ", dir_rectified)
}

cat("Localizadas", length(img_files), "imagens retificadas para quantificacao.\n\n")

# ------------------------------------------------------------------------------
# 4. Quantificação em Lote com pliman::measure_disease
# ------------------------------------------------------------------------------
meta_df_lookup <- if (file.exists(master_csv_path)) tryCatch(read.csv2(master_csv_path, stringsAsFactors = FALSE), error = function(e) NULL) else NULL
lista_resultados <- list()

for (i in seq_along(img_files)) {
  caminho_img <- img_files[i]
  nome_arq <- basename(caminho_img)
  nome_orig <- sub("^rectified_", "", nome_arq)
  
  cat(sprintf("  [%d/%d] Processando: %s...\n", i, length(img_files), nome_arq))
  
  # Verifica se a amostra foi marcada como sem folha ou desfolha em campo
  is_no_leaf <- FALSE
  if (!is.null(meta_df_lookup)) {
    m_match <- meta_df_lookup[meta_df_lookup$Nome_Arquivo == nome_orig, ]
    if (nrow(m_match) > 0) {
      if (("tem_folha" %in% names(m_match) && m_match$tem_folha[1] == "NÃO") ||
          ("Desfolha" %in% names(m_match) && as.character(m_match$Desfolha[1]) %in% c("1", "true", "TRUE"))) {
        is_no_leaf <- TRUE
      }
    }
  }
  
  if (is_no_leaf) {
    cat("         -> [SEM FOLHA] Parcela desfolhada / prancheta sem lâmina -> Severidade: NA\n")
    lista_resultados[[i]] <- tibble(
      arquivo_retificado = nome_arq,
      arquivo_original = nome_orig,
      severidade = NA_real_,
      sadio_pct = NA_real_
    )
    next
  }
  
  tryCatch({
    img_obj <- image_import(caminho_img)
    
    target_base <- tools::file_path_sans_ext(nome_arq)
    res_med <- measure_disease(
      img = img_obj,
      index_lb = params$index_lb,
      index_dh = params$index_dh,
      threshold = c(th_lb, th_dh),
      invert = inv_vec,
      has_white_bg = isTRUE(params$has_white_bg),
      fill_hull = isTRUE(params$fill_hull),
      opening = open_vec,
      closing = close_vec,
      filter = filter_vec,
      lower_noise = as.numeric(params$lower_noise),
      watershed = isTRUE(params$watershed),
      lesion_size = as.character(params$lesion_size),
      contour_col = as.character(params$contour_col),
      contour_size = as.numeric(params$contour_size),
      col_background = as.character(params$col_background),
      show_contour = isTRUE(params$show_contour),
      name = target_base,
      prefix = "",
      save_image = TRUE,
      dir_processed = dir_masks,
      verbose = FALSE
    )
    
    sev_val <- round(as.numeric(res_med$severity$symptomatic[1]), 3)
    hlth_val <- round(as.numeric(res_med$severity$healthy[1]), 3)
    
    lista_resultados[[i]] <- tibble(
      arquivo_retificado = nome_arq,
      arquivo_original = nome_orig,
      severidade = sev_val,
      sadio_pct = hlth_val
    )
    cat(sprintf("         -> Severidade: %.2f%% | Sadio: %.2f%%\n", sev_val, hlth_val))
  }, error = function(e) {
    cat(sprintf("         [ERRO]: %s\n", e$message))
    lista_resultados[[i]] <- tibble(
      arquivo_retificado = nome_arq,
      arquivo_original = nome_orig,
      severidade = NA_real_,
      sadio_pct = NA_real_
    )
  })
}

df_pliman <- bind_rows(lista_resultados)

# ------------------------------------------------------------------------------
# 5. Cruzamento com Metadados do Ensaio (metadata_master.csv)
# ------------------------------------------------------------------------------
if (file.exists(master_csv_path)) {
  meta_df <- read.csv2(master_csv_path, stringsAsFactors = FALSE)
  # Seleciona apenas colunas de interesse para evitar sufixos .x/.y
  meta_cols <- setdiff(names(meta_df), c("arquivo_original", "arquivo_retificado", "status", "modo_retificacao", "marcadores_detectados"))
  df_consolidado <- df_pliman %>%
    left_join(meta_df %>% select(all_of(meta_cols)), by = c("arquivo_original" = "Nome_Arquivo"))
} else {
  df_consolidado <- df_pliman %>%
    mutate(
      Tratamento_Num = 1,
      Tratamento_Desc = "Tratamento 1",
      Bloco = 1,
      Parcela = 1,
      Estrato = "N/A"
    )
}

# Tratamento dos rótulos dos tratamentos
df_consolidado <- df_consolidado %>%
  mutate(
    tratamento_label = if_else(
      !is.na(Tratamento_Desc) & Tratamento_Desc != "",
      as.character(Tratamento_Desc),
      sprintf("Tratamento %s", Tratamento_Num)
    ),
    tratamento_label = factor(tratamento_label),
    Tratamento_Num = as.factor(Tratamento_Num)
  )

# Salvar planilha consolidada Excel e CSV
write_xlsx(df_consolidado, file.path(dir_output, "severidade_consolidada_pliman.xlsx"))
write.csv2(df_consolidado, file.path(dir_output, "severidade_consolidada_pliman.csv"), row.names = FALSE)
cat("\n[OK] Planilha consolidada gravada em:", file.path(dir_output, "severidade_consolidada_pliman.xlsx"), "\n")

# ------------------------------------------------------------------------------
# 6. Análise Estatística (ANOVA e Teste de Tukey)
# ------------------------------------------------------------------------------
# Verifica se há mais de 1 tratamento com dados válidos
n_trats <- n_distinct(df_consolidado$tratamento_label[!is.na(df_consolidado$severidade)])

tem_tukey <- FALSE
posicao_letras <- NULL

if (n_trats > 1 && nrow(df_consolidado %>% drop_na(severidade)) >= 3) {
  tryCatch({
    modelo <- lm(severidade ~ tratamento_label, data = df_consolidado)
    teste_tukey <- agricolae::HSD.test(modelo, "tratamento_label", group = TRUE)
    
    letras_df <- as.data.frame(teste_tukey$groups) %>%
      rownames_to_column("tratamento_label")
    
    posicao_letras <- df_consolidado %>%
      group_by(tratamento_label) %>%
      summarise(
        m = mean(severidade, na.rm = TRUE),
        erro_padrao = sd(severidade, na.rm = TRUE) / sqrt(n()),
        y_pos = (m + ifelse(is.na(erro_padrao), 0, erro_padrao)) + 1.5,
        .groups = "drop"
      ) %>%
      left_join(letras_df, by = "tratamento_label")
    
    tem_tukey <- TRUE
    cat("[OK] Teste de Tukey calculado com sucesso.\n")
  }, error = function(e) {
    cat("[AVISO] Nao foi possivel calcular Tukey: ", e$message, "\n")
  })
}

# ------------------------------------------------------------------------------
# 7. Gráfico Oficial Exploratório de Severidade (Molde do Usuário com Tratamento no Eixo X)
# ------------------------------------------------------------------------------
lim_y_sup <- max(c(df_consolidado$severidade, if(tem_tukey) posicao_letras$y_pos else 0), na.rm = TRUE) + 5
lim_y_sup <- max(lim_y_sup, 25)

p_exploratorio <- ggplot(df_consolidado, aes(x = tratamento_label, y = severidade)) +
  # 1. Pontos individuais com dispersão (jitter)
  geom_jitter(color = "#10B981", alpha = 0.5, width = 0.15, size = 2.8) +
  # 2. Barra de erro (Erro Padrão da Média)
  stat_summary(
    fun.data = mean_se,
    geom = "errorbar",
    width = 0.22,
    linewidth = 0.8,
    color = "#1E293B"
  ) +
  # 3. Ponto da média
  stat_summary(
    fun = mean,
    geom = "point",
    size = 3.8,
    color = "#0F172A",
    fill = "#10B981",
    shape = 21,
    stroke = 1.2
  )

# 4. Adiciona letras do Tukey se disponível
if (tem_tukey && !is.null(posicao_letras)) {
  p_exploratorio <- p_exploratorio +
    geom_text(
      data = posicao_letras,
      aes(x = tratamento_label, y = y_pos, label = groups),
      fontface = "bold",
      size = 4.5,
      color = "#0F172A",
      vjust = -0.3
    )
}

# 5. Rótulos, eixos e tema padrão theme_erw
p_exploratorio <- p_exploratorio +
  coord_cartesian(ylim = c(0, lim_y_sup)) +
  scale_y_continuous(breaks = seq(0, lim_y_sup, by = ifelse(lim_y_sup > 50, 10, 5))) +
  labs(
    title = "Severidade Foliar por Tratamento",
    subtitle = "Dispersão individual das folhas, médias amostrais, erro padrão e agrupamento estatístico",
    x = "Tratamento",
    y = "Severidade Foliar (%)"
  ) +
  theme_erw +
  theme(
    axis.text.x = element_text(angle = 0, hjust = 0.5, vjust = 1, size = 12),
    plot.title = element_text(face = "bold", size = 15, color = "#0F172A"),
    plot.subtitle = element_text(size = 11, color = "#475569")
  )

# Salvar gráficos em alta resolução PNG e PDF
caminho_grafico_png <- file.path(dir_output, "grafico_severidade_tratamentos.png")
caminho_grafico_pdf <- file.path(dir_output, "grafico_severidade_tratamentos.pdf")

ggsave(caminho_grafico_png, p_exploratorio, width = 8, height = 5.5, dpi = 300)
ggsave(caminho_grafico_pdf, p_exploratorio, width = 8, height = 5.5)
cat("[OK] Grafico oficial salvo em:", caminho_grafico_png, "\n")

# ------------------------------------------------------------------------------
# 8. Geração do Relatório 3 em Markdown
# ------------------------------------------------------------------------------
report_md_path <- file.path(dir_reports, "03_relatorio_pliman.md")
now_str <- format(Sys.time(), "%d/%m/%Y às %H:%M:%S")

# Resumo por tratamento
resumo_trat <- df_consolidado %>%
  group_by(tratamento_label) %>%
  summarise(
    n_amostras = n(),
    sev_media = mean(severidade, na.rm = TRUE),
    sev_sd = sd(severidade, na.rm = TRUE),
    sev_min = min(severidade, na.rm = TRUE),
    sev_max = max(severidade, na.rm = TRUE),
    .groups = "drop"
  )

if (tem_tukey && !is.null(posicao_letras)) {
  resumo_trat <- resumo_trat %>%
    left_join(posicao_letras %>% select(tratamento_label, Grupo_Tukey = groups), by = "tratamento_label")
}

linhas_relatorio <- c(
  "# 📄 Relatório 3: Fenotipagem de Severidade pliman",
  "",
  sprintf("> **Gerado em:** %s  ", now_str),
  "> **Pipeline:** SevField Processor — Etapa 3  ",
  "> **Motor Analítico:** Pacote R `pliman` (Algoritmo de segmentação espectral com índices de cor)",
  "",
  "### Parâmetros de Análise Utilizados:",
  sprintf("- **Índice Folha/Fundo (`index_lb`):** `%s` (Limiar: `%s`, Inverter: `%s`)", params$index_lb, th_lb, params$invert_lb),
  sprintf("- **Índice Lesão/Sadio (`index_dh`):** `%s` (Limiar: `%s`, Inverter: `%s`)", params$index_dh, th_dh, params$invert_dh),
  sprintf("- **Filtros Morfológicos:** Abertura: `[%s, %s]`, Fechamento: `[%s, %s]`, Filtro Mediano: `[%s, %s]`, Ruído: `%s`", params$opening_lb, params$opening_dh, params$closing_lb, params$closing_dh, params$filter_lb, params$filter_dh, params$lower_noise),
  sprintf("- **Preenchimento de Furos (`fill_hull`):** `%s` | **Fundo Branco:** `%s`", params$fill_hull, params$has_white_bg),
  sprintf("- **Watershed:** `%s` (Porte: `%s`) | **Contorno:** `%s` (Cor: `%s`, Tamanho: `%s`)", params$watershed, params$lesion_size, params$show_contour, params$contour_col, params$contour_size),
  "",
  "---",
  "",
  "## 1. Síntese Geral de Severidade",
  "",
  sprintf("- **Total de Imagens Processadas:** %d", nrow(df_consolidado)),
  sprintf("- **Severidade Média Global:** %.2f%% (Desvio Padrão: %.2f%%)", mean(df_consolidado$severidade, na.rm=TRUE), sd(df_consolidado$severidade, na.rm=TRUE)),
  sprintf("- **Amplitude de Severidade:** %.2f%% a %.2f%%", min(df_consolidado$severidade, na.rm=TRUE), max(df_consolidado$severidade, na.rm=TRUE)),
  "- **Máscaras de Contorno:** Gravadas em `data/04_masks/` com delimitação das lesões em vermelho",
  "",
  "### Resumo Estatístico por Tratamento (Eixo X):",
  "",
  "| Tratamento | Qtd Folhas | Severidade Média (%) | Desvio Padrão (%) | Mínimo (%) | Máximo (%) | Grupo Tukey |",
  "| :--- | :---: | :---: | :---: | :---: | :---: | :---: |"
)

for (k in seq_len(nrow(resumo_trat))) {
  r <- resumo_trat[k, ]
  grp <- if ("Grupo_Tukey" %in% names(r)) as.character(r$Grupo_Tukey) else "–"
  linhas_relatorio <- c(linhas_relatorio, sprintf(
    "| **%s** | %d | **%.2f%%** | %.2f%% | %.2f%% | %.2f%% | **%s** |",
    r$tratamento_label, r$n_amostras, r$sev_media, ifelse(is.na(r$sev_sd), 0, r$sev_sd), r$sev_min, r$sev_max, grp
  ))
}

linhas_relatorio <- c(
  linhas_relatorio,
  "",
  "---",
  "",
  "## 2. Gráfico Oficial de Visualização dos Resultados",
  "",
  "O gráfico foi gerado seguindo rigorosamente a estrutura metodológica do usuário:",
  "- **Eixo X:** Tratamentos Experimentais",
  "- **Eixo Y:** Severidade Foliar (%)",
  "- **Camadas:** Dispersão individual (jitter) + Ponto da Média + Barra de Erro Padrão + Letras de Tukey",
  "- **Tema:** `theme_erw` (padrão publicação preto e branco, sem grades menores espúrias)",
  "",
  "Arquivo salvo em: `data/05_output/grafico_severidade_tratamentos.png`",
  "",
  "---",
  "",
  "## 3. Tabela Detalhada por Amostra",
  "",
  "| Imagem Retificada | Tratamento | Bloco | Parcela | Estrato | Severidade (%) |",
  "| :--- | :--- | :---: | :---: | :--- | :---: |"
)

for (m in seq_len(nrow(df_consolidado))) {
  row <- df_consolidado[m, ]
  linhas_relatorio <- c(linhas_relatorio, sprintf(
    "| `%s` | %s | B%02d | P%02d | %s | **%.2f%%** |",
    row$arquivo_retificado, row$tratamento_label,
    as.integer(row$Bloco), as.integer(row$Parcela),
    row$Estrato, row$severidade
  ))
}

writeLines(linhas_relatorio, report_md_path, useBytes = TRUE)
cat("\n>>> [RELATORIO 3 CONCLUIDO] Gravado em:", report_md_path, "\n")
cat("================================================================================\n")
