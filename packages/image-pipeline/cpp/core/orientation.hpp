#pragma once

#include "image.hpp"

namespace pipeline {

// Turns the stored pixels upright for an EXIF orientation:
// 1 upright, 2 mirrored left to right, 3 turned 180 degrees, 4 mirrored top to bottom,
// 5 mirrored on the diagonal from the top left, 6 turned 90 degrees clockwise,
// 7 mirrored on the diagonal from the top right, 8 turned 90 degrees counterclockwise.
// Orientations 1 to 4 use the same memory. Orientations 5 to 8 swap the width and the height and
// make a new image. Throws std::invalid_argument when the orientation is not 1 to 8.
Image applyOrientation(Image image, int orientation);

// The orientation that undoes `orientation`: 6 and 8 change places, the others stay the same.
int inverseOrientation(int orientation);

}  // namespace pipeline
