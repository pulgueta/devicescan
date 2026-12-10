#include "photo.hpp"

#include <cstring>
#include <stdexcept>

#include "codec.hpp"
#include "orientation.hpp"
#include "resize.hpp"

namespace pipeline {

namespace {

void checkMaxEdge(double maxEdge) {
  // The negated form also refuses NaN.
  if (!(maxEdge >= 1)) throw std::invalid_argument("The maximum edge must be 1 pixel or more.");
}

// Orientations 5 to 8 swap the width and the height.
Size uprightSize(const Decoded& decoded) {
  bool swaps = decoded.orientation >= 5;
  return swaps ? Size{decoded.image.height, decoded.image.width} : Size{decoded.image.width, decoded.image.height};
}

// The size of the stored pixels after the downscale to kWorkingPixels or less and to a long edge of
// `maxEdge` or less. The pixel count and the long edge do not change with the orientation, thus the
// downscale can occur first, on fewer pixels for the orientation step.
Size workingSize(const Image& stored, double maxEdge) {
  return fitSize({stored.width, stored.height}, kWorkingPixels, maxEdge);
}

bool isSameSize(const Image& image, Size size) { return image.width == size.width && image.height == size.height; }

Image copyOf(const Image& image) {
  Image copy = makeImage(image.width, image.height);
  std::memcpy(copy.pixels.get(), image.pixels.get(), static_cast<size_t>(image.width) * image.height * 3);
  return copy;
}

}  // namespace

Photo loadPhoto(const std::string& path, double maxEdge) {
  checkMaxEdge(maxEdge);
  Decoded decoded = decodeImage(path);
  Size source = uprightSize(decoded);
  Size working = workingSize(decoded.image, maxEdge);
  Image image = isSameSize(decoded.image, working) ? std::move(decoded.image) : downscale(decoded.image, working);
  decoded.image = Image();  // Free the full-size pixels before the orientation step.
  return {applyOrientation(std::move(image), decoded.orientation), source};
}

PhotoAndPreview loadPhotoAndPreview(const std::string& path, double previewEdge) {
  checkMaxEdge(previewEdge);
  Decoded decoded = decodeImage(path);
  Size source = uprightSize(decoded);
  // The preview first, from the decoded pixels, as loadPhoto(path, previewEdge) does. A copy when
  // the decoded pixels are already small enough, because the photo uses them too.
  Size small = workingSize(decoded.image, previewEdge);
  Image preview = isSameSize(decoded.image, small) ? copyOf(decoded.image) : downscale(decoded.image, small);
  Size working = workingSize(decoded.image, std::numeric_limits<double>::infinity());
  Image image = isSameSize(decoded.image, working) ? std::move(decoded.image) : downscale(decoded.image, working);
  decoded.image = Image();  // Free the full-size pixels before the orientation step.
  return {{applyOrientation(std::move(image), decoded.orientation), source},
          {applyOrientation(std::move(preview), decoded.orientation), source}};
}

Size photoSize(const std::string& path) {
  ImageHeader header = readImageHeader(path);
  // Orientations 5 to 8 swap the width and the height, as in loadPhoto.
  return header.orientation >= 5 ? Size{header.height, header.width} : Size{header.width, header.height};
}

Image cropPage(const Photo& photo, const Quad& corners) {
  checkCorners(corners, photo.source.width, photo.source.height);
  if (photo.image.width == photo.source.width && photo.image.height == photo.source.height) {
    return correctPerspective(photo.image, corners);
  }
  // The same scale in each direction as the downscale. The multiplication occurs first, so that a
  // corner on the right or bottom edge of the source goes exactly to the edge of the working image.
  auto scale = [&](Point p) {
    return Point{p.x * photo.image.width / photo.source.width, p.y * photo.image.height / photo.source.height};
  };
  return correctPerspective(photo.image, {scale(corners.topLeft), scale(corners.topRight),
                                          scale(corners.bottomRight), scale(corners.bottomLeft)});
}

}  // namespace pipeline
