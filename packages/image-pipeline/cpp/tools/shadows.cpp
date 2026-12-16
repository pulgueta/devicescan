// Run with bun run shadows. Use the same photos, corners and spot sequence as the quality check.
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <random>
#include <stdexcept>
#include <string>
#include <vector>

#include "core/codec.hpp"
#include "core/detect.hpp"
#include "core/filter.hpp"
#include "core/photo.hpp"
#include "core/preview.hpp"
#include "core/process.hpp"
#include "core/resize.hpp"
#include "core/shadows.hpp"
#include "core/test-photo.hpp"
#include "glare.hpp"

using namespace pipeline;

struct Shadow {
  double left, top, right, bottom;
};

// Map a phone rectangle on the page to a polygon in the source photo. Thus the
// area share is for the page, but the soft edge is 2 to 8 pixels in the photo.
static Shadow addShadow(Image& photo, Quad corners, std::mt19937& random) {
  auto draw = [&](double a, double b) { return std::uniform_real_distribution<double>(a, b)(random); };
  double area = draw(0.15, 0.40), depth = draw(0.30, 0.60), edge = draw(2, 8);
  Size size = outputSize(corners);
  double width = std::clamp(std::sqrt(area * 0.5 * size.height / size.width), area / 0.9, 0.9);
  double height = area / width;
  double x0 = draw(0, 1 - width), y0 = draw(0, 1 - height);
  auto map = outputToSource(corners, {1, 1});
  Point phone[] = {map.map({x0, y0}), map.map({x0 + width, y0}),
                   map.map({x0 + width, y0 + height}), map.map({x0, y0 + height})};
  Point normal[4];
  for (int i = 0; i < 4; i++) {
    Point a = phone[i], b = phone[(i + 1) % 4];
    double length = std::hypot(b.x - a.x, b.y - a.y);
    normal[i] = {(a.y - b.y) / length, (b.x - a.x) / length};
  }
  for (int y = 0; y < photo.height; y++) {
    for (int x = 0; x < photo.width; x++) {
      double distance = edge;
      for (int i = 0; i < 4; i++) {
        double d = (x + 0.5 - phone[i].x) * normal[i].x + (y + 0.5 - phone[i].y) * normal[i].y;
        distance = std::min(distance, d);
      }
      if (distance <= -edge / 2) continue;
      uint8_t* p = photo.row(y) + 3 * x;
      double gain = 1 - depth * std::min(1.0, 0.5 + distance / edge);
      for (int c = 0; c < 3; c++) p[c] = std::lround(p[c] * gain);
    }
  }
  return {x0, y0, x0 + width, y0 + height};
}

struct Levels {
  std::array<int, 256> bins{};
  int count = 0;

  void add(int value) {
    bins[value]++;
    count++;
  }

  int percentile(int percent) const {
    if (!count) throw std::runtime_error("No samples for the measure.");
    int sum = 0;
    for (int i = 0; i < 256; i++) {
      sum += bins[i];
      if (100 * sum >= percent * count) return i;
    }
    return 255;
  }
};

static Image copyOf(const Image& page) {
  Image copy = makeImage(page.width, page.height);
  std::memcpy(copy.row(0), page.row(0), page.width * page.height * 3);
  return copy;
}

static Image filtered(const Image& page, bool removeShadows) {
  Image copy = copyOf(page);
  applyFilter(copy, "auto", 1, removeShadows);
  return copy;
}

static GrayImage render(const Image& page, bool removeShadows) {
  return grayCopy(filtered(page, removeShadows), 1024);
}

// Use all output pixels. The centre of the soft edge is the boundary of the shadow.
struct Difference {
  double outside, inside;
};

