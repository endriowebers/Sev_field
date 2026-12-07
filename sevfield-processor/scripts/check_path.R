
find_base_dir <- function() {
  cands <- c(
    file.path(getwd(), 'sevfield-processor'),
    getwd(),
    file.path(getwd(), '..', 'sevfield-processor')
  )
  for (c in cands) {
    if (dir.exists(file.path(c, 'data', '03_rectified'))) {
      return(normalizePath(c, winslash = '/'))
    }
  }
  return(normalizePath(file.path(getwd(), 'sevfield-processor'), winslash = '/'))
}
cat('base_dir is:', find_base_dir(), '
')
cat('getwd() is:', getwd(), '
')
