#include "test-photo.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

#include "codec.hpp"
#include "exif.hpp"
#include "orientation.hpp"
#include "perspective.hpp"

namespace pipeline {

static constexpr int kWidth = 4032;
static constexpr int kHeight = 3024;
static constexpr int kJpegQuality = 90;

// A deterministic value from 0 to 1 for each pair of integers.
static double noise(int x, int y) {
  uint32_t h = static_cast<uint32_t>(x) * 374761393u + static_cast<uint32_t>(y) * 668265263u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return ((h ^ (h >> 16)) & 0xffff) / 65535.0;
}

// True where a page position (from 0 to 1 in each direction) has ink.
static bool isInk(double s, double t) {
  if (s < 0.08 || s > 0.92 || t < 0.08 || t > 0.92) return false;
  double line = (t - 0.08) / 0.03;
  int lineIndex = static_cast<int>(line);
  if (line - lineIndex > 0.35) return false;
  // The last line of each paragraph of 6 lines is shorter.
  if (lineIndex % 6 == 5 && s > 0.55) return false;
  double word = (s - 0.08) / 0.07;
  int wordIndex = static_cast<int>(word);
  return word - wordIndex < 0.45 + 0.4 * noise(lineIndex, wordIndex);
}

TestPhoto makeTestPhoto() {
  TestPhoto photo{makeImage(kWidth, kHeight), {{560, 170}, {3480, 300}, {3600, 2880}, {420, 2800}}};

  // The inverse of the page-to-photo transform gives the page position of each photo pixel.
  Homography m = outputToSource(photo.page, {1, 1});
  double i0 = m.e - m.f * m.h, i1 = m.c * m.h - m.b, i2 = m.b * m.f - m.c * m.e;
  double i3 = m.f * m.g - m.d, i4 = m.a - m.c * m.g, i5 = m.c * m.d - m.a * m.f;
  double i6 = m.d * m.h - m.e * m.g, i7 = m.b * m.g - m.a * m.h, i8 = m.a * m.e - m.b * m.d;

  for (int y = 0; y < kHeight; y++) {
    uint8_t* row = photo.image.row(y);
    for (int x = 0; x < kWidth; x++) {
      double px = x + 0.5, py = y + 0.5;
      double w = i6 * px + i7 * py + i8;
      double s = (i0 * px + i1 * py + i2) / w, t = (i3 * px + i4 * py + i5) / w;
      double r, g, b;
      if (s >= 0 && s <= 1 && t >= 0 && t <= 1) {
        bool ink = isInk(s, t);
        r = ink ? 35 : 238;
        g = ink ? 35 : 232;
        b = ink ? 40 : 214;
      } else {
        // A wood-like table: stripes and grain.
        double grain = 12 * std::sin(y * 0.02 + 6 * noise(x / 64, y / 8)) + 16 * noise(x / 4, y);
        r = 78 + grain;
        g = 60 + grain * 0.8;
        b = 46 + grain * 0.6;
      }
      // Light from the top right, and sensor noise.
      double light = 0.55 + 0.45 * (0.7 * x / kWidth + 0.3 * (1.0 - static_cast<double>(y) / kHeight));
      double grainNoise = 8 * noise(x, y) - 4;
      row[x * 3] = static_cast<uint8_t>(std::clamp(r * light + grainNoise, 0.0, 255.0));
      row[x * 3 + 1] = static_cast<uint8_t>(std::clamp(g * light + grainNoise, 0.0, 255.0));
      row[x * 3 + 2] = static_cast<uint8_t>(std::clamp(b * light + grainNoise, 0.0, 255.0));
    }
  }
  return photo;
}

Quad writeTestPhoto(const std::string& path, double orientation) {
  if (!(orientation >= 1 && orientation <= 8 && orientation == std::floor(orientation))) {
    throw std::invalid_argument("The orientation must be a whole number from 1 to 8.");
  }
  int value = static_cast<int>(orientation);
  TestPhoto photo = makeTestPhoto();
  if (value == 1) {
    encodeJpeg(photo.image, path, kJpegQuality);
  } else {
    // Store the pixels so that the orientation makes them upright again.
    Image stored = applyOrientation(std::move(photo.image), inverseOrientation(value));
    std::string jpeg = encodeJpeg(stored, kJpegQuality);
    // The EXIF segment goes after the start-of-image marker (2 bytes).
    writeFileAtomic(path, jpeg.substr(0, 2) + exifSegment(value) + jpeg.substr(2));
  }
  return photo.page;
}

}  // namespace pipeline
