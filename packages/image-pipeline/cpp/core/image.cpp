#include "image.hpp"

#include <new>
#include <sstream>
#include <stdexcept>

namespace pipeline {

void checkImageSize(int width, int height) {
  std::ostringstream message;
  message << "The image size " << width << " x " << height;
  if (width < 1 || height < 1) {
    message << " is not valid. The width and the height must be 1 pixel or more.";
    throw std::invalid_argument(message.str());
  }
  // 64-bit arithmetic, so that the count does not wrap on a 32-bit system.
  if (static_cast<int64_t>(width) * height > kMaxPixels) {
    message << " is too large. The maximum is " << kMaxPixels / 1'000'000 << " megapixels.";
    throw std::invalid_argument(message.str());
  }
}

Image makeImage(int width, int height) {
  checkImageSize(width, height);
  Image image;
  image.width = width;
  image.height = height;
  // The limit keeps the byte count below 2^32, so it fits in size_t on a 32-bit system.
  uint64_t bytes = static_cast<uint64_t>(width) * static_cast<uint64_t>(height) * 3;
  image.pixels.reset(static_cast<uint8_t*>(std::malloc(static_cast<size_t>(bytes))));
  if (!image.pixels) throw std::bad_alloc();
  return image;
}

}  // namespace pipeline
