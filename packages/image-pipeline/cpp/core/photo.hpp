#pragma once

#include <cstdint>
#include <limits>
#include <string>

#include "image.hpp"
#include "perspective.hpp"

namespace pipeline {

// The largest image that the perspective and enhancement steps get, in pixels. A larger photo is
// downscaled first. A 12-megapixel photo (4032 x 3024) is not downscaled.
constexpr int64_t kWorkingPixels = 16'000'000;

// A photo, upright, at kWorkingPixels or less.
struct Photo {
  Image image;
  // The upright size of the file, before the downscale.
  Size source;
};

// Decodes a JPEG or PNG file (decodeImage), downscales it to kWorkingPixels or less and to a long
// edge of `maxEdge` pixels or less (fitSize and downscale), then turns it upright with its EXIF
// orientation. The downscale occurs before the orientation, because it uses less memory.
// Throws as decodeImage does, and std::invalid_argument when `maxEdge` is not 1 or more.
Photo loadPhoto(const std::string& path, double maxEdge = std::numeric_limits<double>::infinity());

// A photo for the page steps and a small copy of the same photo, for example for the detector.
struct PhotoAndPreview {
  Photo photo;
  Photo preview;
};

// Decodes the file one time and gives two photos: `photo` has the pixels of loadPhoto(path), and
// `preview` has the pixels of loadPhoto(path, previewEdge). Each photo is downscaled from the decoded
// pixels, thus the preview is the same as from a separate loadPhoto call.
// Throws as loadPhoto does.
PhotoAndPreview loadPhotoAndPreview(const std::string& path, double previewEdge);

// The upright size of a JPEG or PNG file: the same value as Photo::source from loadPhoto. Reads only
// the header and the EXIF orientation, not the pixels (readImageHeader). Throws as readImageHeader
// does.
Size photoSize(const std::string& path);

// Makes an upright page from the corners of a page in the upright source photo. The corners are
// scaled to the working image in the same way as the pixels.
// Throws std::invalid_argument as checkCorners does, with the source size, and as
// correctPerspective does.
Image cropPage(const Photo& photo, const Quad& corners);

}  // namespace pipeline
