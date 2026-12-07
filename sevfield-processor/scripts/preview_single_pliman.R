# ==============================================================================
# SEVFIELD PROCESSOR — SCRIPT AUXILIAR: PRÉVIA RÁPIDA DE 1 IMAGEM COM PLIMAN
# ==============================================================================
# Executa pliman::measure_disease em uma única imagem para calibração rápida
# ==============================================================================

suppressPackageStartupMessages({
  library(pliman)
  library(jsonlite)
})

args <- commandArgs(trailingOnly = TRUE)
if (length(args) < 2) {
  cat("Uso: Rscript preview_single_pliman.R <caminho_imagem> <caminho_saida_mascara> [caminho_settings_json]\n")
  quit(status = 1)
}

img_path <- args[1]
output_mask_path <- args[2]
settings_path <- if (length(args) >= 3) args[3] else file.path(dirname(img_path), "..", "..", "config", "pliman_settings.json")

# Parâmetros padrão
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
  }, error = function(e) {
    # Mantém padrões
  })
}

# Constrói threshold
th_lb <- if (params$threshold_lb_type == "Manual") as.character(params$threshold_lb_val) else as.character(params$threshold_lb_type)
th_dh <- if (params$threshold_dh_type == "Manual") as.character(params$threshold_dh_val) else as.character(params$threshold_dh_type)

inv_vec <- c(isTRUE(params$invert_lb), isTRUE(params$invert_dh))
open_vec <- c(as.numeric(params$opening_lb), as.numeric(params$opening_dh))
close_vec <- c(as.numeric(params$closing_lb), as.numeric(params$closing_dh))
filter_vec <- c(as.numeric(params$filter_lb), as.numeric(params$filter_dh))

out_dir <- dirname(output_mask_path)
dir.create(out_dir, recursive = TRUE, showWarnings = FALSE)
target_base_name <- tools::file_path_sans_ext(basename(output_mask_path))

tryCatch({
  img_obj <- image_import(img_path)
  
  res <- measure_disease(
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
    name = target_base_name,
    prefix = "",
    save_image = TRUE,
    dir_processed = out_dir,
    verbose = FALSE
  )
  
  # Garante que o arquivo com o nome esperado existe
  expected_file <- file.path(out_dir, paste0(target_base_name, ".jpg"))
  if (file.exists(expected_file) && normalizePath(expected_file, winslash="/") != normalizePath(output_mask_path, winslash="/", mustWork=FALSE)) {
    file.copy(expected_file, output_mask_path, overwrite = TRUE)
  }
  
  sev <- round(as.numeric(res$severity$symptomatic[1]), 3)
  hlth <- round(as.numeric(res$severity$healthy[1]), 3)
  
  output_json <- list(
    status = "SUCCESS",
    severity = sev,
    healthy = hlth,
    mask_file = basename(output_mask_path)
  )
  cat("PREVIEW_RESULT_JSON\n")
  cat(jsonlite::toJSON(output_json, auto_unbox = TRUE))
  cat("\nPREVIEW_RESULT_END\n")
}, error = function(e) {
  err_json <- list(
    status = "ERROR",
    message = e$message
  )
  cat("PREVIEW_RESULT_JSON\n")
  cat(jsonlite::toJSON(err_json, auto_unbox = TRUE))
  cat("\nPREVIEW_RESULT_END\n")
})