static Difference compareCopy(const Image& copy, const GrayImage& original, Shadow area) {
  auto gray = grayCopy(copy, std::max(copy.width, copy.height));
  double sum[2]{};
  int count[2]{};
  for (int y = 0; y < copy.height; y++) {
    double v = (y + 0.5) / copy.height;
    for (int x = 0; x < copy.width; x++) {
      double u = (x + 0.5) / copy.width;
      bool inside = u >= area.left && u < area.right && v >= area.top && v < area.bottom;
      int k = y * copy.width + x;
      sum[inside] += std::abs(gray.pixels[k] - original.pixels[k]);
      count[inside]++;
    }
  }
  if (!count[0] || !count[1]) throw std::runtime_error("The shadow check needs both areas.");
  return {sum[0] / count[0], sum[1] / count[1]};
}

// Mean HSV saturation. Black has zero saturation.
static double saturation(const Image& image) {
  double sum = 0;
  for (int y = 0; y < image.height; y++) {
    const auto* p = image.row(y);
    for (int x = 0; x < image.width; x++, p += 3) {
      auto [low, high] = std::minmax({p[0], p[1], p[2]});
      if (high) sum += double(high - low) / high;
    }
  }
  return sum / (image.width * image.height);
}

struct Change {
  std::string name;
  double difference, darkDrop, saturationDrop;

  // Rank each photo by the largest fraction of a limit.
  double score() const { return std::max({difference / 4, darkDrop / 2, saturationDrop / 5}); }

  void print() const {
    std::printf("%s: grey %.2f, dark drop %.2f points, saturation drop %.2f %% %s\n",
                name.c_str(), difference, darkDrop, saturationDrop, score() <= 1 ? "pass" : "FAIL");
  }
};

static Change comparePhoto(const char* name, const Image& off, const Image& on, const GrayImage& gray) {
  auto before = grayCopy(off, std::max(off.width, off.height));
  double difference = 0;
  int dark = 0;
  for (size_t i = 0; i < gray.pixels.size(); i++) {
    difference += std::abs(gray.pixels[i] - before.pixels[i]);
    dark += (before.pixels[i] < 128) - (gray.pixels[i] < 128);
  }
  double old = saturation(off), current = saturation(on);
  return {name, difference / gray.pixels.size(), 100.0 * dark / gray.pixels.size(),
          old > 0 ? 100 * (old - current) / old : 0};
}

static const char* verdict(bool ok) { return ok ? "pass" : "FAIL"; }

struct Limit {
  int count = 0, passed = 0;

  const char* record(bool ok) {
    count++;
    passed += ok;
    return verdict(ok);
  }

  bool print(const char* name, int required = -1) const {
    bool ok = count > 0 && passed >= (required < 0 ? count : required);
    std::printf("%s: %d/%d %s\n", name, passed, count, verdict(ok));
    return ok;
  }
};

struct Results {
  Limit spread, contrast, both;
  int worstSpread = 0;
  double worstLoss = 0;

  bool print(const char* name) const {
    std::printf("%s: max spread %d, max contrast loss %.2f %%.\n", name, worstSpread, worstLoss);
    spread.print("  (a) spread");
    contrast.print("  (b) contrast");
    return both.print("  Both");
  }
};

constexpr int blockSize = 32;

// Use the same 1024-pixel scale as the grey measures. Include partial blocks.
struct Paper {
  Image off;
  std::vector<bool> blocks;
  int count = 0;

  explicit Paper(const Image& original)
      : off(downscale(original, fitSize({original.width, original.height}, kMaxPixels, 1024))) {
    for (int y = 0; y < off.height; y += blockSize) {
      for (int x = 0; x < off.width; x += blockSize) {
        Levels channel[3];
        for (int j = y; j < std::min(y + blockSize, off.height); j++) {
          for (int i = x; i < std::min(x + blockSize, off.width); i++) {
            for (int c = 0; c < 3; c++) channel[c].add(off.row(j)[3 * i + c]);
          }
        }
        bool white = channel[0].percentile(90) >= 240 && channel[1].percentile(90) >= 240 &&
                     channel[2].percentile(90) >= 240;
        blocks.push_back(white);
        count += white;
      }
    }
  }

