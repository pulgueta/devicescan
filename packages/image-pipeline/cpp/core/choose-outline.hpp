#pragma once

#include <functional>

#include "detect.hpp"
#include "image.hpp"
#include "perspective.hpp"

namespace pipeline {

// The minimum confidence of a document segmentation outline (Apple Vision on iOS). A weaker outline
// is not used: the still photo then uses the classic detector, and a camera frame shows no outline.
// The same value for frames and photos. Chosen on the test set with Vision on macOS (refer to
// ARCHITECTURE.md, "Outline detection"): each correct outline had a confidence of 0.808 or more or of
// 0, and 4 of the 5 wrong outlines between 0 and 0.808 are below 0.8.
constexpr double kMinSegmentationConfidence = 0.8;

// The result of a document segmentation model for one upright image, for example Apple Vision on iOS.
struct Segmentation {
  bool found = false;
  // The four corners of the document, from 0 to 1 of the width and of the height of the upright image,
  // from its top-left corner. A corner can be a little out of 0 to 1.
  Quad corners{};
  // From 0 to 1.
  double confidence = 0;
};

// A document segmentation model. It gets an upright RGB image and runs on the thread of the caller.
// It can throw when the model fails.
using Segmenter = std::function<Segmentation(const Image& upright)>;

// The detector that gave the chosen outline.
enum class OutlineSource { segmentation, classic };

struct ChosenOutline {
  // The corners are in the pixels of the upright source photo, in the order of Detection.
  Detection detection;
  OutlineSource source = OutlineSource::classic;
};

// The choice rule of the still photo. Uses the segmentation outline when it is found, its confidence
// is kMinSegmentationConfidence or more, and its corners make a convex quadrilateral after they are
// clamped into the image. Then the corners are scaled to `source` (the upright size of the photo) and
// put in the order of Detection, and the confidence is the confidence of the segmentation. If not,
// gives `classic` as it is, also when it found no outline.
ChosenOutline chooseOutline(const Detection& classic, const Segmentation& segmentation, Size source);

}  // namespace pipeline
