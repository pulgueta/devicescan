#pragma once

#include "image.hpp"

namespace pipeline {

// Levels relative to the local paper colour. Values outside this range become black or white.
struct Contrast {
  double black = 0.25;
  double white = 0.9;
};

// Makes the paper white and the text dark, in place. Divides each channel by a local estimate of
// the paper colour, which removes shadows and colour casts, then stretches the contrast.
void enhance(Image& image, Contrast contrast = {}, bool ignoreGlare = false);

}  // namespace pipeline
