#pragma once

#include <cstdint>
#include <vector>

#include "image.hpp"
#include "perspective.hpp"

namespace pipeline {

// The size of `size` after a downscale to `maxPixels` pixels or less and to a long edge of
// `maxEdge` pixels or less. Keeps the aspect ratio to the nearest pixel, but each edge is 1 pixel or
// more: thus a very narrow image becomes less narrow (1 x 60000 with `maxEdge` 400 gives 1 x 400).
// Never gives a size that is larger than `size`.
Size fitSize(Size size, int64_t maxPixels, double maxEdge);

// Makes a smaller copy of the image with an area-average (box) filter: each output pixel is the
// mean of the source area that it covers. This filter does not alias when it reduces the size.
// Throws std::invalid_argument when `size` is larger than the image in a direction.
Image downscale(const Image& source, Size size);

// The same area-average downscale as `downscale` for 8-bit gray pixels with no padding between rows:
// each output byte is the value that `downscale` gives for one channel of an image with these
// values. Gives size.width x size.height bytes. Throws std::invalid_argument when `size` is larger
// than the image in a direction.
std::vector<uint8_t> downscaleGray(const uint8_t* pixels, int width, int height, Size size);

}  // namespace pipeline
