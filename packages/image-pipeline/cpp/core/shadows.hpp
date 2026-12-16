#pragma once

#include "image.hpp"

namespace pipeline {

// Estimate the light from paper. Apply one gain per pixel before the usual correction.
void correctShadows(Image& page);

}  // namespace pipeline
