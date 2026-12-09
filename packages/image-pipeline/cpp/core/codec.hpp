#pragma once

#include <string>

#include "image.hpp"

namespace pipeline {

// Throws std::runtime_error when the file does not open or is not a JPEG file, and
// std::invalid_argument when checkImageSize refuses the size in the file header.
Image decodeJpeg(const std::string& path);

// Throws std::runtime_error when the file cannot be written.
void encodeJpeg(const Image& image, const std::string& path, int quality);

}  // namespace pipeline