  bool background() const { return 10 * count >= 3 * int(blocks.size()); }

  bool white(int x, int y) const {
    auto p = off.row(y) + 3 * x;
    return std::min({p[0], p[1], p[2]}) >= 240;
  }
};

static double median(std::vector<double>& values) {
  std::sort(values.begin(), values.end());
  size_t n = values.size();
  return (values[(n - 1) / 2] + values[n / 2]) / 2;
}

static void measure(const char* path, const Image& reference, const Paper& mask, Results& result,
                    const Image& off, const Image& on, bool real) {
  GrayImage source = grayCopy(reference, 1024);
  GrayImage out[] = {grayCopy(off, 1024), grayCopy(on, 1024)};
  Image original;
  if (real) original = downscale(reference, {source.width, source.height});
  Levels paper[2];
  std::vector<double> text[2];
  int index = 0;
  for (int y = 0; y < source.height; y += blockSize) {
    for (int x = 0; x < source.width; x += blockSize, index++) {
      Levels block[2], input;
      int strokes = 0, ink[2]{};
      for (int j = y; j < std::min(y + blockSize, source.height); j++) {
        for (int i = x; i < std::min(x + blockSize, source.width); i++) {
          int k = j * source.width + i;
          input.add(source.pixels[k]);
          // A thin stroke has lighter pixels on both sides. A shadow edge does not.
          auto stroke = [&](int delta) {
            int light = std::min(source.pixels[k - delta], source.pixels[k + delta]);
            return source.pixels[k] < 0.85 * light;
          };
          bool mark = (i >= 2 && i + 2 < source.width && stroke(2)) ||
                      (j >= 2 && j + 2 < source.height && stroke(2 * source.width));
          strokes += mark;
          for (int n : {0, 1}) {
            block[n].add(out[n].pixels[k]);
            if (mark) ink[n] += out[n].pixels[k];
          }
        }
      }
      int white = input.percentile(90);
      bool flat = input.count >= 256 && white >= 48 && input.percentile(75) >= 0.9 * white;
      // Real photos have a page mark but no photo without the shadow.
      // Keep flat, neutral paper in the shadow even when its level is below 240.
      bool isPaper = mask.blocks[index];
      if (real && flat && !isPaper) {
        int neutral = 0;
        for (int j = y; j < std::min(y + blockSize, source.height); j++) {
          for (int i = x; i < std::min(x + blockSize, source.width); i++) {
            auto p = original.row(j) + 3 * i;
            auto [lo, hi] = std::minmax({p[0], p[1], p[2]});
            neutral += hi > 0 && lo >= 0.85 * hi;
          }
        }
        isPaper = neutral * 2 >= input.count;
      }
      for (int n : {0, 1}) {
        int level = block[n].percentile(90);
        if (isPaper) paper[n].add(level);
        if (flat && strokes >= 16) text[n].push_back(level - double(ink[n]) / strokes);
      }
    }
  }
  auto spread = [&](int n) { return paper[n].percentile(95) - paper[n].percentile(5); };
  bool enough = 20 * paper[0].count >= index;
  int before = enough ? spread(0) : 0, after = enough ? spread(1) : 0;
  bool even = enough && after <= 12 && 2 * after <= before;
  std::printf("%s: ", path);
  if (enough) std::printf("spread %d -> %d ", before, after);
  else std::printf("spread unavailable ");
  std::printf("%s, ", result.spread.record(even));
  bool dark = false;
  if (!text[0].empty()) {
    double oldText = median(text[0]), newText = median(text[1]);
    dark = 100 * newText >= 98 * oldText;
    if (oldText > 0) result.worstLoss = std::max(result.worstLoss, 100 * (oldText - newText) / oldText);
    std::printf("text %.2f -> %.2f ", oldText, newText);
  } else {
    std::printf("text unavailable ");
  }
  std::printf("%s\n", result.contrast.record(dark));
  result.both.record(even && dark);
  result.worstSpread = std::max(after, result.worstSpread);
}

