#include "enhance.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

namespace pipeline {

static constexpr int kBlock = 64;  // Side of one block of the paper estimate, in pixels.
static constexpr int kBins = 64;   // 4 levels in each bin.
static constexpr double kPaperShare = 0.9;  // Text covers less than 10% of a block in most cases.

// For each block and channel: the level below which 90% of the block is. A 3 x 3 maximum then
// removes blocks that are mostly text.
static std::vector<float> paperEstimate(const Image& image, int columns, int rows, bool ignoreGlare) {
  std::vector<float> blocks(static_cast<size_t>(columns) * rows * 3);
  // Exclude a clipped spot and its bright rim from the paper estimate.
  int step = std::max(4, std::min(image.width, image.height) / 48);
  int w = (image.width + step - 1) / step, h = (image.height + step - 1) / step;
  std::vector<uint8_t> glare;
  if (ignoreGlare) {
    glare.resize(w * h);
    for (int y = 0; y < h; y++) {
      for (int x = 0; x < w; x++) {
        auto clipped = [&](int i, int j) {
          auto p = image.row(std::min(image.height - 1, j)) + 3 * std::min(image.width - 1, i);
          return p[0] == 255 && p[1] == 255 && p[2] == 255;
        };
        int i = x * step, j = y * step;
        if (!clipped(i, j) || !clipped(i + step - 1, j + step - 1)) continue;
        for (int a = std::max(0, y - 2); a <= std::min(h - 1, y + 2); a++) {
          for (int b = std::max(0, x - 2); b <= std::min(w - 1, x + 2); b++) glare[a * w + b] = 1;
        }
      }
    }
    // A large white area can be the paper itself.
    if (std::count(glare.begin(), glare.end(), 1) > 0.2 * w * h) ignoreGlare = false;
  }
  std::array<int, kBins * 3> histogram;
  for (int by = 0; by < rows; by++) {
    for (int bx = 0; bx < columns; bx++) {
      histogram.fill(0);
      int x1 = std::min(image.width, (bx + 1) * kBlock), y1 = std::min(image.height, (by + 1) * kBlock);
      int samples = 0;
      // Every second pixel in each direction is sufficient for an estimate.
      for (int y = by * kBlock; y < y1; y += 2) {
        const uint8_t* p = image.row(y);
        for (int x = bx * kBlock; x < x1; x += 2) {
          if (ignoreGlare && glare[y / step * w + x / step]) continue;
          samples++;
          for (int c = 0; c < 3; c++) histogram[c * kBins + (p[x * 3 + c] >> 2)]++;
        }
      }
      for (int c = 0; c < 3; c++) {
        int count = 0, bin = 0;
        while (count + histogram[c * kBins + bin] < samples * kPaperShare) count += histogram[c * kBins + bin++];
        blocks[(static_cast<size_t>(by) * columns + bx) * 3 + c] = samples ? static_cast<float>(bin * 4 + 2) : 0;
      }
    }
  }

  std::vector<float> paper(blocks.size());
  for (int by = 0; by < rows; by++) {
    for (int bx = 0; bx < columns; bx++) {
      for (int c = 0; c < 3; c++) {
        float lightest = 0;
        for (int ny = std::max(0, by - 1); ny <= std::min(rows - 1, by + 1); ny++) {
          for (int nx = std::max(0, bx - 1); nx <= std::min(columns - 1, bx + 1); nx++) {
            lightest = std::max(lightest, blocks[(static_cast<size_t>(ny) * columns + nx) * 3 + c]);
          }
        }
        paper[(static_cast<size_t>(by) * columns + bx) * 3 + c] = lightest > 0 ? lightest : 254;
      }
    }
  }
  return paper;
}

// Linear interpolation between block centres: the lower block and the weight of the upper block.
struct Lerp {
  int lower;
  int upper;
  float weight;
};

static Lerp lerpAt(int position, int count) {
  float g = std::clamp((position + 0.5f) / kBlock - 0.5f, 0.0f, static_cast<float>(count - 1));
  int lower = static_cast<int>(g);
  return {lower, std::min(lower + 1, count - 1), g - lower};
}

void enhance(Image& image, Contrast contrast, bool ignoreGlare) {
  int columns = (image.width + kBlock - 1) / kBlock, rows = (image.height + kBlock - 1) / kBlock;
  std::vector<float> paper = paperEstimate(image, columns, rows, ignoreGlare);

  // The scale that makes the paper level 255. A minimum paper level stops noise in dark areas.
  std::vector<float> scale(paper.size());
  for (size_t i = 0; i < paper.size(); i++) scale[i] = 255.0f / std::max(paper[i], 16.0f);

  std::array<uint8_t, 256> levels;
  for (int i = 0; i < 256; i++) {
    double v = (i / 255.0 - contrast.black) / (contrast.white - contrast.black);
    levels[i] = static_cast<uint8_t>(std::lround(std::clamp(v, 0.0, 1.0) * 255));
  }

  std::vector<Lerp> xs(image.width);
  for (int x = 0; x < image.width; x++) xs[x] = lerpAt(x, columns);
  std::vector<float> rowScale(static_cast<size_t>(columns) * 3);

  for (int y = 0; y < image.height; y++) {
    Lerp ly = lerpAt(y, rows);
    for (int i = 0; i < columns * 3; i++) {
      float top = scale[static_cast<size_t>(ly.lower) * columns * 3 + i];
      float bottom = scale[static_cast<size_t>(ly.upper) * columns * 3 + i];
      rowScale[i] = top + (bottom - top) * ly.weight;
    }
    uint8_t* p = image.row(y);
    for (int x = 0; x < image.width; x++) {
      const Lerp& lx = xs[x];
      for (int c = 0; c < 3; c++) {
        float left = rowScale[lx.lower * 3 + c], right = rowScale[lx.upper * 3 + c];
        int level = static_cast<int>(p[x * 3 + c] * (left + (right - left) * lx.weight));
        p[x * 3 + c] = levels[std::min(level, 255)];
      }
    }
  }
}

}  // namespace pipeline
