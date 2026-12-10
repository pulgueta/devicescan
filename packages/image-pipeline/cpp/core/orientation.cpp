#include "orientation.hpp"

#include <algorithm>
#include <stdexcept>
#include <string>

namespace pipeline {

static void swapPixels(uint8_t* a, uint8_t* b) { std::swap_ranges(a, a + 3, b); }

static void mirrorRows(Image& image) {
  for (int y = 0; y < image.height; y++) {
    uint8_t* row = image.row(y);
    for (int left = 0, right = image.width - 1; left < right; left++, right--) {
      swapPixels(row + left * 3, row + right * 3);
    }
  }
}

static void mirrorColumns(Image& image) {
  size_t bytes = static_cast<size_t>(image.width) * 3;
  for (int top = 0, bottom = image.height - 1; top < bottom; top++, bottom--) {
    std::swap_ranges(image.row(top), image.row(top) + bytes, image.row(bottom));
  }
}

Image applyOrientation(Image image, int orientation) {
  switch (orientation) {
    case 1:
      return image;
    case 2:
      mirrorRows(image);
      return image;
    case 3:
      mirrorRows(image);
      mirrorColumns(image);
      return image;
    case 4:
      mirrorColumns(image);
      return image;
    case 5:
    case 6:
    case 7:
    case 8:
      break;
    default:
      throw std::invalid_argument("The orientation " + std::to_string(orientation) +
                                  " is not valid. It must be 1 to 8.");
  }

  // The upright pixel (x, y) comes from the stored pixel (sx, sy).
  // 5: (y, x). 6: (y, h - 1 - x). 7: (w - 1 - y, h - 1 - x). 8: (w - 1 - y, x).
  int w = image.width, h = image.height;
  Image upright = makeImage(h, w);
  bool flipX = orientation == 6 || orientation == 7;
  bool flipY = orientation == 7 || orientation == 8;
  // In tiles, so that the reads down the stored columns stay in the processor cache.
  constexpr int kTile = 64;
  for (int ty = 0; ty < upright.height; ty += kTile) {
    for (int tx = 0; tx < upright.width; tx += kTile) {
      for (int y = ty; y < std::min(ty + kTile, upright.height); y++) {
        uint8_t* out = upright.row(y);
        int sx = flipY ? w - 1 - y : y;
        const uint8_t* column = image.pixels.get() + static_cast<size_t>(sx) * 3;
        for (int x = tx; x < std::min(tx + kTile, upright.width); x++) {
          int sy = flipX ? h - 1 - x : x;
          const uint8_t* p = column + static_cast<size_t>(sy) * w * 3;
          out[x * 3] = p[0];
          out[x * 3 + 1] = p[1];
          out[x * 3 + 2] = p[2];
        }
      }
    }
  }
  return upright;
}

int inverseOrientation(int orientation) {
  if (orientation == 6) return 8;
  if (orientation == 8) return 6;
  return orientation;
}

}  // namespace pipeline
