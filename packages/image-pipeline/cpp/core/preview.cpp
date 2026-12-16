#include "preview.hpp"

#include <chrono>
#include <stdexcept>

#include "codec.hpp"
#include "filter.hpp"
#include "photo.hpp"
#include "resize.hpp"

namespace pipeline {
namespace {

using Clock = std::chrono::steady_clock;

double millisecondsSince(Clock::time_point& start) {
  auto end = Clock::now();
  double ms = std::chrono::duration<double, std::milli>(end - start).count();
  start = end;
  return ms;
}

}  // namespace

PreviewBaseRun preparePreview(const std::string& inputPath, const Quad& corners,
                              const std::string& outputPath, double maxEdge) {
  if (!(maxEdge >= 1)) throw std::invalid_argument("The preview edge must be 1 pixel or more.");
  auto time = Clock::now();
  PreviewBaseRun run{};
  Image page;
  {
    Photo photo = loadPhoto(inputPath);
    run.decodeMs = millisecondsSince(time);
    page = cropPage(photo, corners);
  }
  Size size = fitSize({page.width, page.height}, kMaxPixels, maxEdge);
  if (size.width != page.width || size.height != page.height) page = downscale(page, size);
  run.width = page.width;
  run.height = page.height;
  run.perspectiveMs = millisecondsSince(time);
  encodeJpeg(page, outputPath, 95);
  run.encodeMs = millisecondsSince(time);
  return run;
}

PreviewFilterRun previewFilter(const std::string& basePath, const std::string& outputPath,
                               const std::string& filter, double intensity, bool removeShadows) {
  auto time = Clock::now();
  Image page = decodeImage(basePath).image;
  double decodeMs = millisecondsSince(time);
  FilterRun result = applyFilter(page, filter, intensity, removeShadows);
  double filterMs = millisecondsSince(time);
  encodeJpeg(page, outputPath, 85);
  return {page.width, page.height, decodeMs, filterMs, millisecondsSince(time), result.autoChoice};
}

}  // namespace pipeline
