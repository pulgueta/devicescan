#include "resize.hpp"

#include <algorithm>
#include <climits>
#include <cmath>
#include <sstream>
#include <stdexcept>
#include <vector>

namespace pipeline {

Size fitSize(Size size, int64_t maxPixels, double maxEdge) {
  int64_t pixels = static_cast<int64_t>(size.width) * size.height;
  double scale = std::min({1.0, std::sqrt(static_cast<double>(maxPixels) / static_cast<double>(pixels)),
                           maxEdge / std::max(size.width, size.height)});
  if (scale >= 1) return size;
  Size out{std::max(1, static_cast<int>(std::lround(size.width * scale))),
           std::max(1, static_cast<int>(std::lround(size.height * scale)))};
  // The rounding can add one pixel to an edge. Then the size can be over a limit.
  while (static_cast<int64_t>(out.width) * out.height > maxPixels) {
    if (out.width >= out.height) out.width--;
    else out.height--;
  }
  int edge = maxEdge >= INT_MAX ? INT_MAX : static_cast<int>(maxEdge);
  return {std::min(out.width, edge), std::min(out.height, edge)};
}

// The source pixels that an output pixel covers, with the part of each pixel that is in the area.
// The weights of one output pixel add up to 1.
struct Taps {
  std::vector<int> first;     // For each output pixel: the first source pixel.
  std::vector<int> offset;    // For each output pixel: the index of its first weight; one more at the end.
  std::vector<float> weights;
};

static Taps areaTaps(int source, int output) {
  Taps taps;
  double scale = static_cast<double>(source) / output;
  for (int i = 0; i < output; i++) {
    double start = i * scale, end = std::min((i + 1) * scale, static_cast<double>(source));
    int first = static_cast<int>(start);
    taps.first.push_back(first);
    taps.offset.push_back(static_cast<int>(taps.weights.size()));
    for (int j = first; j < end; j++) {
      double covered = std::min(end, j + 1.0) - std::max(start, static_cast<double>(j));
      taps.weights.push_back(static_cast<float>(covered / scale));
    }
  }
  taps.offset.push_back(static_cast<int>(taps.weights.size()));
  return taps;
}

Image downscale(const Image& source, Size size) {
  if (size.width > source.width || size.height > source.height) {
    std::ostringstream message;
    message << "The size " << size.width << " x " << size.height << " is larger than the image (" << source.width
            << " x " << source.height << ").";
    throw std::invalid_argument(message.str());
  }
  Image output = makeImage(size.width, size.height);
  Taps columns = areaTaps(source.width, size.width);
  Taps rows = areaTaps(source.height, size.height);

  // For each output row: first the weighted sum of the source rows that it covers, then the
  // weighted sum of the columns. Only one row of sums is in memory.
  std::vector<float> sums(static_cast<size_t>(source.width) * 3);
  for (int y = 0; y < size.height; y++) {
    std::fill(sums.begin(), sums.end(), 0.0f);
    for (int t = rows.offset[y]; t < rows.offset[y + 1]; t++) {
      const uint8_t* in = source.row(rows.first[y] + t - rows.offset[y]);
      float weight = rows.weights[t];
      for (size_t i = 0; i < sums.size(); i++) sums[i] += in[i] * weight;
    }
    uint8_t* out = output.row(y);
    for (int x = 0; x < size.width; x++) {
      float r = 0, g = 0, b = 0;
      const float* in = sums.data() + static_cast<size_t>(columns.first[x]) * 3;
      for (int t = columns.offset[x]; t < columns.offset[x + 1]; t++, in += 3) {
        float weight = columns.weights[t];
        r += in[0] * weight;
        g += in[1] * weight;
        b += in[2] * weight;
      }
      out[x * 3] = static_cast<uint8_t>(std::min(255.0f, r + 0.5f));
      out[x * 3 + 1] = static_cast<uint8_t>(std::min(255.0f, g + 0.5f));
      out[x * 3 + 2] = static_cast<uint8_t>(std::min(255.0f, b + 0.5f));
    }
  }
  return output;
}

std::vector<uint8_t> downscaleGray(const uint8_t* pixels, int width, int height, Size size) {
  if (size.width > width || size.height > height) {
    std::ostringstream message;
    message << "The size " << size.width << " x " << size.height << " is larger than the image (" << width << " x "
            << height << ").";
    throw std::invalid_argument(message.str());
  }
  std::vector<uint8_t> output(static_cast<size_t>(size.width) * size.height);
  Taps columns = areaTaps(width, size.width);
  Taps rows = areaTaps(height, size.height);

  // The same steps and the same float arithmetic as `downscale`, for one channel.
  std::vector<float> sums(static_cast<size_t>(width));
  for (int y = 0; y < size.height; y++) {
    std::fill(sums.begin(), sums.end(), 0.0f);
    for (int t = rows.offset[y]; t < rows.offset[y + 1]; t++) {
      const uint8_t* in = pixels + static_cast<size_t>(rows.first[y] + t - rows.offset[y]) * width;
      float weight = rows.weights[t];
      for (size_t i = 0; i < sums.size(); i++) sums[i] += in[i] * weight;
    }
    uint8_t* out = output.data() + static_cast<size_t>(y) * size.width;
    for (int x = 0; x < size.width; x++) {
      float v = 0;
      const float* in = sums.data() + columns.first[x];
      for (int t = columns.offset[x]; t < columns.offset[x + 1]; t++, in++) v += in[0] * columns.weights[t];
      out[x] = static_cast<uint8_t>(std::min(255.0f, v + 0.5f));
    }
  }
  return output;
}

}  // namespace pipeline
