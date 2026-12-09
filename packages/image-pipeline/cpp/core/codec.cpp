#include "codec.hpp"

#include <cstdio>
#include <memory>
#include <stdexcept>

// stb_image 2.34 and stb_image_write 1.19, public domain or MIT (refer to vendor/stb/LICENSE),
// from https://github.com/nothings/stb at commit 6b5799b. Source only, so that F-Droid can build it.
#define STB_IMAGE_IMPLEMENTATION
#define STB_IMAGE_WRITE_IMPLEMENTATION
#define STBI_ONLY_JPEG  // Only the JPEG decoder: less code that reads untrusted files.
#if defined(__aarch64__)
#define STBI_NEON  // stb_image uses NEON only on request. The SSE2 path is automatic on x86.
#endif
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wmissing-field-initializers"
#pragma GCC diagnostic ignored "-Wsign-compare"
#include "../vendor/stb/stb_image.h"
#include "../vendor/stb/stb_image_write.h"
#pragma GCC diagnostic pop

namespace pipeline {

Image decodeJpeg(const std::string& path) {
  std::unique_ptr<std::FILE, decltype(&std::fclose)> file(std::fopen(path.c_str(), "rb"), &std::fclose);
  if (file == nullptr) throw std::runtime_error("Cannot open the file " + path + ".");
  Image image;
  int channels = 0;
  // Read the size from the header first, so that the decoder does not allocate memory for an image
  // that is too large. When the header is not valid, the decode below gives the error.
  if (stbi_info_from_file(file.get(), &image.width, &image.height, &channels) == 1) {
    checkImageSize(image.width, image.height);
  }
  image.pixels.reset(stbi_load_from_file(file.get(), &image.width, &image.height, &channels, 3));
  if (!image.pixels) {
    throw std::runtime_error("Cannot decode the file " + path + ": " + stbi_failure_reason() + ".");
  }
  return image;
}

void encodeJpeg(const Image& image, const std::string& path, int quality) {
  if (stbi_write_jpg(path.c_str(), image.width, image.height, 3, image.pixels.get(), quality) == 0) {
    throw std::runtime_error("Cannot write the file " + path + ".");
  }
}

}  // namespace pipeline
