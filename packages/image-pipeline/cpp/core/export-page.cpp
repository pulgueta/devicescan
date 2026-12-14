#include "export-page.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

#include "codec.hpp"
#include "resize.hpp"

namespace pipeline {

ExportPageRun exportPage(const std::string& inputPath, const std::string& outputPath,
                         double maxWidth, double maxHeight, const std::string& format, double quality) {
  if (!std::isfinite(maxWidth) || !std::isfinite(maxHeight) || maxWidth < 1 || maxHeight < 1) {
    throw std::invalid_argument("Each export limit must be 1 pixel or more.");
  }
  if (!(quality >= 1 && quality <= 100) || quality != std::floor(quality)) {
    throw std::invalid_argument("The quality must be a whole number from 1 to 100.");
  }
  if (format != "jpeg" && format != "png") {
    throw std::invalid_argument("The export format must be jpeg or png.");
  }

  Image page = decodeImage(inputPath).image;
  double scale = std::min({1.0, std::floor(maxWidth) / page.width, std::floor(maxHeight) / page.height});
  if (scale < 1) {
    Size size{std::max(1, static_cast<int>(std::lround(page.width * scale))),
              std::max(1, static_cast<int>(std::lround(page.height * scale)))};
    page = downscale(page, size);
  }
  if (format == "png") return {page.width, page.height, encodePng(page, outputPath)};
  std::string jpeg = encodeJpeg(page, static_cast<int>(quality));
  writeFileAtomic(outputPath, jpeg);
  return {page.width, page.height, jpeg.size()};
}

}  // namespace pipeline
