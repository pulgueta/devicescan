#pragma once

#include "image.hpp"

namespace pipeline {

// Makes the paper white and the text dark, in place. Divides each channel by a local estimate of
// the paper colour, which removes shadows and colour casts, then stretches the contrast.
void enhance(Image& image);

}  // namespace pipeline
