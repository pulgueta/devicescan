// Check the warning limits on the photos with marked corners. Run with bun run quality.
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <numbers>
#include <random>
#include <stdexcept>
#include <string>
#include <vector>

#include "core/photo.hpp"
#include "core/quality.hpp"

using namespace pipeline;

// Apply the Gaussian to the source photo. Do not round the first pass to bytes.
static void blur(Image& image) {
  constexpr double sigma = 2.5;
  constexpr int radius = 8;  // Round 3 sigma up.
  std::array<float, 2 * radius + 1> weights;
  double total = 0;
  for (int k = -radius; k <= radius; k++) {
    weights[k + radius] = std::exp(-k * k / (2 * sigma * sigma));
    total += weights[k + radius];
  }
  for (float& weight : weights) weight /= total;

  int stride = image.width * 3;
  std::vector<float> rows(stride * image.height);
  for (int y = 0; y < image.height; y++) {
    const uint8_t* in = image.row(y);
    float* out = rows.data() + y * stride;
    for (int k = -radius; k <= radius; k++) {
      for (int x = 0; x < image.width; x++) {
        int sx = std::clamp(x + k, 0, image.width - 1);
        for (int c = 0; c < 3; c++) out[x * 3 + c] += weights[k + radius] * in[sx * 3 + c];
      }
    }
  }
  std::vector<float> line(stride);
  for (int y = 0; y < image.height; y++) {
    std::fill(line.begin(), line.end(), 0);
    for (int k = -radius; k <= radius; k++) {
      const float* in = rows.data() + std::clamp(y + k, 0, image.height - 1) * stride;
      for (int i = 0; i < stride; i++) line[i] += weights[k + radius] * in[i];
    }
    for (int i = 0; i < stride; i++) image.row(y)[i] = static_cast<uint8_t>(line[i] + 0.5f);
  }
}

// The full disc covers 2 % of the page. Fade the outer fifth of the radius to the page colour.
static void addGlare(Image& page, std::mt19937& random) {
  double radius = std::sqrt(0.02 * page.width * page.height / std::numbers::pi);
  if (2 * radius > std::min(page.width, page.height)) throw std::runtime_error("The spot does not fit.");
  double cx = std::uniform_real_distribution<double>(radius, page.width - radius)(random);
  double cy = std::uniform_real_distribution<double>(radius, page.height - radius)(random);
  for (int y = 0; y < page.height; y++) {
    for (int x = 0; x < page.width; x++) {
      double distance = std::hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (distance >= radius) continue;
      double alpha = std::min(1.0, 5 * (1 - distance / radius));
      uint8_t* p = page.row(y) + x * 3;
      for (int c = 0; c < 3; c++) p[c] += std::lround(alpha * (255 - p[c]));
    }
  }
}

int main(int argc, char** argv) {
  if (argc < 10 || (argc - 1) % 9 != 0) return 1;
  std::mt19937 random(31);
  int falseBlur = 0, falseGlare = 0, any = 0, foundBlur = 0, foundGlare = 0, crossGlare = 0, crossBlur = 0;
  double ms = 0;
  for (int i = 1; i < argc; i += 9) {
    try {
      auto point = [&](int j) { return Point{std::stod(argv[i + j]), std::stod(argv[i + j + 1])}; };
      Quad quad{point(1), point(3), point(5), point(7)};
      Photo photo = loadPhoto(argv[i]);
      if (std::max(photo.image.width, photo.image.height) != 1024) {
        throw std::runtime_error("The long edge must have 1024 pixels.");
      }
      Image page = cropPage(photo, quad);
      auto start = std::chrono::steady_clock::now();
      PageQuality normal = pageQuality(page);
      ms += std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
      falseBlur += normal.blurry;
      falseGlare += normal.glare;
      any += normal.blurry || normal.glare;

      blur(photo.image);
      PageQuality blurred = pageQuality(cropPage(photo, quad));
      foundBlur += blurred.blurry;
      crossGlare += blurred.glare;

      addGlare(page, random);
      PageQuality glared = pageQuality(page);
      foundGlare += glared.glare;
      crossBlur += glared.blurry;
    } catch (const std::exception& error) {
      std::fprintf(stderr, "%s: %s\n", argv[i], error.what());
      return 1;
    }
  }
  int count = (argc - 1) / 9;
  auto rate = [count](int hits) { return 100.0 * hits / count; };
  std::printf("%d photos with marked corners. Spot seed: 31.\n", count);
  std::printf("Limits: sharpness < %.3f, glare share > %.2f %%.\n", kMinPageSharpness, 100 * kMaxGlareShare);
  std::printf("Normal: blur %.1f %%, glare %.1f %%, any %.1f %%.\n", rate(falseBlur), rate(falseGlare), rate(any));
  std::printf("Blurred: found %.1f %%, glare %.1f %%.\n", rate(foundBlur), rate(crossGlare));
  std::printf("Glared: found %.1f %%, blur %.1f %%.\n", rate(foundGlare), rate(crossBlur));
  std::printf("Mean time for the quality check: %.2f ms per normal page.\n", ms / count);
  return rate(any) <= 5 && rate(foundBlur) >= 80 && rate(foundGlare) >= 80 ? 0 : 1;
}
