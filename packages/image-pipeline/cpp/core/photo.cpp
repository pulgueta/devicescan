#include "photo.hpp"

#include <stdexcept>

#include "codec.hpp"
#include "orientation.hpp"
#include "resize.hpp"

namespace pipeline {

Photo loadPhoto(const std::string& path, double maxEdge) {
  // The negated form also refuses NaN.
  if (!(maxEdge >= 1)) throw std::invalid_argument("The maximum edge must be 1 pixel or more.");
  Decoded decoded = decodeImage(path);
  Size stored{decoded.image.width, decoded.image.height};
  // Orientations 5 to 8 swap the width and the height.
  bool swaps = decoded.orientation >= 5;
  Size source = swaps ? Size{stored.height, stored.width} : stored;

  // The pixel count and the long edge do not change with the orientation, thus the downscale can
  // occur first, on fewer pixels for the orientation step.
  Size working = fitSize(stored, kWorkingPixels, maxEdge);
  Image image = working.width == stored.width && working.height == stored.height
                    ? std::move(decoded.image)
                    : downscale(decoded.image, working);
  decoded.image = Image();  // Free the full-size pixels before the orientation step.
  return {applyOrientation(std::move(image), decoded.orientation), source};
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
