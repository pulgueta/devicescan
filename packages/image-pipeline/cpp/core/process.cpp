#include "process.hpp"

#include <chrono>

#include "codec.hpp"
#include "filter.hpp"
#include "photo.hpp"
#include "quality.hpp"

namespace pipeline {

namespace {

using Clock = std::chrono::steady_clock;

// The milliseconds from `start` to now. Then sets `start` to now, for the next stage.
double millisecondsSince(Clock::time_point& start) {
  Clock::time_point end = Clock::now();
  double ms = std::chrono::duration<double, std::milli>(end - start).count();
  start = end;
  return ms;
}

}  // namespace

PageRun processPhoto(const std::string& inputPath, const std::optional<Quad>& corners,
                     const std::string& outputPath, int quality, const std::string& filter,
                     double intensity, bool removeShadows, const Segmenter& segmenter) {
  PageRun run;
  Clock::time_point time = Clock::now();
  Image page;
  {
    // The source photo is freed at the end of this block, before the page is enhanced.
    Photo photo;
    Quad quad;
    if (corners.has_value()) {
      photo = loadPhoto(inputPath);
      run.decodeMs = millisecondsSince(time);
      quad = *corners;
    } else {
      PhotoAndPreview both = loadPhotoAndPreview(inputPath, kDetectEdge);
      photo = std::move(both.photo);
      run.decodeMs = millisecondsSince(time);
      // The corners of detectPage(Photo) and of chooseOutline are in the upright source photo, as
      // cropPage needs. The segmenter gets the same small copy as the classic detector.
      Detection detection = detectPage(both.preview);
      if (segmenter) {
        detection = chooseOutline(detection, segmenter(both.preview.image), photo.source).detection;
      }
      run.detectMs = millisecondsSince(time);
      quad = detection.found ? detection.corners
                             : Quad{{0, 0},
                                    {static_cast<double>(photo.source.width), 0},
                                    {static_cast<double>(photo.source.width), static_cast<double>(photo.source.height)},
                                    {0, static_cast<double>(photo.source.height)}};
      run.detection = detection;
    }
    run.source = photo.source;
    run.working = {photo.image.width, photo.image.height};
    page = cropPage(photo, quad);
  }
  run.perspectiveMs = millisecondsSince(time);
  PageQuality warnings = pageQuality(page);
  run.blurry = warnings.blurry;
  run.glare = warnings.glare;
  time = Clock::now();
  FilterRun result = applyFilter(page, filter, intensity, removeShadows);
  run.filterMs = millisecondsSince(time);
  run.enhanceMs = result.enhanceMs;
  run.autoChoice = result.autoChoice;
  encodeJpeg(page, outputPath, quality);
  run.encodeMs = millisecondsSince(time);
  run.page = {page.width, page.height};
  return run;
}

}  // namespace pipeline
