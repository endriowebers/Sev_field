
suppressPackageStartupMessages({
  library(pliman)
  library(tidyverse)
})

rect_dir <- 'c:/Users/Usuario/Desktop/Apps/Sev_field/SevField/sevfield-processor/data/03_rectified'
imgs <- list.files(rect_dir, pattern = '^rectified_.*\\.jpg$', full.names = TRUE)
cat('Found', length(imgs), 'rectified images.
')
if (length(imgs) > 0) {
  img1 <- image_import(imgs[1])
  cat('Dims:', dim(img1), '
')
}
