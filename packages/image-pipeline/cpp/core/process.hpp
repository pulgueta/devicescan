#pragma once

#include <optional>
#include <string>

#include "choose-outline.hpp"
#include "detect.hpp"
#include "image.hpp"
#include "perspective.hpp"

namespace pipeline {

// The result of processPhoto. The times are in milliseconds.
struct PageRun {
  // Read the file, decode, downscale and turn upright. With no corners from the caller, this time
  // also includes the small copy of the photo for the detector.
  double decodeMs = 0;
  // The time of detectPage and of the segmenter. 0 when the caller gave the corners.
  double detectMs = 0;
  double perspectiveMs = 0;
  // The total filter time includes enhanceMs.
  double filterMs = 0;
  double enhanceMs = 0;
  double encodeMs = 0;
  // The filter in use. For Auto this is "colour" or "greyscale".
  std::string autoChoice;
  // Warnings for the crop before the filter.
  bool blurry = false;
  bool glare = false;
  // The size of the output page.
  Size page{};
  // The upright size of the source photo, and the size that the perspective step used.
  Size source{};
  Size working{};
  // The chosen outline (chooseOutline), or the result of detectPage with no segmenter. Empty when the
  // caller gave the corners.
  std::optional<Detection> detection;
};

// Decodes a JPEG or PNG photo one time (loadPhotoAndPreview), crops the page and corrects its
// perspective (cropPage), applies the filter (applyFilter), and writes the page to
// a JPEG file with `quality` (encodeJpeg).
// With `corners` (in the upright source photo), uses these corners and does not run the detector.
// With no corners, runs detectPage on a copy of the photo with a long edge of kDetectEdge or less,
// which has the pixels of loadPhoto(inputPath, kDetectEdge). With a `segmenter` (Apple Vision on
// iOS), also runs it on this copy and keeps the outline that chooseOutline chooses. Then uses the
// outline, or the full photo when there is no outline.
// Throws as loadPhoto, cropPage, applyFilter, encodeJpeg and the segmenter do.
PageRun processPhoto(const std::string& inputPath, const std::optional<Quad>& corners,
                     const std::string& outputPath, int quality, const std::string& filter = "colour",
                     double intensity = 1, bool removeShadows = false, const Segmenter& segmenter = nullptr);

}  // namespace pipeline
