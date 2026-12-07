
suppressPackageStartupMessages({
  library(pliman)
  library(tidyverse)
})

rect_dir <- 'c:/Users/Usuario/Desktop/Apps/Sev_field/SevField/sevfield-processor/data/03_rectified'
masks_dir <- 'c:/Users/Usuario/Desktop/Apps/Sev_field/SevField/sevfield-processor/data/04_masks'
dir.create(masks_dir, recursive = TRUE, showWarnings = FALSE)

img_file <- list.files(rect_dir, pattern = '^rectified_.*\\.jpg$', full.names = TRUE)[1]
cat('Testing measure_disease on:', basename(img_file), '
')

img <- image_import(img_file)
# Medir doenca com os parametros exatos do usuario
res <- measure_disease(
  img = img,
  index_lb = 'B',
  index_dh = 'GR',
  threshold = c('Otsu', '1.13'),
  contour_col = 'red',
  col_background = 'white',
  show_contour = FALSE,
  save_image = TRUE,
  dir_processed = masks_dir,
  verbose = FALSE
)

cat('Severity summary:
')
print(res)
