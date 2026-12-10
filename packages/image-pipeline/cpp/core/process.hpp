#pragma once

#include <optional>
#include <string>

#include "detect.hpp"
#include "image.hpp"
#include "perspective.hpp"

namespace pipeline {

// The result of processPhoto. The times are in milliseconds.
struct PageRun {
  // Read the file, decode, downscale and turn upright. With no corners from the caller, this time
  // also includes the small copy of the photo for the detector.
  double decodeMs = 0;
  // The time of detectPage. 0 when the caller gave the corners.
  double detectMs = 0;
  double perspectiveMs = 0;
  double enhanceMs = 0;
  double encodeMs = 0;
  // The size of the output page.
  Size page{};
  // The upright size of the source photo, and the size that the perspective step used.
  Size source{};
  Size working{};
  // The result of the detector. Empty when the caller gave the corners.
  std::optional<Detection> detection;
};

// Decodes a JPEG or PNG photo one time (loadPhotoAndPreview), crops the page and corrects its
// perspective (cropPage), makes the paper white and the text dark (enhance), and writes the page to
// a JPEG file with `quality` (encodeJpeg).
// With `corners` (in the upright source photo), uses these corners and does not run the detector.
// With no corners, runs detectPage on a copy of the photo with a long edge of kDetectEdge or less,
// which has the pixels of loadPhoto(inputPath, kDetectEdge). Then uses the outline that it found,
// or the full photo when it found no outline.
// Throws as loadPhoto, cropPage and encodeJpeg do.
PageRun processPhoto(const std::string& inputPath, const std::optional<Quad>& corners,
                     const std::string& outputPath, int quality);

}  // namespace pipeline