static int halo(const Image& page, Spot spot, bool on, const Paper& mask, const Image& original) {
  GrayImage gray = render(page, on);
  GrayImage before = grayCopy(original, 1024);
  Levels ring, comparison;
  for (int y = 0; y < gray.height; y++) {
    for (int x = 0; x < gray.width; x++) {
      if (mask.background() && !mask.white(x, y)) continue;
      double dx = (x + 0.5) * page.width / gray.width - spot.x;
      double dy = (y + 0.5) * page.height / gray.height - spot.y;
      double distance = std::sqrt(dx * dx + dy * dy) / spot.radius;
      int k = y * gray.width + x;
      if (distance >= 1.2 && distance <= 3) {
        ring.add(gray.pixels[k]);
        if (!mask.background()) comparison.add(before.pixels[k]);
      }
      if (mask.background() && distance > 3) comparison.add(gray.pixels[k]);
    }
  }
  if (!ring.count || !comparison.count) return -1;
  return std::abs(ring.percentile(50) - comparison.percentile(50));
}

// The test set has only small photos. Use the 12 MP test photo for the time checks.
static bool times(bool shadow) {
  const char* input = "build/shadows-source.jpg";
  const char* base = "build/shadows-base.jpg";
  const char* output = "build/shadows-out.jpg";
  Quad corners = writeTestPhoto(input, 1);
  if (shadow) {
    std::mt19937 random(32);
    Image photo = decodeImage(input).image;
    addShadow(photo, corners, random);
    encodeJpeg(photo, input, 90);
  }
  std::printf("12 MP time check %s a hard shadow:\n", shadow ? "with" : "without");
  preparePreview(input, corners, base, 1280);
  using Clock = std::chrono::steady_clock;
  auto ms = [](Clock::time_point start) {
    return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
  };
  bool ok = true;
  for (bool preview : {true, false}) {
    Image page = preview ? decodeImage(base).image : cropPage(loadPhoto(input), corners);
    constexpr int runs = 3;
    double step = 0, total = 0, peak = 0, off = 0;
    for (int i = 0; i < runs; i++) {
      Image copy = copyOf(page);
      auto start = Clock::now();
      correctShadows(copy);
      step += ms(start);
      auto run = [&](bool on) {
        auto before = Clock::now();
        if (preview) previewFilter(base, output, "auto", 1, on);
        else processPhoto(input, corners, output, 90, "auto", 1, on);
        return ms(before);
      };
      off += run(false);
      double elapsed = run(true);
      total += elapsed;
      peak = std::max(peak, elapsed);
    }
    int limit = preview ? 500 : 1500;
    std::printf("%s %d x %d, %d runs: mean step %.2f ms, off %.2f ms, on %.2f ms, added %.2f ms, max %.2f ms "
                "(limit %d ms) %s.\n", preview ? "Preview" : "Full page", page.width, page.height,
                runs, step / runs, off / runs, total / runs, (total - off) / runs, peak,
                limit, peak <= limit ? "pass" : "FAIL");
    ok &= peak <= limit;
  }
  for (auto file : {input, base, output}) std::remove(file);
  return ok;
}

