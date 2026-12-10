#pragma once

#include <string>

#include "image.hpp"

namespace pipeline {

struct TestPhoto {
  Image image;
  Quad page;
};

// A synthetic 4032 x 3024 photo: a light page with dark lines of text, at an angle on a darker
// textured background, with a brightness gradient. The repository thus needs no binary photo.
TestPhoto makeTestPhoto();

// Writes the test photo to a JPEG file and gives the corners of the page in the upright photo.
// With an orientation other than 1, the file stores the pixels turned so that this EXIF orientation
// makes them upright, and has an EXIF segment with the orientation. Thus a correct decoder gives the
// same upright photo for each orientation.
// Throws std::invalid_argument when the orientation is not a whole number from 1 to 8, and
// std::runtime_error when the file cannot be written.
Quad writeTestPhoto(const std::string& path, double orientation);

}  // namespace pipeline
