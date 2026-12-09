#include "enhance.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

namespace pipeline {

static constexpr int kBlock = 64;  // Side of one block of the paper estimate, in pixels.
static constexpr int kBins = 64;   // 4 levels in each bin.
static constexpr double kPaperShare = 0.9;  // Text covers less than 10% of a block in most cases.
static constexpr double kBlack = 0.25;  // Relative to the paper colour: darker is black...
static constexpr double kWhite = 0.9;   // ...and lighter is white.

// For each block and channel: the level below which 90% of the block is. A 3 x 3 maximum then
// removes blocks that are mostly text.
static std::vector<float> paperEstimate(const Image& image, int columns, int rows) {
  std::vector<float> blocks(static_cast<size_t>(columns) * rows * 3);
  std::array<int, kBins * 3> histogram;
  for (int by = 0; by < rows; by++) {
    for (int bx = 0; bx < columns; bx++) {
      histogram.fill(0);
      int x1 = std::min(image.width, (bx + 1) * kBlock), y1 = std::min(image.height, (by + 1) * kBlock);
      int samples = 0;
      // Every second pixel in each direction is sufficient for an estimate.
      for (int y = by * kBlock; y < y1; y += 2) {
        const uint8_t* p = image.row(y);
        for (int x = bx * kBlock; x < x1; x += 2, samples++) {
          for (int c = 0; c < 3; c++) histogram[c * kBins + (p[x * 3 + c] >> 2)]++;
        }
      }
      for (int c = 0; c < 3; c++) {
        int count = 0, bin = 0;
        while (count + histogram[c * kBins + bin] < samples * kPaperShare) count += histogram[c * kBins + bin++];
        blocks[(static_cast<size_t>(by) * columns + bx) * 3 + c] = static_cast<float>(bin * 4 + 2);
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
        paper[(static_cast<size_t>(by) * columns + bx) * 3 + c] = lightest;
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

void enhance(Image& image) {
  int columns = (image.width + kBlock - 1) / kBlock, rows = (image.height + kBlock - 1) / kBlock;
  std::vector<float> paper = paperEstimate(image, columns, rows);

  // The scale that makes the paper level 255. A minimum paper level stops noise in dark areas.
  std::vector<float> scale(paper.size());
  for (size_t i = 0; i < paper.size(); i++) scale[i] = 255.0f / std::max(paper[i], 16.0f);

  std::array<uint8_t, 256> levels;
  for (int i = 0; i < 256; i++) {
    double v = (i / 255.0 - kBlack) / (kWhite - kBlack);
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