int main(int argc, char** argv) {
  if (argc < 12 || (argc - 1) % 11 != 0) return 1;
  std::mt19937 spots(31), shadows(32);
  Results real, copies;
  Limit realOther, copyOther, halos[2], matches, safe;
  int worst[2]{};
  Difference maximum{};
  std::vector<Change> changes;
  for (int i = 1; i < argc; i += 11) {
    try {
      auto point = [&](int j) { return Point{std::stod(argv[i + j]), std::stod(argv[i + j + 1])}; };
      Quad quad{point(1), point(3), point(5), point(7)};
      Photo photo = loadPhoto(argv[i]);
      Image page = cropPage(photo, quad);
      std::string tags = argv[i + 9], mark = argv[i + 10];
      const char* name = std::strrchr(argv[i], '/');
      name = name ? name + 1 : argv[i];
      Image off = filtered(page, false), on = filtered(page, true);
      auto gray = grayCopy(on, std::max(page.width, page.height));
      Paper mask(off);
      bool paper = mask.background();
      std::printf("Class %s: real %s, copies %s (%d/%zu paper blocks)\n", name, mark.c_str(),
                  paper ? "paper" : "no-paper", mask.count, mask.blocks.size());
      if (mark == "-") {
        changes.push_back(comparePhoto(name, off, on, gray));
        std::printf("Photo ");
        changes.back().print();
        safe.record(changes.back().score() <= 1);
      } else if (mark == "paper") {
        std::printf("Shadow ");
        measure(name, page, mask, real, off, on, true);
      } else {
        double diff = comparePhoto(name, off, on, gray).difference;
        std::printf("Shadow %s: grey %.2f %s\n", name, diff, realOther.record(diff <= 4));
      }
      if (tags.find("plain") != std::string::npos) {
        Shadow area = addShadow(photo.image, quad, shadows);
        Image copy = cropPage(photo, quad);
        Image base = filtered(copy, false), corrected = filtered(copy, true);
        if (paper) {
          std::printf("Copy ");
          measure(name, page, mask, copies, base, corrected, false);
          Difference diff = compareCopy(corrected, gray, area);
          maximum.outside = std::max(maximum.outside, diff.outside);
          maximum.inside = std::max(maximum.inside, diff.inside);
          std::printf("Reference %s: outside %.2f, inside %.2f %s\n", name, diff.outside,
                      diff.inside, matches.record(diff.outside <= 4 && diff.inside <= 12));
        } else {
          auto output = grayCopy(corrected, std::max(copy.width, copy.height));
          double diff = comparePhoto(name, base, corrected, output).difference;
          std::printf("Copy %s: grey %.2f %s\n", name, diff, copyOther.record(diff <= 4));
        }
      }
      Spot spot = addGlare(page, spots);
      int before = halo(page, spot, false, mask, off), after = halo(page, spot, true, mask, on);
      std::printf("Glare %s: halo %d -> %d %s\n", name, before, after,
                  halos[paper].record(after >= 0 && after <= 3));
      worst[paper] = std::max(worst[paper], after);
    } catch (const std::exception& error) {
      std::fprintf(stderr, "%s: %s\n", argv[i], error.what());
      return 1;
    }
  }
  std::printf("Auto, intensity 1. Shadow seed 32. Spot seed 31.\n");
  std::printf("Limits: spread <= 12 and <= half, contrast loss <= 2 %%, halo <= 3.\n");
  bool ok = real.print("Shadow photos with paper");
  ok &= copies.print("Hard-shadow copies with paper");
  ok &= realOther.print("Shadow photos without paper (grey <= 4)");
  ok &= copyOther.print("Hard-shadow copies without paper (grey <= 4)");
  std::printf("Max halo: paper %d, no paper %d. A value of -1 means no samples.\n", worst[1], worst[0]);
  ok &= halos[1].print("(c) Glare copies with paper");
  ok &= halos[0].print("(c) Glare copies without paper, same ring");
  std::printf("Max copy difference: outside %.2f, inside %.2f.\n", maximum.outside, maximum.inside);
  ok &= matches.print("(d) Hard-shadow copies with paper (outside <= 4, inside <= 12)");
  ok &= safe.print("(e) No shadow label (need 90; grey <= 4, dark drop <= 2 points, saturation drop <= 5 %)", 90);
  std::stable_sort(changes.begin(), changes.end(), [](const Change& a, const Change& b) {
    return a.score() > b.score();
  });
  std::printf("Worst 10 photos by fraction of limit:\n");
  for (size_t i = 0; i < std::min<size_t>(changes.size(), 10); i++) changes[i].print();
  ok &= times(false);
  ok &= times(true);
  return ok ? 0 : 1;
}
