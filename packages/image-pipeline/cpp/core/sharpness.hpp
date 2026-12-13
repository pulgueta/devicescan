#pragma once

#include <optional>

#include "detect.hpp"
#include "image.hpp"

namespace pipeline {

// The sharpness figure works on a grid with a long edge of this size or less. A larger frame (for
// example the preview-sized frames on iOS) is read at every n-th pixel, so that the figure and the
// time do not depend much on the frame size.
constexpr int kSharpnessEdge = 640;

// The sharpness of the page in a camera frame: the area in the outline `corners`.
//
// The figure is the sum of the Laplacian (the second derivative) divided by the sum of the gradient
// (the first derivative), on the edge pixels in the outline. A blur makes an edge wider: the gradient
// becomes lower and the Laplacian becomes much lower. Thus the figure becomes lower with the blur. It
// does not change with the contrast or the brightness (each pixel value multiplied or added), and it
// does not change much with the size of the page in the frame, because it is a ratio of two sums on
// the same pixels. A sharp step edge gives about 1. A gray area with no edges gives 0.
//
// `corners` are in the upright frame (after the turn of `frame.rotation`), from 0 to 1 of its width
// and of its height, in the order of the detector. The function reads the frame where it is in the
// memory: it makes no copy.
//
// Throws std::invalid_argument for a frame that detectFrame refuses (see checkGrayFrame), and when a
// corner coordinate is not a number from 0 to 1.
double frameSharpness(const GrayFrame& frame, const Quad& corners);

// A copy of `corners` (from 0 to 1, as in frameSharpness) with each coordinate clamped to 0 to 1, for
// frameSharpness. Apple Vision can give a corner a little out of the frame; frameSharpness refuses
// it, and the frame would then have no outline. Gives no value when a coordinate is not a finite
// number (NaN or infinity): then the frame has no outline.
std::optional<Quad> cornersInFrame(const Quad& corners);

}  // namespace pipeline
