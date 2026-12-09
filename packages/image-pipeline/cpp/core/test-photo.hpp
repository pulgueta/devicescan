#pragma once

#include "image.hpp"

namespace pipeline {

struct TestPhoto {
  Image image;
  Quad page;
};

// A synthetic 4032 x 3024 photo: a light page with dark lines of text, at an angle on a darker
// textured background, with a brightness gradient. The repository thus needs no binary photo.
TestPhoto makeTestPhoto();

}  // namespace pipeline
