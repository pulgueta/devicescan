// Host tests for the shared C++ core. No test framework: each failed check prints a line, and the
// exit code is the number of failed checks. `bun run test:native` builds and runs this file.

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <functional>
#include <limits>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <vector>

#include <sys/stat.h>
#include <unistd.h>

#include "core/choose-outline.hpp"
#include "core/codec.hpp"
#include "core/detect.hpp"
#include "core/enhance.hpp"
#include "core/exif.hpp"
#include "core/export-page.hpp"
#include "core/filter.hpp"
#include "core/orientation.hpp"
#include "core/pdf.hpp"
#include "core/perspective.hpp"
#include "core/photo.hpp"
#include "core/preview.hpp"
#include "core/process.hpp"
#include "core/resize.hpp"
#include "core/shadows.hpp"
#include "core/sharpness.hpp"
#include "core/test-photo.hpp"
// Only the declarations. codec.cpp has the implementation. The tests use the encoder directly to
// make test files, so that the test files do not depend on the code under test.
#include "vendor/stb/stb_image_write.h"

using namespace pipeline;

static int failures = 0;

#define CHECK(condition)                                                    \
  do {                                                                      \
    if (!(condition)) {                                                     \
      std::printf("  FAIL %s:%d: %s\n", __FILE__, __LINE__, #condition); \
      failures++;                                                           \
    }                                                                       \
  } while (0)

static void test(const char* name, const std::function<void()>& body) {
  int before = failures;
  try {
    body();
  } catch (const std::exception& error) {
    std::printf("  FAIL unexpected exception: %s\n", error.what());
    failures++;
  }
  std::printf("%s %s\n", failures == before ? "pass" : "FAIL", name);
}

static uint8_t* pixel(Image& image, int x, int y) { return image.row(y) + x * 3; }

static void fill(Image& image, int x0, int y0, int x1, int y1, uint8_t r, uint8_t g, uint8_t b) {
  for (int y = y0; y < y1; y++) {
    for (int x = x0; x < x1; x++) {
      uint8_t* p = pixel(image, x, y);
      p[0] = r;
      p[1] = g;
      p[2] = b;
    }
  }
}

static std::string errorOf(const std::function<void()>& body) {
  try {
    body();
  } catch (const std::exception& error) {
    return error.what();
  }
  return "";
}

static bool near(Point p, Point q) { return std::abs(p.x - q.x) < 1e-6 && std::abs(p.y - q.y) < 1e-6; }

static std::string readFile(const std::string& path) {
  std::string data;
  std::FILE* file = std::fopen(path.c_str(), "rb");
  if (file == nullptr) return data;
  char buffer[65536];
  size_t count;
  while ((count = std::fread(buffer, 1, sizeof(buffer), file)) > 0) data.append(buffer, count);
  std::fclose(file);
  return data;
}

static void writeFile(const std::string& path, const std::string& data) {
  std::FILE* file = std::fopen(path.c_str(), "wb");
  std::fwrite(data.data(), 1, data.size(), file);
  std::fclose(file);
}

static void appendTo(void* context, void* data, int size) {
  static_cast<std::string*>(context)->append(static_cast<const char*>(data), static_cast<size_t>(size));
}

// Test files come from stb_image_write directly, not from the code under test.
static std::string jpegOf(const Image& image) {
  std::string data;
  stbi_write_jpg_to_func(appendTo, &data, image.width, image.height, 3, image.pixels.get(), 95);
  return data;
}

static std::string pngOf(const uint8_t* pixels, int width, int height, int channels) {
  std::string data;
  stbi_write_png_to_func(appendTo, &data, width, height, channels, pixels, width * channels);
  return data;
}

// The data of an APP1 segment with one EXIF tag in IFD0. The arguments make damaged segments.
struct ExifFields {
  bool littleEndian = false;
  uint16_t tag = 0x0112;
  uint16_t type = 3;  // SHORT
  uint32_t count = 1;
  uint16_t value = 6;
  uint32_t ifdOffset = 8;
  uint16_t entries = 1;
};

static std::string exifData(const ExifFields& f) {
  std::string t;
  auto u16 = [&](uint16_t v) {
    if (f.littleEndian) t += {static_cast<char>(v & 0xff), static_cast<char>(v >> 8)};
    else t += {static_cast<char>(v >> 8), static_cast<char>(v & 0xff)};
  };
  auto u32 = [&](uint32_t v) {
    if (f.littleEndian) { u16(static_cast<uint16_t>(v & 0xffff)); u16(static_cast<uint16_t>(v >> 16)); }
    else { u16(static_cast<uint16_t>(v >> 16)); u16(static_cast<uint16_t>(v & 0xffff)); }
  };
  t += f.littleEndian ? "II" : "MM";
  u16(42);
  u32(f.ifdOffset);
  u16(f.entries);
  u16(f.tag);
  u16(f.type);
  u32(f.count);
  u16(f.value);
  u16(0);
  u32(0);  // No next IFD.
  return std::string("Exif\0\0", 6) + t;
}

// The data of an APP1 segment with 5 entries in IFD0, as a camera writes them: Make, Model,
// Orientation (6), XResolution (a RATIONAL value) and the pointer to the EXIF IFD. The values that
// are longer than 4 bytes follow IFD0. With `orientationLast`, the orientation entry is the last
// entry of IFD0.
static std::string cameraExifData(bool littleEndian, bool orientationLast) {
  std::string t;
  auto u16 = [&](uint16_t v) {
    if (littleEndian) t += {static_cast<char>(v & 0xff), static_cast<char>(v >> 8)};
    else t += {static_cast<char>(v >> 8), static_cast<char>(v & 0xff)};
  };
  auto u32 = [&](uint32_t v) {
    if (littleEndian) { u16(static_cast<uint16_t>(v & 0xffff)); u16(static_cast<uint16_t>(v >> 16)); }
    else { u16(static_cast<uint16_t>(v >> 16)); u16(static_cast<uint16_t>(v & 0xffff)); }
  };
  auto entry = [&](uint16_t tag, uint16_t type, uint32_t count, uint32_t value) {
    u16(tag);
    u16(type);
    u32(count);
    u32(value);
  };
  auto orientation = [&] {
    u16(0x0112);
    u16(3);  // SHORT, in the first 2 bytes of the value field.
    u32(1);
    u16(6);
    u16(0);
  };
  t += littleEndian ? "II" : "MM";
  u16(42);
  u32(8);
  // IFD0 at offset 8 has 2 + 5 * 12 + 4 = 66 bytes, thus the values start at offset 74.
  u16(5);
  entry(0x010f, 2, 6, 74);  // Make, ASCII.
  entry(0x0110, 2, 8, 80);  // Model, ASCII.
  if (!orientationLast) orientation();
  entry(0x011a, 5, 1, 88);  // XResolution, RATIONAL.
  entry(0x8769, 4, 1, 96);  // The EXIF IFD, LONG.
  if (orientationLast) orientation();
  u32(0);  // No next IFD.
  t += std::string("Phone\0", 6) + std::string("Model X\0", 8);
  u32(72);
  u32(1);
  u16(1);  // The EXIF IFD: one entry (ExifVersion, UNDEFINED) and no next IFD.
  t += littleEndian ? std::string("\x00\x90\x07\x00", 4) : std::string("\x90\x00\x00\x07", 4);
  u32(4);
  t += "0232";
  u32(0);
  return std::string("Exif\0\0", 6) + t;
}

// exifOrientation on a heap buffer of exactly the size of `data`. A std::string has spare capacity
// and a terminator after its data, thus a read past the end of a string is not an error for the
// address sanitizer. A read past the end of this buffer is.
static int exactOrientationOf(const std::string& data) {
  std::unique_ptr<uint8_t[]> buffer(new uint8_t[data.size()]);
  std::memcpy(buffer.get(), data.data(), data.size());
  return exifOrientation(buffer.get(), data.size());
}

// A JPEG segment: marker, then the length (which includes its own 2 bytes), then the data.
static std::string segment(uint8_t marker, const std::string& data, int length = -1) {
  if (length < 0) length = static_cast<int>(data.size()) + 2;
  return std::string{'\xff', static_cast<char>(marker), static_cast<char>(length >> 8), static_cast<char>(length & 0xff)} +
         data;
}

// Puts the segments after the start-of-image marker of the JPEG data.
static std::string withSegments(const std::string& jpeg, const std::string& segments) {
  return jpeg.substr(0, 2) + segments + jpeg.substr(2);
}

// The markers of a JPEG file up to the start of the image data (SOS).
static std::vector<uint8_t> markersOf(const std::string& jpeg) {
  std::vector<uint8_t> markers;
  size_t at = 2;
  while (at + 4 <= jpeg.size() && static_cast<uint8_t>(jpeg[at]) == 0xff) {
    uint8_t marker = static_cast<uint8_t>(jpeg[at + 1]);
    markers.push_back(marker);
    if (marker == 0xda) break;
    at += 2 + (static_cast<uint8_t>(jpeg[at + 2]) << 8 | static_cast<uint8_t>(jpeg[at + 3]));
  }
  return markers;
}

static uint32_t crc32(const std::string& data) {
  uint32_t crc = 0xffffffff;
  for (unsigned char c : data) {
    crc ^= c;
    for (int k = 0; k < 8; k++) crc = (crc >> 1) ^ (0xedb88320 & (0 - (crc & 1)));
  }
  return ~crc;
}

static std::string be32(uint32_t v) {
  return {static_cast<char>(v >> 24), static_cast<char>(v >> 16), static_cast<char>(v >> 8), static_cast<char>(v)};
}

static std::string pngChunk(const std::string& type, const std::string& data) {
  return be32(static_cast<uint32_t>(data.size())) + type + data + be32(crc32(type + data));
}

static std::string pngHeader(uint32_t width, uint32_t height, char bitDepth, char colourType, char interlace = 0) {
  return std::string("\x89PNG\r\n\x1a\n", 8) +
         pngChunk("IHDR", be32(width) + be32(height) + std::string{bitDepth, colourType, 0, 0, interlace});
}

// zlib data with one stored (not compressed) block. `raw` must be 65535 bytes or less.
static std::string zlibStored(const std::string& raw) {
  uint32_t a = 1, s = 0;
  for (unsigned char c : raw) {
    a = (a + c) % 65521;
    s = (s + a) % 65521;
  }
  uint16_t length = static_cast<uint16_t>(raw.size());
  std::string zlib = {'\x78', '\x01', '\x01', static_cast<char>(length & 0xff), static_cast<char>(length >> 8),
                      static_cast<char>(~length & 0xff), static_cast<char>((~length >> 8) & 0xff)};
  return zlib + raw + be32(s << 16 | a);
}

// The header needs only three bytes: the filter and two grey pixels.
// The IDAT block gives 33,816,577 zero bytes. This makes the decoder increase its buffer.
static std::string pngWithExcessData() {
  std::string zlib = "\x78\x01";
  unsigned bits = 0, count = 0;
  auto put = [&](unsigned value, unsigned length) {
    bits |= value << count;
    count += length;
    while (count >= 8) {
      zlib += static_cast<char>(bits & 255);
      bits >>= 8;
      count -= 8;
    }
  };
  put(3, 3);     // Last block, fixed Huffman codes.
  put(0x0c, 8);  // Literal zero (code 00110000, first bit first).
  constexpr unsigned matches = 131072;
  for (unsigned i = 0; i < matches; i++) {
    put(0xa3, 8);  // Symbol 285 (code 11000101): copy 258 bytes.
    put(0, 5);     // Distance 1.
  }
  put(0, 7);  // End of block.
  if (count) zlib += static_cast<char>(bits);
  // For zero bytes, the first Adler-32 sum stays at 1. The second counts the bytes.
  zlib += be32(((1 + matches * 258) % 65521) << 16 | 1);
  return pngHeader(2, 1, 8, 0) + pngChunk("IDAT", zlib) + pngChunk("IEND", "");
}

// A 16-bit RGB PNG with one colour, with stored (not compressed) zlib data.
static std::string png16Of(int width, int height, uint16_t r, uint16_t g, uint16_t b) {
  std::string raw;
  for (int y = 0; y < height; y++) {
    raw += '\0';  // Filter type 0.
    for (int x = 0; x < width; x++) {
      for (uint16_t v : {r, g, b}) raw += {static_cast<char>(v >> 8), static_cast<char>(v & 0xff)};
    }
  }
  return pngHeader(static_cast<uint32_t>(width), static_cast<uint32_t>(height), 16, 2) +
         pngChunk("IDAT", zlibStored(raw)) + pngChunk("IEND", "");
}

// A JPEG file of 16 x 16 pixels with another size and marker in its frame header: FF C0 (baseline)
// or FF C2 (progressive). Thus the decoder reads a large size, but the file is small. A quality of
// 90 or less gives 4:2:0 subsampling, and a higher quality gives no subsampling (4:4:4).
static std::string jpegWithFrame(char marker, uint16_t width, uint16_t height, int quality) {
  Image image = makeImage(16, 16);
  std::memset(image.pixels.get(), 128, 16 * 16 * 3);
  std::string data;
  stbi_write_jpg_to_func(appendTo, &data, 16, 16, 3, image.pixels.get(), quality);
  size_t frame = data.find("\xff\xc0");
  data[frame + 1] = marker;
  // After the marker: the length (2 bytes), the precision (1 byte), the height and the width.
  data.replace(frame + 5, 4, {static_cast<char>(height >> 8), static_cast<char>(height & 0xff),
                              static_cast<char>(width >> 8), static_cast<char>(width & 0xff)});
  return data;
}

// An image with a different colour in each pixel.
static Image patternImage(int width, int height) {
  Image image = makeImage(width, height);
  for (int y = 0; y < height; y++) {
    for (int x = 0; x < width; x++) {
      uint8_t* p = pixel(image, x, y);
      p[0] = static_cast<uint8_t>(x * 37 + y * 11);
      p[1] = static_cast<uint8_t>(x * 5 + y * 71);
      p[2] = static_cast<uint8_t>(x * 13 + y * 3 + 7);
    }
  }
  return image;
}

static bool sameImage(const Image& a, const Image& b) {
  return a.width == b.width && a.height == b.height &&
         std::memcmp(a.pixels.get(), b.pixels.get(), static_cast<size_t>(a.width) * a.height * 3) == 0;
}

static bool sameSize(const Image& a, const Image& b) { return a.width == b.width && a.height == b.height; }

static double peakSignalToNoise(const Image& a, const Image& b) {
  if (!sameSize(a, b)) return -INFINITY;
  size_t count = static_cast<size_t>(a.width) * a.height * 3;
  double sum = 0;
  for (size_t i = 0; i < count; i++) {
    double difference = a.row(0)[i] - b.row(0)[i];
    sum += difference * difference;
  }
  return sum > 0 ? 10 * std::log10(255.0 * 255 * count / sum) : INFINITY;
}

static double meanDifference(const Image& a, const Image& b) {
  double sum = 0;
  size_t count = static_cast<size_t>(a.width) * a.height * 3;
  for (size_t i = 0; i < count; i++) sum += std::abs(a.pixels.get()[i] - b.pixels.get()[i]);
  return sum / count;
}

static bool isColour(Image& image, int x, int y, int r, int g, int b) {
  uint8_t* p = pixel(image, x, y);
  return std::abs(p[0] - r) < 40 && std::abs(p[1] - g) < 40 && std::abs(p[2] - b) < 40;
}

static std::vector<std::string> filesIn(const std::string& folder) {
  std::vector<std::string> names;
  for (const auto& entry : std::filesystem::directory_iterator(folder)) names.push_back(entry.path().filename());
  return names;
}

static long long msSince(std::chrono::steady_clock::time_point start) {
  return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - start).count();
}

// A deterministic pseudo-random sequence for the detector tests.
struct Random {
  uint32_t state;
  uint32_t next() {
    state = state * 1664525u + 1013904223u;
    return state >> 8;
  }
  // A value from `low` to `high`, both included.
  int between(int low, int high) { return low + static_cast<int>(next() % static_cast<uint32_t>(high - low + 1)); }
};

static double turn(Point a, Point b, Point p) { return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); }

// True when `p` is in the convex quadrilateral (clockwise on the screen).
static bool isInQuad(const Quad& q, Point p) {
  return turn(q.topLeft, q.topRight, p) >= 0 && turn(q.topRight, q.bottomRight, p) >= 0 &&
         turn(q.bottomRight, q.bottomLeft, p) >= 0 && turn(q.bottomLeft, q.topLeft, p) >= 0;
}

// A gray scene: each quadrilateral in `pages` has the level `page`, the remainder has the level
// `background`. The edges have 4 x 4 samples for each pixel, as in a camera photo.
static Image sceneImage(int width, int height, const std::vector<Quad>& pages, int page, int background) {
  Image image = makeImage(width, height);
  for (int y = 0; y < height; y++) {
    for (int x = 0; x < width; x++) {
      int inside = 0;
      for (int sy = 0; sy < 4; sy++) {
        for (int sx = 0; sx < 4; sx++) {
          Point p{x + (sx + 0.5) / 4, y + (sy + 0.5) / 4};
          if (std::any_of(pages.begin(), pages.end(), [&](const Quad& q) { return isInQuad(q, p); })) inside++;
        }
      }
      auto level = static_cast<uint8_t>((page * inside + background * (16 - inside) + 8) / 16);
      std::memset(pixel(image, x, y), level, 3);
    }
  }
  return image;
}

static Image sceneImage(int width, int height, const Quad& page, int pageLevel, int background) {
  return sceneImage(width, height, std::vector<Quad>{page}, pageLevel, background);
}

// Adds a value from -amplitude to +amplitude to each pixel.
static void addNoise(Image& image, int amplitude, uint32_t seed) {
  Random random{seed};
  for (int y = 0; y < image.height; y++) {
    uint8_t* row = image.row(y);
    for (int i = 0; i < image.width * 3; i++) {
      row[i] = static_cast<uint8_t>(std::clamp(row[i] + random.between(-amplitude, amplitude), 0, 255));
    }
  }
}

// Dark lines of text in the page, as in a printed page.
static void addText(Image& image, const Quad& page) {
  for (int y = 0; y < image.height; y++) {
    for (int x = 0; x < image.width; x++) {
      Point p{x + 0.5, y + 0.5};
      Quad inner{{page.topLeft.x * 0.85 + page.bottomRight.x * 0.15, page.topLeft.y * 0.85 + page.bottomRight.y * 0.15},
                 {page.topRight.x * 0.85 + page.bottomLeft.x * 0.15, page.topRight.y * 0.85 + page.bottomLeft.y * 0.15},
                 {page.bottomRight.x * 0.85 + page.topLeft.x * 0.15, page.bottomRight.y * 0.85 + page.topLeft.y * 0.15},
                 {page.bottomLeft.x * 0.85 + page.topRight.x * 0.15, page.bottomLeft.y * 0.85 + page.topRight.y * 0.15}};
      if (isInQuad(inner, p) && (y / 4) % 3 == 0 && (x / 9) % 5 != 4) std::memset(pixel(image, x, y), 40, 3);
    }
  }
}

// A rectangle of `width` x `height` that turns `degrees` clockwise on the screen around its centre.
static Quad turnedRectangle(double cx, double cy, double width, double height, double degrees) {
  double a = degrees * M_PI / 180, c = std::cos(a), s = std::sin(a);
  auto at = [&](double dx, double dy) { return Point{cx + dx * c - dy * s, cy + dx * s + dy * c}; };
  return {at(-width / 2, -height / 2), at(width / 2, -height / 2), at(width / 2, height / 2), at(-width / 2, height / 2)};
}

// The largest distance between two corners of the same name.
static double cornerError(const Quad& a, const Quad& b) {
  auto d = [](Point p, Point q) { return std::hypot(p.x - q.x, p.y - q.y); };
  return std::max({d(a.topLeft, b.topLeft), d(a.topRight, b.topRight), d(a.bottomRight, b.bottomRight),
                   d(a.bottomLeft, b.bottomLeft)});
}

// Prints the result, so that a failed check shows the corners.
static void printDetection(const char* name, const Detection& d) {
  std::printf("  info: %s: found %d, confidence %.2f, corners (%.1f, %.1f) (%.1f, %.1f) (%.1f, %.1f) (%.1f, %.1f)\n",
              name, d.found ? 1 : 0, d.confidence, d.corners.topLeft.x, d.corners.topLeft.y, d.corners.topRight.x,
              d.corners.topRight.y, d.corners.bottomRight.x, d.corners.bottomRight.y, d.corners.bottomLeft.x,
              d.corners.bottomLeft.y);
}

// The checks for each outline that the detector gives: cropPage accepts the corners, and the
// confidence is in range.
static bool isValidDetection(const Detection& d, int width, int height) {
  if (!(d.confidence >= 0 && d.confidence <= 1)) return false;
  if (!d.found) return true;
  if (d.confidence < kMinConfidence) return false;
  return errorOf([&] { checkCorners(d.corners, width, height); }).empty();
}

// The detector must find `page` with each corner in `tolerance` pixels.
static void checkFinds(const char* name, const Image& image, const Quad& page, double tolerance) {
  Detection d = detectPage(image);
  printDetection(name, d);
  CHECK(d.found);
  CHECK(isValidDetection(d, image.width, image.height));
  if (d.found) CHECK(cornerError(d.corners, page) < tolerance);
}

// A camera frame in memory: the gray pixels of the upright image `upright` (one channel of an image
// with three equal channels), turned so that a clockwise turn of `rotation` degrees makes them
// upright again, with `padding` bytes of other values at the end of each row.
struct TestFrame {
  std::vector<uint8_t> bytes;
  GrayFrame frame;
};

static TestFrame frameOf(const Image& upright, int rotation, int padding) {
  bool swap = rotation == 90 || rotation == 270;
  int width = swap ? upright.height : upright.width, height = swap ? upright.width : upright.height;
  int stride = width + padding;
  TestFrame t;
  t.bytes.assign(static_cast<size_t>(stride) * height, 0);
  Random random{static_cast<uint32_t>(rotation + padding)};
  for (auto& b : t.bytes) b = static_cast<uint8_t>(random.between(0, 255));
  for (int y = 0; y < height; y++) {
    for (int x = 0; x < width; x++) {
      // The upright pixel that the clockwise turn moves to (x, y) of the memory frame is the inverse.
      int ux = x, uy = y;
      if (rotation == 90) ux = height - 1 - y, uy = x;
      if (rotation == 180) ux = width - 1 - x, uy = height - 1 - y;
      if (rotation == 270) ux = y, uy = width - 1 - x;
      t.bytes[static_cast<size_t>(y) * stride + x] = upright.row(uy)[ux * 3];
    }
  }
  t.frame = GrayFrame{t.bytes.data(), t.bytes.size(), width, height, stride, rotation};
  return t;
}

// A box blur with a radius of `radius` pixels (a square of 2 x radius + 1 pixels), on the three
// channels. At the image border, the square has only the pixels in the image.
static Image boxBlurred(const Image& image, int radius) {
  Image out = makeImage(image.width, image.height);
  for (int y = 0; y < image.height; y++) {
    for (int x = 0; x < image.width; x++) {
      for (int c = 0; c < 3; c++) {
        int sum = 0, count = 0;
        for (int dy = -radius; dy <= radius; dy++) {
          for (int dx = -radius; dx <= radius; dx++) {
            int sx = x + dx, sy = y + dy;
            if (sx < 0 || sy < 0 || sx >= image.width || sy >= image.height) continue;
            sum += image.row(sy)[sx * 3 + c];
            count++;
          }
        }
        out.row(y)[x * 3 + c] = static_cast<uint8_t>((sum + count / 2) / count);
      }
    }
  }
  return out;
}

// The corners from pixels of an upright image of `width` x `height` to the parts from 0 to 1.
static Quad normalizedQuad(const Quad& q, int width, int height) {
  auto n = [&](Point p) { return Point{p.x / width, p.y / height}; };
  return {n(q.topLeft), n(q.topRight), n(q.bottomRight), n(q.bottomLeft)};
}

// A page with text on a darker background, with the noise of a camera, and the same gray value in
// the three channels.
static Image pageScene(int width, int height, const Quad& page, uint32_t seed) {
  Image image = sceneImage(width, height, page, 225, 70);
  addText(image, page);
  addNoise(image, 4, seed);
  for (int y = 0; y < image.height; y++) {
    for (int x = 0; x < image.width; x++) std::memset(pixel(image, x, y), pixel(image, x, y)[0], 3);
  }
  return image;
}

// Each pixel of `image` becomes a square of `factor` x `factor` pixels.
static Image enlarged(const Image& image, int factor) {
  Image out = makeImage(image.width * factor, image.height * factor);
  for (int y = 0; y < out.height; y++) {
    for (int x = 0; x < out.width; x++) std::memcpy(pixel(out, x, y), image.row(y / factor) + (x / factor) * 3, 3);
  }
  return out;
}

static bool sameDetection(const Detection& a, const Detection& b) {
  return a.found == b.found && a.confidence == b.confidence && a.corners.topLeft.x == b.corners.topLeft.x &&
         a.corners.topLeft.y == b.corners.topLeft.y && a.corners.topRight.x == b.corners.topRight.x &&
         a.corners.topRight.y == b.corners.topRight.y && a.corners.bottomRight.x == b.corners.bottomRight.x &&
         a.corners.bottomRight.y == b.corners.bottomRight.y && a.corners.bottomLeft.x == b.corners.bottomLeft.x &&
         a.corners.bottomLeft.y == b.corners.bottomLeft.y;
}

// True when a segment lies along the side from `a` to `b`: each end is `tolerance` pixels or less
// from the line of the side, and the segment covers the side from 10 % to 90 % of its length but
// does not go past a corner by more than 5 % of it.
static bool hasSegmentOnSide(const std::vector<Segment>& segments, Point a, Point b, double tolerance) {
  double length = std::hypot(b.x - a.x, b.y - a.y);
  double ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
  return std::any_of(segments.begin(), segments.end(), [&](const Segment& s) {
    auto offset = [&](Point p) { return std::abs((p.x - a.x) * uy - (p.y - a.y) * ux); };
    auto along = [&](Point p) { return ((p.x - a.x) * ux + (p.y - a.y) * uy) / length; };
    double first = std::min(along(s.start), along(s.end)), last = std::max(along(s.start), along(s.end));
    return offset(s.start) <= tolerance && offset(s.end) <= tolerance && first <= 0.1 && last >= 0.9 &&
           first >= -0.05 && last <= 1.05;
  });
}

// A gray image with the level 225 where `isPage` is true and 70 elsewhere.
static GrayImage grayScene(int width, int height, const std::function<bool(int, int)>& isPage) {
  GrayImage image{width, height, std::vector<uint8_t>(static_cast<size_t>(width) * height, 70)};
  for (int y = 0; y < height; y++) {
    for (int x = 0; x < width; x++) {
      if (isPage(x, y)) image.pixels[static_cast<size_t>(y) * width + x] = 225;
    }
  }
  return image;
}

// The segments with the two ends 1 pixel or less from the row `y`.
static std::vector<Segment> segmentsOnRow(const std::vector<Segment>& segments, double y) {
  std::vector<Segment> row;
  for (const Segment& s : segments) {
    if (std::abs(s.start.y - y) <= 1 && std::abs(s.end.y - y) <= 1) row.push_back(s);
  }
  return row;
}

// True when the segment goes from x = `a` to x = `b` (in one of the two directions), each end
// `tolerance` pixels or less from its place.
static bool spans(const Segment& s, double a, double b, double tolerance) {
  double first = std::min(s.start.x, s.end.x), last = std::max(s.start.x, s.end.x);
  return std::abs(first - a) <= tolerance && std::abs(last - b) <= tolerance;
}

// stb writes three components, even for grey input. Keep its tables and use one grey block.
// The luminance codes for zero DC and end of block are 00 and 1010. Two 1 bits fill the byte.
static std::string greyJpeg() {
  std::string jpeg = encodeJpeg(patternImage(8, 8), 90);
  size_t tables = jpeg.find("\xff\xc4");
  return jpeg.substr(0, jpeg.find("\xff\xc0")) +
         segment(0xc0, {8, 0, 8, 0, 8, 1, 1, 0x11, 0}) +
         jpeg.substr(tables, jpeg.find("\xff\xda") - tables) +
         segment(0xda, {1, 1, 0, 0, 63, 0}) + "\x2b\xff\xd9";
}

static void checkPdfOffsets(const std::string& pdf) {
  size_t start = pdf.rfind("startxref\n");
  CHECK(start != std::string::npos);
  if (start == std::string::npos) return;
  size_t table = std::stoull(pdf.substr(start + 10));
  CHECK(pdf.compare(table, 7, "xref\n0 ") == 0);
  size_t count = std::stoull(pdf.substr(table + 7));
  CHECK(count > 2);
  CHECK(pdf.find("/Size " + std::to_string(count), table) != std::string::npos);
  size_t entry = pdf.find('\n', table + 7) + 1;
  CHECK(pdf.substr(entry, 18) == "0000000000 65535 f");
  for (size_t n = 1; n < count; n++) {
    entry += 20;
    std::string offset = pdf.substr(entry, 10);
    CHECK(offset.find_first_not_of("0123456789") == std::string::npos);
    CHECK(pdf.substr(entry + 10, 8) == " 00000 n");
    CHECK(pdf.substr(std::stoull(offset)).starts_with(std::to_string(n) + " 0 obj\n"));
  }
  CHECK(pdf.substr(entry + 20).starts_with("trailer\n"));
}

int main() {
  test("the PNG encoder keeps all RGB pixels and checks the edge limit", [] {
    Image image = patternImage(37, 19);
    encodePng(image, "build/rgb.png");
    CHECK(readFile("build/rgb.png").starts_with("\x89PNG\r\n\x1a\n"));
    CHECK(sameImage(image, decodeImage("build/rgb.png").image));
    CHECK(!errorOf([] { encodePng(makeImage(65536, 1), "build/wide.png"); }).empty());
  });

  test("an export fits both limits, keeps the aspect and does not enlarge the page", [] {
    std::string source = "build/source.jpg";
    std::string output = "build/export.jpg";
    writeFile(source, withSegments(encodeJpeg(patternImage(320, 160), 95),
                                   segment(0xe1, "Exif") + segment(0xfe, "private")));
    auto high = exportPage(source, output, 150, 60, "jpeg", 90);
    CHECK(high.width == 120 && high.height == 60);
    CHECK(high.bytes == readFile(output).size());
    Image jpeg = decodeImage(output).image;
    CHECK(jpeg.width == 120 && jpeg.height == 60);
    for (auto marker : markersOf(readFile(output))) CHECK(marker != 0xe1 && marker != 0xfe);
    auto low = exportPage(source, output, 150, 60, "jpeg", 40);
    CHECK(low.bytes == readFile(output).size() && low.bytes < high.bytes);
    auto full = exportPage(source, output, 500, 500, "jpeg", 100);
    CHECK(full.width == 320 && full.height == 160);
    auto png = exportPage(source, "build/export.png", 90, 200, "png", 1);
    CHECK(png.width == 90 && png.height == 45);
    CHECK(png.bytes == readFile("build/export.png").size());
    CHECK(readFile("build/export.png").starts_with("\x89PNG"));
    Image decoded = decodeImage("build/export.png").image;
    CHECK(decoded.width == png.width && decoded.height == png.height);
  });

  test("an export refuses bad limits, format, quality or input", [] {
    std::string source = "build/valid.jpg";
    encodeJpeg(patternImage(8, 8), source, 90);
    auto refuses = [&](double w, double h, const std::string& format, double quality) {
      CHECK(!errorOf([&] { exportPage(source, "build/bad.jpg", w, h, format, quality); }).empty());
    };
    refuses(0, 10, "jpeg", 90);
    refuses(5, -1, "png", 90);
    refuses(INFINITY, 10, "jpeg", 90);
    refuses(10, 10, "gif", 90);
    refuses(10, 10, "jpeg", 0);
    refuses(10, 10, "jpeg", 101);
    refuses(10, 10, "png", NAN);
    writeFile(source, "not an image");
    refuses(10, 10, "jpeg", 90);
  });

  test("a PDF keeps both JPEG streams in order, fits the pages on white paper and has only a title", [] {
    std::string rgb = encodeJpeg(patternImage(32, 16), 90);
    std::string grey = greyJpeg();
    writeFile("build/colour.jpg", rgb);
    writeFile("build/grey.jpg", grey);
    CHECK(decodeImage("build/grey.jpg").image.width == 8);
    std::filesystem::create_directories("build/pdf");
    std::string output = "build/pdf/pages.pdf";
    auto bytes = writePdf({{"build/colour.jpg", 600, 800}, {"build/grey.jpg", 510.5, 510.5}},
                          "Scan é 📄", output);
    std::string pdf = readFile(output);
    CHECK(bytes == pdf.size());
    CHECK(pdf.starts_with("%PDF-1.4\n%"));
    CHECK(pdf.ends_with("%%EOF\n"));
    CHECK(pdf.find("/Count 2") != std::string::npos);
    CHECK(pdf.find("/MediaBox [0 0 600 800]") < pdf.find("/MediaBox [0 0 510.5 510.5]"));
    CHECK(pdf.find("/MediaBox [0 0 510.5 510.5]") != std::string::npos);
    CHECK(pdf.find("stream\n1 g\n0 0 600 800 re\nf\nq\n600 0 0 300 0 250 cm\n/Im Do\nQ\n\nendstream") !=
          std::string::npos);
    CHECK(pdf.find("stream\n1 g\n0 0 510.5 510.5 re\nf\nq\n510.5 0 0 510.5 0 0 cm\n/Im Do\nQ\n\nendstream") !=
          std::string::npos);
    CHECK(pdf.find("stream\n" + rgb + "\nendstream") < pdf.find("stream\n" + grey + "\nendstream"));
    CHECK(pdf.find("stream\n" + grey + "\nendstream") != std::string::npos);
    CHECK(pdf.find("/Filter /DCTDecode") != std::string::npos);
    CHECK(pdf.find("/DeviceRGB") != std::string::npos);
    CHECK(pdf.find("/DeviceGray") != std::string::npos);
    CHECK(pdf.find("/Title <FEFF005300630061006E002000E90020D83DDCC4>") != std::string::npos);
    for (auto key : {"/Producer", "/Creator", "/Author", "/CreationDate", "/ModDate", "/ID", "/Metadata"}) {
      CHECK(pdf.find(key) == std::string::npos);
    }
    checkPdfOffsets(pdf);
    CHECK(filesIn("build/pdf") == std::vector<std::string>{"pages.pdf"});
  });

  test("a PDF failure keeps the old file and removes the temporary file", [] {
    std::filesystem::create_directories("build/pdf-failure");
    std::string output = "build/pdf-failure/old.pdf";
    writeFile(output, "old");
    PdfPage page{"build/page.jpg", 100, 200};
    encodeJpeg(patternImage(16, 16), page.jpegPath, 90);
    CHECK(!errorOf([&] { writePdf({}, "", output); }).empty());
    for (double size : {0.0, -1.0, double(NAN), double(INFINITY)}) {
      CHECK(!errorOf([&] { writePdf({{page.jpegPath, size, 200}}, "", output); }).empty());
      CHECK(!errorOf([&] { writePdf({{page.jpegPath, 100, size}}, "", output); }).empty());
    }
    for (auto title : {"\xc0\x80", "\xe0\x80\x80", "\xed\xa0\x80", "\xf4\x90\x80\x80", "\xf0\x90"}) {
      CHECK(!errorOf([&] { writePdf({page}, title, output); }).empty());
    }
    encodePng(patternImage(8, 8), "build/not-jpeg.png");
    CHECK(!errorOf([&] { writePdf({page, {"build/not-jpeg.png", 100, 200}}, "", output); }).empty());
    std::string four = readFile(page.jpegPath);
    four.replace(four.find("\xff\xc0"), 19, segment(0xc0, {8, 0, 8, 0, 8, 4, 1, 17, 0, 2, 17, 0,
                                                          3, 17, 0, 4, 17, 0}));
    writeFile(page.jpegPath, four);
    CHECK(!errorOf([&] { writePdf({page}, "", output); }).empty());
    CHECK(readFile(output) == "old");
    CHECK(filesIn("build/pdf-failure") == std::vector<std::string>{"old.pdf"});
  });

  test("an identity quadrilateral keeps the pixels", [] {
    Image source = makeImage(64, 48);
    for (int y = 0; y < 48; y++) {
      for (int x = 0; x < 64; x++) {
        uint8_t* p = pixel(source, x, y);
        p[0] = static_cast<uint8_t>(x * 4);
        p[1] = static_cast<uint8_t>(y * 5);
        p[2] = static_cast<uint8_t>((x * 7 + y * 3) % 256);
      }
    }

    Image output = correctPerspective(source, {{0, 0}, {64, 0}, {64, 48}, {0, 48}});

    CHECK(output.width == 64);
    CHECK(output.height == 48);
    CHECK(std::memcmp(output.pixels.get(), source.pixels.get(), 64 * 48 * 3) == 0);
  });

  test("a known quadrilateral maps its corners to the output corners", [] {
    Quad quad{{100, 50}, {500, 80}, {520, 400}, {80, 380}};

    Size size = outputSize(quad);
    Homography toSource = outputToSource(quad, size);

    // The longer edge in each direction: |BR - BL| = 440.45 and |BL - TL| = 330.61.
    CHECK(size.width == 440);
    CHECK(size.height == 331);
    double w = size.width;
    double h = size.height;
    CHECK(near(toSource.map({0, 0}), quad.topLeft));
    CHECK(near(toSource.map({w, 0}), quad.topRight));
    CHECK(near(toSource.map({w, h}), quad.bottomRight));
    CHECK(near(toSource.map({0, h}), quad.bottomLeft));

    // A colour mark at each corner of the quadrilateral goes to the same output corner.
    Image source = makeImage(600, 450);
    fill(source, 0, 0, 600, 450, 0, 0, 0);
    fill(source, 95, 45, 105, 55, 255, 0, 0);
    fill(source, 495, 75, 505, 85, 0, 255, 0);
    fill(source, 515, 395, 525, 405, 0, 0, 255);
    fill(source, 75, 375, 85, 385, 255, 255, 0);
    Image output = correctPerspective(source, quad);
    CHECK(std::memcmp(pixel(output, 0, 0), "\xff\x00\x00", 3) == 0);
    CHECK(std::memcmp(pixel(output, output.width - 1, 0), "\x00\xff\x00", 3) == 0);
    CHECK(std::memcmp(pixel(output, output.width - 1, output.height - 1), "\x00\x00\xff", 3) == 0);
    CHECK(std::memcmp(pixel(output, 0, output.height - 1), "\xff\xff\x00", 3) == 0);
  });

  test("a corner outside the image gives a clear error", [] {
    Image source = makeImage(100, 80);
    std::string error = errorOf([&] { correctPerspective(source, {{0, 0}, {101, 0}, {100, 80}, {0, 80}}); });
    CHECK(error == "Corner (101, 0) is outside the image (100 x 80).");
  });

  test("crossed corners give a clear error", [] {
    Image source = makeImage(100, 80);
    std::string error = errorOf([&] { correctPerspective(source, {{0, 0}, {100, 80}, {100, 0}, {0, 80}}); });
    CHECK(error == "The corners do not make a convex quadrilateral.");
  });

  test("mirrored corners give a clear error", [] {
    Image source = makeImage(100, 80);
    std::string error = errorOf([&] { correctPerspective(source, {{0, 0}, {0, 80}, {100, 80}, {100, 0}}); });
    CHECK(error ==
          "The corners are in mirrored order. The order must be top-left, top-right, bottom-right, bottom-left.");
  });

  test("collinear corners give a clear error", [] {
    Image source = makeImage(100, 80);
    std::string error = errorOf([&] { correctPerspective(source, {{0, 0}, {50, 0}, {100, 0}, {0, 80}}); });
    CHECK(error == "The corners do not make a convex quadrilateral.");
  });

  test("a NaN corner gives a clear error", [] {
    Image source = makeImage(100, 80);
    std::string error = errorOf([&] { correctPerspective(source, {{NAN, 0}, {100, 0}, {100, 80}, {0, 80}}); });
    CHECK(error == "Corner (nan, 0) is outside the image (100 x 80).");
  });

  test("a page smaller than 1 pixel gives a clear error", [] {
    Image source = makeImage(100, 80);
    std::string error =
        errorOf([&] { correctPerspective(source, {{0, 0}, {0.4, 0}, {0.4, 0.4}, {0, 0.4}}); });
    CHECK(error == "The image size 0 x 0 is not valid. The width and the height must be 1 pixel or more.");
  });

  test("an image size less than 1 pixel or more than 64 megapixels gives a clear error", [] {
    CHECK(errorOf([] { makeImage(0, 10); }) ==
          "The image size 0 x 10 is not valid. The width and the height must be 1 pixel or more.");
    CHECK(errorOf([] { makeImage(10, -1); }) ==
          "The image size 10 x -1 is not valid. The width and the height must be 1 pixel or more.");
    // The pixel count is calculated in 64 bits, so that it does not wrap on a 32-bit system.
    CHECK(errorOf([] { makeImage(70000, 70000); }) ==
          "The image size 70000 x 70000 is too large. The maximum is 64 megapixels.");
    CHECK(errorOf([] { makeImage(8001, 8000); }) ==
          "The image size 8001 x 8000 is too large. The maximum is 64 megapixels.");
  });

  test("a page larger than 64 megapixels gives a clear error", [] {
    // The source has 51.8 megapixels. The edges of this quadrilateral give a page of 8050 x 8050.
    // The memory of the source stays unused, because the check stops before the first pixel.
    Image source = makeImage(7200, 7200);
    std::string error =
        errorOf([&] { correctPerspective(source, {{0, 0}, {7200, 3600}, {7200, 7200}, {3600, 7200}}); });
    CHECK(error == "The image size 8050 x 8050 is too large. The maximum is 64 megapixels.");
  });

  test("a JPEG file larger than 64 megapixels gives a clear error before the decoder reads the pixels", [] {
    Image image = makeImage(16, 16);
    fill(image, 0, 0, 16, 16, 128, 128, 128);
    encodeJpeg(image, "build/large-header.jpg", 90);

    // Change the size in the frame header (marker FF C0) to 10000 x 10000.
    std::FILE* file = std::fopen("build/large-header.jpg", "r+b");
    std::string bytes(4096, '\0');
    bytes.resize(std::fread(bytes.data(), 1, bytes.size(), file));
    size_t frame = bytes.find("\xff\xc0");
    CHECK(frame != std::string::npos);
    const unsigned char size[] = {0x27, 0x10, 0x27, 0x10};
    std::fseek(file, static_cast<long>(frame + 5), SEEK_SET);
    std::fwrite(size, 1, sizeof(size), file);
    std::fclose(file);

    std::string error = errorOf([] { decodeImage("build/large-header.jpg"); });
    CHECK(error == "The image size 10000 x 10000 is too large. The maximum is 64 megapixels.");
    std::remove("build/large-header.jpg");
  });

  test("the enhancement makes a grey page white and keeps dark text dark", [] {
    // A warm grey page with a brightness gradient from left to right, and lines of dark text.
    Image page = makeImage(800, 600);
    for (int y = 0; y < 600; y++) {
      for (int x = 0; x < 800; x++) {
        double light = 0.55 + 0.35 * x / 800.0;
        bool isText = y % 40 >= 20 && y % 40 < 28 && x % 100 < 70;
        uint8_t* p = pixel(page, x, y);
        p[0] = static_cast<uint8_t>((isText ? 40 : 200) * light);
        p[1] = static_cast<uint8_t>((isText ? 38 : 185) * light);
        p[2] = static_cast<uint8_t>((isText ? 35 : 150) * light);
      }
    }

    enhance(page);

    int greyPaper = 0;
    int lightText = 0;
    for (int y = 0; y < 600; y++) {
      for (int x = 0; x < 800; x++) {
        bool isText = y % 40 >= 20 && y % 40 < 28 && x % 100 < 70;
        uint8_t* p = pixel(page, x, y);
        int darkest = std::min({p[0], p[1], p[2]});
        int lightest = std::max({p[0], p[1], p[2]});
        if (!isText && darkest < 245) greyPaper++;
        if (isText && lightest > 60) lightText++;
      }
    }
    CHECK(greyPaper == 0);
    CHECK(lightText == 0);
  });

  test("with shadow removal off, all seven filters keep the old bytes", [] {
    // Each entry gives the RGB values of the two paper areas and the two marks on them.
    auto sample = [](const uint8_t (&rgb)[12]) {
      Image image = makeImage(128, 64);
      for (int y = 0; y < 64; y++) {
        for (int x = 0; x < 128; x++) {
          int area = (y >= 56 ? 2 : 0) + (x >= 64 ? 1 : 0);
          std::memcpy(pixel(image, x, y), rgb + 3 * area, 3);
        }
      }
      return image;
    };
    const uint8_t input[] = {100, 96, 92, 200, 192, 184, 25, 21, 18, 162, 75, 48};
    // Output of the filters at 073dc09.
    auto check = [&](const char* filter, const uint8_t (&expected)[12]) {
      Image page = sample(input);
      applyFilter(page, filter, 1, false);
      CHECK(sameImage(page, sample(expected)));
    };
    check("auto", {96, 96, 96, 255, 255, 255, 0, 0, 0, 216, 53, 2});
    check("colour", {96, 96, 96, 255, 255, 255, 0, 0, 0, 216, 53, 2});
    check("greyscale", {96, 96, 96, 255, 255, 255, 0, 0, 0, 96, 96, 96});
    check("black-and-white", {0, 0, 0, 255, 255, 255, 0, 0, 0, 0, 0, 0});
    check("original", input);
    check("whiteboard", {96, 96, 96, 255, 255, 255, 0, 0, 0, 216, 0, 0});
    check("faded-text", {0, 0, 0, 248, 248, 248, 0, 0, 0, 128, 0, 0});
  });

  test("letters across a hard shadow edge keep their ink level and width", [] {
    Image page = makeImage(640, 480);
    fill(page, 0, 0, 307, 480, 100, 100, 100);
    fill(page, 307, 0, 640, 480, 200, 200, 200);
    // Two equal stems and one bar form an H across the edge.
    fill(page, 300, 200, 303, 220, 45, 45, 45);
    fill(page, 311, 200, 314, 220, 90, 90, 90);
    fill(page, 303, 208, 307, 211, 45, 45, 45);
    fill(page, 307, 208, 311, 211, 90, 90, 90);
    correctShadows(page);
    int ink[2]{}, width[2]{};
    for (int x = 300; x < 314; x++) {
      for (int y = 200; y < 220; y++) {
        int value = *pixel(page, x, y);
        if (x < 303 || x >= 311 || (y >= 208 && y < 211)) ink[x >= 307] += value;
        if (y == 204) width[x >= 307] += value < 140;
      }
    }
    CHECK(std::abs(ink[0] - ink[1]) <= 5 * 72);
    CHECK(width[0] == 3 && width[1] == 3);
    // Measure the bar on the two sides of the edge, not only at the stems.
    for (int x = 303; x < 311; x++) {
      int thickness = 0;
      for (int y = 200; y < 220; y++) thickness += *pixel(page, x, y) < 140;
      CHECK(thickness == 3);
    }
  });

  test("a diagonal shadow edge has no steps on the paper between text lines", [] {
    Image page = makeImage(960, 720);
    auto edge = [](int y) { return 280 + y / 3; };
    for (int y = 0; y < page.height; y++) {
      for (int x = 0; x < page.width; x++) {
        // The paper goes from 100 to 200 in ten pixels.
        int level = 150 + 10 * std::clamp(x - edge(y), -5, 5);
        bool line = x > 120 && x < 840 && y % 40 >= 16 && y % 40 < 28;
        bool ink = line && (x % 12 < 2 || y % 40 == 21);
        std::fill_n(pixel(page, x, y), 3, ink ? level / 3 : level);
      }
    }
    correctShadows(page);
    int largestStep = 0, lightest = 0, darkest = 255;
    for (int y = 40; y < page.height - 40; y++) {
      if (y % 40 >= 12) continue;
      for (int x = edge(y) - 24; x <= edge(y) + 24; x++) {
        int paper = *pixel(page, x, y);
        lightest = std::max(lightest, paper);
        darkest = std::min(darkest, paper);
        largestStep = std::max({largestStep, std::abs(paper - *pixel(page, x + 1, y)),
                                std::abs(paper - *pixel(page, x, y + 1))});
      }
    }
    CHECK(largestStep <= 10 + 2);
    CHECK(lightest <= 200 + 2);
    CHECK(darkest >= 200 - 12);
  });

  test("thin light strokes in a shadow stay below the paper level", [] {
    Image page = makeImage(640, 480);
    fill(page, 0, 0, 307, 480, 100, 100, 100);
    fill(page, 307, 0, 640, 480, 200, 200, 200);
    fill(page, 80, 204, 306, 205, 88, 88, 88);
    correctShadows(page);
    int contrast = 255;
    for (int x = 80; x < 306; x++) {
      contrast = std::min(contrast, *pixel(page, x, 202) - *pixel(page, x, 204));
    }
    CHECK(contrast >= 18);
  });

  test("a light blue chart gets the shadow gain without a change of colour", [] {
    Image page = makeImage(640, 480);
    fill(page, 0, 0, 307, 480, 100, 100, 100);
    fill(page, 307, 0, 640, 480, 200, 200, 200);
    fill(page, 60, 80, 260, 320, 68, 88, 100);
    correctShadows(page);
    auto p = pixel(page, 160, 200);
    CHECK(std::abs(p[0] - 136) <= 3 && std::abs(p[1] - 176) <= 3 && std::abs(p[2] - 200) <= 3);
    CHECK(std::abs(100 * p[0] - 68 * p[2]) <= 100);
  });

  test("the shadow step never decreases a channel", [] {
    Image page = makeImage(640, 480);
    fill(page, 0, 0, 307, 480, 100, 100, 100);
    fill(page, 307, 0, 640, 480, 200, 200, 200);
    for (int x = 0; x < 640; x++) {
      fill(page, x, 220, x + 1, 240, x % 256, 255 - x % 256, 96);
    }
    auto p = page.row(0);
    std::vector<uint8_t> before(p, p + 640 * 480 * 3);
    correctShadows(page);
    CHECK(*pixel(page, 100, 100) > 100);
    CHECK(std::equal(before.begin(), before.end(), p, std::less_equal<int>()));
  });

  test("shadow removal keeps the paper white up to a sharp edge and keeps the text dark", [] {
    Image page = makeImage(640, 480);
    for (int y = 0; y < page.height; y++) {
      for (int x = 0; x < page.width; x++) {
        int level = y % 32 < 4 ? 40 : 200;
        std::fill_n(pixel(page, x, y), 3, x < 307 ? level / 2 : level);
      }
    }
    applyFilter(page, "auto", 1, true);
    int paper = 255, text = 0;
    for (int y = 0; y < page.height; y++) {
      for (int x = 0; x < page.width; x++) {
        int level = *pixel(page, x, y);
        if (y % 32 < 4) text = std::max(text, level);
        else paper = std::min(paper, level);
      }
    }
    CHECK(paper >= 243);
    CHECK(text <= 30);
  });

  test("shadow removal keeps the dark blue background behind white letters", [] {
    Image page = makeImage(640, 480);
    fill(page, 0, 0, 640, 480, 210, 210, 210);
    fill(page, 40, 40, 600, 440, 24, 46, 96);
    for (int y = 60; y < 420; y += 48) {
      for (int x = 60; x < 580; x += 48) {
        fill(page, x, y, x + 8, y + 24, 225, 225, 225);
        fill(page, x, y + 16, x + 20, y + 24, 225, 225, 225);
      }
    }
    applyFilter(page, "auto", 1, true);
    int dark = 0;
    for (int y = 40; y < 440; y++) {
      for (int x = 40; x < 600; x++) dark += pixel(page, x, y)[1] < 128;
    }
    CHECK(dark > 0.8 * 560 * 400);
    CHECK(*pixel(page, 61, 61) >= 240);
  });

  test("shadow removal keeps the colour of a yellow box on white paper", [] {
    Image page = makeImage(640, 480);
    fill(page, 0, 0, 640, 480, 210, 210, 210);
    fill(page, 256, 160, 384, 320, 210, 190, 84);
    applyFilter(page, "colour", 1, true);
    const auto* box = pixel(page, 320, 240);
    CHECK(box[0] >= 245 && box[1] >= 220 && box[2] < 100);
  });

  test("shadow removal leaves no dark specks along a hard edge on plain paper", [] {
    Image page = makeImage(640, 480);
    for (int y = 0; y < 480; y++) {
      int edge = 300 + y / 8;
      fill(page, 0, y, edge, y + 1, 100, 100, 100);
      fill(page, edge, y, 640, y + 1, 200, 200, 200);
      // Small changes in the paper level must not look like ink.
      if (y % 13 == 0) std::fill_n(pixel(page, edge - 2, y), 3, 93);
    }
    applyFilter(page, "auto", 1, true);
    for (int y = 1; y < 479; y++) {
      int edge = 300 + y / 8;
      for (int x = edge - 6; x <= edge + 6; x++) {
        int neighbours = std::min(*pixel(page, x - 1, y), *pixel(page, x + 1, y));
        CHECK(*pixel(page, x, y) >= neighbours - 40);
      }
    }
  });

  test("shadow removal keeps a thin grey line across the shadow edge", [] {
    Image page = makeImage(640, 480);
    fill(page, 0, 0, 307, 480, 100, 100, 100);
    fill(page, 307, 0, 640, 480, 200, 200, 200);
    fill(page, 0, 220, 307, 222, 50, 50, 50);
    fill(page, 307, 220, 640, 222, 100, 100, 100);
    applyFilter(page, "auto", 1, true);
    for (int x = 300; x < 320; x++) CHECK(*pixel(page, x, 220) < 128);
  });

  test("shadow removal does not treat a white page as a glare spot", [] {
    Image page = makeImage(640, 480);
    fill(page, 0, 0, 640, 480, 255, 255, 255);
    fill(page, 100, 80, 540, 84, 85, 85, 85);
    applyFilter(page, "auto", 1, true);
    CHECK(*pixel(page, 350, 82) < 50);
  });

  test("shadow removal leaves no grey ring around a clipped spot", [] {
    Image page = makeImage(640, 480);
    fill(page, 0, 0, 640, 480, 164, 164, 164);
    fill(page, 260, 180, 380, 300, 255, 255, 255);
    applyFilter(page, "auto", 1, true);
    CHECK(*std::min_element(page.row(0), page.row(0) + 640 * 480 * 3) >= 252);
  });

  test("Original keeps all the pixels with shadow removal on", [] {
    Image page = patternImage(128, 96);
    applyFilter(page, "original", 1, true);
    CHECK(sameImage(page, patternImage(128, 96)));
  });

  test("the full page and the preview both remove the shadow", [] {
    Image page = makeImage(320, 240);
    fill(page, 0, 0, 160, 240, 90, 90, 90);
    fill(page, 160, 0, 320, 240, 180, 180, 180);
    Quad full{{0, 0}, {320, 0}, {320, 240}, {0, 240}};
    encodeJpeg(page, "build/shadow.jpg", 95);
    processPhoto("build/shadow.jpg", full, "build/full.jpg", 90, "auto", 1, true);
    previewFilter("build/shadow.jpg", "build/preview.jpg", "auto", 1, true);
    for (const char* path : {"build/full.jpg", "build/preview.jpg"}) {
      Image result = decodeImage(path).image;
      CHECK(*pixel(result, 150, 120) >= 243);
      std::remove(path);
    }
    std::remove("build/shadow.jpg");
  });

  test("Colour gives the original, the half mix and the old enhancement", [] {
    Image original = patternImage(80, 60);
    Image expected = patternImage(80, 60);
    enhance(expected);
    Image page = patternImage(80, 60);
    applyFilter(page, "colour", 0);
    CHECK(sameImage(page, original));
    applyFilter(page, "colour", 1);
    CHECK(sameImage(page, expected));

    Image half = patternImage(80, 60);
    applyFilter(half, "colour", 0.5);
    int errors = 0;
    for (int i = 0; i < 80 * 60 * 3; i++) {
      if (std::abs(2 * half.row(0)[i] - original.row(0)[i] - expected.row(0)[i]) > 1) errors++;
    }
    CHECK(errors == 0);
  });

  test("Greyscale gives the luma of the colour mix", [] {
    Image page = patternImage(80, 60);
    fill(page, 0, 0, 1, 1, 255, 0, 0);
    applyFilter(page, "greyscale", 0.5);
    CHECK(page.row(0)[0] == 77);
    int coloured = 0;
    for (int i = 0; i < 80 * 60 * 3; i += 3) {
      const uint8_t* p = page.row(0) + i;
      if (p[0] != p[1] || p[0] != p[2]) coloured++;
    }
    CHECK(coloured == 0);
  });

  test("Auto selects Greyscale for text and Colour for a stamp, but not for a border", [] {
    for (int stampWidth : {0, 4, 48}) {
      Image page = makeImage(1024, 768);
      fill(page, 0, 0, 1024, 768, 255, 255, 255);
      fill(page, 100, 100, 900, 110, 0, 0, 0);
      fill(page, 0, 0, 20, 768, 255, 0, 0);
      fill(page, 300, 300, 300 + stampWidth, 348, 190, 30, 30);
      auto run = applyFilter(page, "auto", 0.5);
      CHECK(run.autoChoice == (stampWidth == 48 ? "colour" : "greyscale"));
      CHECK(pixel(page, 5, 5)[0] == (stampWidth == 48 ? 255 : 77));
    }
  });

  test("Black and white keeps a light stroke only at a high threshold", [] {
    for (double intensity : {0.0, 1.0}) {
      Image page = makeImage(64, 64);
      fill(page, 0, 0, 64, 64, 255, 255, 255);
      fill(page, 5, 5, 50, 10, 185, 185, 185);
      fill(page, 5, 15, 50, 20, 30, 30, 30);
      applyFilter(page, "black-and-white", intensity);
      CHECK(pixel(page, 5, 5)[0] == (intensity == 0 ? 255 : 0));
      CHECK(pixel(page, 5, 15)[0] == 0);
      CHECK(std::all_of(page.row(0), page.row(64), [](uint8_t v) { return v == 0 || v == 255; }));
    }
  });

  test("Original does not change the page at any intensity", [] {
    Image page = patternImage(80, 60);
    for (double intensity : {0.0, 0.5, 1.0}) {
      applyFilter(page, "original", intensity);
      CHECK(sameImage(page, patternImage(80, 60)));
    }
  });

  test("Whiteboard makes the board white and increases the saturation of the marker", [] {
    auto board = [] {
      Image page = makeImage(64, 64);
      fill(page, 0, 0, 64, 64, 210, 210, 210);
      fill(page, 0, 0, 32, 32, 255, 255, 255);
      fill(page, 10, 40, 50, 45, 180, 115, 115);
      return page;
    };
    Image colour = board(), whiteboard = board();
    enhance(colour);
    applyFilter(whiteboard, "whiteboard", 1);
    CHECK(pixel(whiteboard, 50, 50)[0] > pixel(colour, 50, 50)[0]);
    CHECK(pixel(whiteboard, 0, 0)[0] == 255);
    const uint8_t* marker = pixel(whiteboard, 10, 40);
    const uint8_t* before = pixel(colour, 10, 40);
    CHECK(marker[0] * before[1] > before[0] * marker[1]);
  });

  test("Faded text increases the contrast of light print on white paper", [] {
    Image page = makeImage(64, 64);
    fill(page, 0, 0, 64, 64, 255, 255, 255);
    fill(page, 10, 10, 50, 15, 235, 235, 235);
    Image colour = downscale(page, {64, 64});
    enhance(colour);
    applyFilter(page, "faded-text", 1);
    CHECK(page.row(0)[0] - pixel(page, 10, 10)[0] > colour.row(0)[0] - pixel(colour, 10, 10)[0]);
  });

  test("the filter refuses an invalid intensity or name", [] {
    Image page = patternImage(8, 8);
    for (double t : {std::numeric_limits<double>::quiet_NaN(), std::numeric_limits<double>::infinity(), -0.1, 1.1}) {
      CHECK(errorOf([&] { applyFilter(page, "original", t); }) == "The filter intensity must be from 0 to 1.");
    }
    CHECK(errorOf([&] { applyFilter(page, "unknown", 0); }) == "The page filter is unknown.");
  });

  test("decode after encode gives the same size", [] {
    Image image = makeImage(320, 200);
    for (int y = 0; y < 200; y++) fill(image, 0, y, 320, y + 1, static_cast<uint8_t>(y), 128, 200);

    encodeJpeg(image, "build/codec-test.jpg", 90);
    Image decoded = decodeImage("build/codec-test.jpg").image;

    CHECK(decoded.width == 320);
    CHECK(decoded.height == 200);
    CHECK(std::abs(pixel(decoded, 160, 100)[0] - 100) < 8);
    std::remove("build/codec-test.jpg");
  });

  test("a missing file and a file that is not a JPEG give clear errors", [] {
    CHECK(errorOf([] { decodeImage("build/missing.jpg"); }) == "Cannot open the file build/missing.jpg.");

    std::FILE* file = std::fopen("build/not-a-jpeg.jpg", "wb");
    std::fputs("not a JPEG", file);
    std::fclose(file);
    std::string error = errorOf([] { decodeImage("build/not-a-jpeg.jpg"); });
    CHECK(error.rfind("Cannot decode the file build/not-a-jpeg.jpg: ", 0) == 0);
    std::remove("build/not-a-jpeg.jpg");

    Image image = makeImage(8, 8);
    CHECK(errorOf([&] { encodeJpeg(image, "build/no-folder/out.jpg", 90); }) ==
          "Cannot write the file build/no-folder/out.jpg.");
  });

  test("the test photo has a light page on a darker background", [] {
    auto start = std::chrono::steady_clock::now();
    TestPhoto photo = makeTestPhoto();
    auto made = std::chrono::steady_clock::now();

    CHECK(photo.image.width == 4032);
    CHECK(photo.image.height == 3024);
    Quad q = photo.page;
    for (Point p : {q.topLeft, q.topRight, q.bottomRight, q.bottomLeft}) {
      CHECK(p.x > 0 && p.x < 4032 && p.y > 0 && p.y < 3024);
    }
    int centreX = static_cast<int>((q.topLeft.x + q.bottomRight.x) / 2);
    int centreY = static_cast<int>((q.topLeft.y + q.bottomRight.y) / 2);
    CHECK(pixel(photo.image, centreX, centreY)[1] > 150);
    CHECK(pixel(photo.image, 20, 20)[1] < 120);

    // The full chain without the codec. The time is for information only.
    Image page = correctPerspective(photo.image, photo.page);
    auto corrected = std::chrono::steady_clock::now();
    enhance(page);
    auto enhanced = std::chrono::steady_clock::now();
    auto ms = [](auto from, auto to) {
      return std::chrono::duration_cast<std::chrono::milliseconds>(to - from).count();
    };
    std::printf("  info: test photo %lld ms, perspective %lld ms, enhance %lld ms, page %d x %d\n",
                ms(start, made), ms(made, corrected), ms(corrected, enhanced), page.width, page.height);
  });

  // EXIF orientation.

  test("the EXIF orientation is read in both byte orders", [] {
    std::string big = exifData({.littleEndian = false, .value = 6});
    std::string little = exifData({.littleEndian = true, .value = 3});
    CHECK(exifOrientation(reinterpret_cast<const uint8_t*>(big.data()), big.size()) == 6);
    CHECK(exifOrientation(reinterpret_cast<const uint8_t*>(little.data()), little.size()) == 3);
  });

  test("a damaged or other APP1 segment gives no orientation", [] {
    auto orientationOf = exactOrientationOf;
    std::string good = exifData({});
    CHECK(orientationOf(exifData({.ifdOffset = 4000})) == 0);   // The IFD is outside the segment.
    CHECK(orientationOf(exifData({.ifdOffset = 0xffffffff})) == 0);
    CHECK(orientationOf(exifData({.entries = 900})) == 0);      // More entries than the segment has.
    CHECK(orientationOf(exifData({.type = 4})) == 0);           // Not a SHORT value.
    CHECK(orientationOf(exifData({.count = 2})) == 0);
    CHECK(orientationOf(exifData({.value = 9})) == 0);
    CHECK(orientationOf(exifData({.value = 0})) == 0);
    CHECK(orientationOf(exifData({.tag = 0x0110})) == 0);      // Another tag.
    CHECK(orientationOf(good.substr(0, 20)) == 0);               // Cut in the entry.
    CHECK(orientationOf(good.substr(0, 6)) == 0);
    CHECK(orientationOf("") == 0);
    CHECK(orientationOf("http://ns.adobe.com/xap/1.0/") == 0);  // An XMP segment.
    std::string badOrder = good;
    badOrder[6] = 'X';
    CHECK(orientationOf(badOrder) == 0);
    std::string badMagic = good;
    badMagic[9] = 41;
    CHECK(orientationOf(badMagic) == 0);

    // Each byte of the segment changed to 0x00 and to 0xFF: no read outside the data
    // (`bun run test:native:asan` proves this) and a value from 0 to 8.
    for (size_t i = 0; i < good.size(); i++) {
      for (char value : {'\x00', '\xff'}) {
        std::string changed = good;
        changed[i] = value;
        int orientation = orientationOf(changed);
        CHECK(orientation >= 0 && orientation <= 8);
      }
    }
  });

  test("a camera EXIF segment cut at each length gives the orientation only when IFD0 is complete", [] {
    // IFD0 ends after the prefix (6 bytes), the TIFF header (8 bytes), the entry count (2 bytes) and
    // 5 entries of 12 bytes. Run `bun run test:native:asan` to find a read past the end of a buffer.
    constexpr size_t kIfdEnd = 6 + 8 + 2 + 5 * 12;
    for (bool littleEndian : {false, true}) {
      for (bool orientationLast : {false, true}) {
        std::string data = cameraExifData(littleEndian, orientationLast);
        CHECK(exactOrientationOf(data) == 6);
        for (size_t length = 0; length <= data.size(); length++) {
          int orientation = exactOrientationOf(data.substr(0, length));
          if (orientation != (length >= kIfdEnd ? 6 : 0)) {
            std::printf("  %s, orientation %s, length %zu: %d\n", littleEndian ? "II" : "MM",
                        orientationLast ? "last" : "third", length, orientation);
          }
          CHECK(orientation == (length >= kIfdEnd ? 6 : 0));
        }
      }
    }
  });

  test("the EXIF segment of the test photo has the orientation", [] {
    std::string app1 = exifSegment(8);
    CHECK(app1.size() > 4);
    CHECK(app1.substr(0, 2) == "\xff\xe1");
    CHECK(static_cast<size_t>(static_cast<uint8_t>(app1[2]) << 8 | static_cast<uint8_t>(app1[3])) == app1.size() - 2);
    CHECK(exifOrientation(reinterpret_cast<const uint8_t*>(app1.data()) + 4, app1.size() - 4) == 8);
    CHECK(errorOf([] { exifSegment(9); }) == "The orientation 9 is not valid. It must be 1 to 8.");
  });

  test("each orientation puts the corners of the stored image in the correct upright position", [] {
    // Red at the stored top left and green at the stored top right of a 3 x 2 image.
    struct Expected {
      int orientation;
      bool swaps;
      int redX, redY, greenX, greenY;  // Upright positions, with W and H for the last pixel.
    };
    const int W = -1, H = -1;
    Expected table[] = {
        {1, false, 0, 0, W, 0}, {2, false, W, 0, 0, 0}, {3, false, W, H, 0, H}, {4, false, 0, H, W, H},
        {5, true, 0, 0, 0, H},  {6, true, W, 0, W, H},  {7, true, W, H, W, 0},  {8, true, 0, H, 0, 0},
    };
    for (const Expected& e : table) {
      Image stored = makeImage(3, 2);
      fill(stored, 0, 0, 3, 2, 0, 0, 0);
      fill(stored, 0, 0, 1, 1, 255, 0, 0);
      fill(stored, 2, 0, 3, 1, 0, 255, 0);
      Image upright = applyOrientation(std::move(stored), e.orientation);
      int last_x = upright.width - 1, last_y = upright.height - 1;
      auto at = [&](int x, int y) { return pixel(upright, x == W ? last_x : x, y == H ? last_y : y); };
      bool sizeOk = e.swaps ? upright.width == 2 && upright.height == 3 : upright.width == 3 && upright.height == 2;
      bool redOk = std::memcmp(at(e.redX, e.redY), "\xff\x00\x00", 3) == 0;
      bool greenOk = std::memcmp(at(e.greenX, e.greenY), "\x00\xff\x00", 3) == 0;
      if (!sizeOk || !redOk || !greenOk) std::printf("  orientation %d is not correct\n", e.orientation);
      CHECK(sizeOk && redOk && greenOk);
    }
  });

  test("the inverse orientation undoes each orientation", [] {
    for (int orientation = 1; orientation <= 8; orientation++) {
      Image stored = applyOrientation(patternImage(5, 3), inverseOrientation(orientation));
      CHECK(sameImage(applyOrientation(std::move(stored), orientation), patternImage(5, 3)));
    }
    CHECK(errorOf([] { applyOrientation(makeImage(2, 2), 0); }) == "The orientation 0 is not valid. It must be 1 to 8.");
  });

  test("a JPEG file with an EXIF orientation decodes upright", [] {
    // A 40 x 30 stored image with a red block at the stored top left.
    Image stored = makeImage(40, 30);
    fill(stored, 0, 0, 40, 30, 128, 128, 128);
    fill(stored, 0, 0, 10, 10, 255, 0, 0);
    std::string jpeg = jpegOf(stored);
    // An XMP segment before the EXIF segment, and a big-endian and a little-endian EXIF segment.
    writeFile("build/exif-6.jpg", withSegments(jpeg, segment(0xe1, "http://ns.adobe.com/xap/1.0/\0<x/>") +
                                                         segment(0xe1, exifData({.value = 6}))));
    writeFile("build/exif-3.jpg", withSegments(jpeg, segment(0xe1, exifData({.littleEndian = true, .value = 3}))));

    CHECK(decodeImage("build/exif-6.jpg").orientation == 6);
    CHECK(decodeImage("build/exif-3.jpg").orientation == 3);
    Photo turned = loadPhoto("build/exif-6.jpg");
    CHECK(turned.image.width == 30 && turned.image.height == 40);
    CHECK(turned.source.width == 30 && turned.source.height == 40);
    CHECK(isColour(turned.image, 25, 5, 255, 0, 0));  // Upright top right.
    Photo upsideDown = loadPhoto("build/exif-3.jpg");
    CHECK(upsideDown.image.width == 40 && upsideDown.image.height == 30);
    CHECK(isColour(upsideDown.image, 35, 25, 255, 0, 0));  // Upright bottom right.
    std::remove("build/exif-6.jpg");
    std::remove("build/exif-3.jpg");
  });

  test("a JPEG file with a damaged EXIF segment decodes with orientation 1 or gives an error", [] {
    Image image = makeImage(16, 16);
    fill(image, 0, 0, 16, 16, 90, 90, 90);
    std::string jpeg = jpegOf(image);
    // Damaged data in the segment: the decode is correct, without orientation.
    for (const ExifFields& fields :
         {ExifFields{.ifdOffset = 5000}, ExifFields{.entries = 4000}, ExifFields{.type = 7}, ExifFields{.value = 77}}) {
      writeFile("build/exif-damaged.jpg", withSegments(jpeg, segment(0xe1, exifData(fields))));
      Decoded decoded = decodeImage("build/exif-damaged.jpg");
      CHECK(decoded.orientation == 1);
      CHECK(decoded.image.width == 16);
    }
    // A segment length that goes past the end of the file, and lengths less than 2: an error.
    for (int length : {60000, 1, 0}) {
      writeFile("build/exif-damaged.jpg", withSegments(jpeg, segment(0xe1, exifData({}), length)));
      std::string error = errorOf([] { decodeImage("build/exif-damaged.jpg"); });
      CHECK(error.rfind("Cannot decode the file build/exif-damaged.jpg: ", 0) == 0);
    }
    // Only the start of an EXIF segment, at the end of the file.
    writeFile("build/exif-damaged.jpg", jpeg.substr(0, 2) + segment(0xe1, exifData({})).substr(0, 12));
    CHECK(errorOf([] { decodeImage("build/exif-damaged.jpg"); }).rfind("Cannot decode the file", 0) == 0);
    std::remove("build/exif-damaged.jpg");
  });

  // No metadata in outputs.

  test("an output JPEG has no metadata segment, also when the source photo has EXIF, XMP and a comment", [] {
    Image stored = makeImage(64, 48);
    fill(stored, 0, 0, 64, 48, 200, 200, 200);
    writeFile("build/metadata-source.jpg",
              withSegments(jpegOf(stored), segment(0xe1, exifData({.value = 6})) +
                                               segment(0xe1, "http://ns.adobe.com/xap/1.0/\0<x/>") +
                                               segment(0xfe, "A comment")));
    std::vector<uint8_t> sourceMarkers = markersOf(readFile("build/metadata-source.jpg"));
    CHECK(std::count(sourceMarkers.begin(), sourceMarkers.end(), 0xe1) == 2);

    Photo photo = loadPhoto("build/metadata-source.jpg");
    Image page = cropPage(photo, {{0, 0}, {48, 0}, {48, 64}, {0, 64}});
    encodeJpeg(page, "build/metadata-output.jpg", 90);

    std::vector<uint8_t> markers = markersOf(readFile("build/metadata-output.jpg"));
    CHECK(!markers.empty() && markers.back() == 0xda);
    for (uint8_t marker : markers) {
      // APP0 (JFIF) is the only application segment. No APP1 to APP15, and no comment.
      if ((marker >= 0xe1 && marker <= 0xef) || marker == 0xfe) std::printf("  marker %02X\n", marker);
      CHECK(!((marker >= 0xe1 && marker <= 0xef) || marker == 0xfe));
    }
    std::remove("build/metadata-source.jpg");
    std::remove("build/metadata-output.jpg");
  });

  // PNG input.

  test("a PNG file decodes to the same RGB pixels", [] {
    Image image = patternImage(20, 10);
    writeFile("build/rgb.png", pngOf(image.pixels.get(), 20, 10, 3));
    Decoded decoded = decodeImage("build/rgb.png");
    CHECK(decoded.orientation == 1);
    CHECK(sameImage(decoded.image, image));
    std::remove("build/rgb.png");
  });

  test("a PNG file with transparency is put on white", [] {
    // Red with alpha 0, red with alpha 255, black with alpha 128.
    const uint8_t rgba[] = {255, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 128};
    writeFile("build/rgba.png", pngOf(rgba, 3, 1, 4));
    Image rgbaImage = decodeImage("build/rgba.png").image;
    CHECK(std::memcmp(pixel(rgbaImage, 0, 0), "\xff\xff\xff", 3) == 0);
    CHECK(std::memcmp(pixel(rgbaImage, 1, 0), "\xff\x00\x00", 3) == 0);
    CHECK(std::abs(pixel(rgbaImage, 2, 0)[0] - 127) <= 1);

    // Grey with alpha: grey 0 with alpha 0, grey 100 with alpha 255.
    const uint8_t greyAlpha[] = {0, 0, 100, 255};
    writeFile("build/grey-alpha.png", pngOf(greyAlpha, 2, 1, 2));
    Image greyImage = decodeImage("build/grey-alpha.png").image;
    CHECK(std::memcmp(pixel(greyImage, 0, 0), "\xff\xff\xff", 3) == 0);
    CHECK(std::memcmp(pixel(greyImage, 1, 0), "\x64\x64\x64", 3) == 0);
    std::remove("build/rgba.png");
    std::remove("build/grey-alpha.png");
  });

  test("a palette PNG file with tRNS and an RGB PNG file with a tRNS colour key are put on white", [] {
    // Palette: red, which tRNS makes fully transparent, and blue. One row: index 0, index 1.
    std::string palette = pngHeader(2, 1, 8, 3) + pngChunk("PLTE", std::string("\xff\x00\x00\x00\x00\xff", 6)) +
                          pngChunk("tRNS", std::string(1, '\0')) +
                          pngChunk("IDAT", zlibStored(std::string("\x00\x00\x01", 3))) + pngChunk("IEND", "");
    writeFile("build/palette.png", palette);
    Image paletteImage = decodeImage("build/palette.png").image;
    CHECK(paletteImage.width == 2 && paletteImage.height == 1);
    CHECK(std::memcmp(pixel(paletteImage, 0, 0), "\xff\xff\xff", 3) == 0);
    CHECK(std::memcmp(pixel(paletteImage, 1, 0), "\x00\x00\xff", 3) == 0);

    // RGB with the colour key red (16 bits for each channel). One row: red, then green.
    std::string key = pngHeader(2, 1, 8, 2) + pngChunk("tRNS", std::string("\x00\xff\x00\x00\x00\x00", 6)) +
                      pngChunk("IDAT", zlibStored(std::string("\x00\xff\x00\x00\x00\xff\x00", 7))) +
                      pngChunk("IEND", "");
    writeFile("build/colour-key.png", key);
    Image keyImage = decodeImage("build/colour-key.png").image;
    CHECK(keyImage.width == 2 && keyImage.height == 1);
    CHECK(std::memcmp(pixel(keyImage, 0, 0), "\xff\xff\xff", 3) == 0);
    CHECK(std::memcmp(pixel(keyImage, 1, 0), "\x00\xff\x00", 3) == 0);
    std::remove("build/palette.png");
    std::remove("build/colour-key.png");
  });

  test("a 16-bit PNG file decodes to 8-bit RGB", [] {
    writeFile("build/16-bit.png", png16Of(4, 3, 0xff00, 0x8040, 0x1234));
    Image image = decodeImage("build/16-bit.png").image;
    CHECK(image.width == 4 && image.height == 3);
    CHECK(std::memcmp(pixel(image, 3, 2), "\xff\x80\x12", 3) == 0);
    std::remove("build/16-bit.png");
  });

  test("a PNG file larger than 64 megapixels gives a clear error before the decoder reads the pixels", [] {
    writeFile("build/large-header.png", pngHeader(10000, 10000, 8, 2) + pngChunk("IEND", ""));
    CHECK(errorOf([] { decodeImage("build/large-header.png"); }) ==
          "The image size 10000 x 10000 is too large. The maximum is 64 megapixels.");
    std::remove("build/large-header.png");
  });

  test("a photo that needs more than 400 MB of memory to decode gives a clear error before the decode", [] {
    struct Case {
      const char* name;
      std::string data;
      int megabytes;
    };
    const Case cases[] = {
        {"64-megapixel progressive JPEG, 4:4:4", jpegWithFrame('\xc2', 8000, 8000, 95), 769},
        {"64-megapixel progressive JPEG, 4:2:0", jpegWithFrame('\xc2', 8000, 8000, 90), 481},
        {"64-megapixel 16-bit RGBA PNG", pngHeader(8000, 8000, 16, 6) + pngChunk("IEND", ""), 1025},
        {"64-megapixel interlaced 8-bit RGB PNG", pngHeader(8000, 8000, 8, 2, 1) + pngChunk("IEND", ""), 673},
    };
    for (const Case& c : cases) {
      writeFile("build/large-memory", c.data);
      std::string error = errorOf([] { decodeImage("build/large-memory"); });
      std::string expected = "The photo is too large to open. The decode needs approximately " +
                             std::to_string(c.megabytes) + " MB of memory. The maximum is 400 MB.";
      if (error != expected) std::printf("  %s: \"%s\"\n", c.name, error.c_str());
      CHECK(error == expected);
    }
    std::remove("build/large-memory");
  });

  test("the decode limit stops PNG expansion that the header does not predict", [] {
    const char* path = "build/excess-data.png";
    writeFile(path, pngWithExcessData());
    CHECK(readImageHeader(path).width == 2);
    CHECK(decodeMemoryBytes(path) < 8'000'000);
    CHECK(errorOf([&] { decodeImage(path, 8'000'000); }) ==
          "The photo is too large to open. The decode needs approximately 9 MB of memory. The maximum is 8 MB.");
    // The last two buffers (3 * 2^23 and 3 * 2^24 bytes) fit together with the IDAT data.
    auto decoded = decodeImage(path, 76'000'000);
    CHECK(decoded.image.width == 2 && decoded.image.height == 1);
    CHECK(decoded.image.row(0)[0] == 0 && decoded.image.row(0)[5] == 0);
    std::remove(path);
  });

  test("each JPEG and PNG decode has its own limit, including the output pixels", [] {
    Image source = makeImage(256, 256);
    fill(source, 0, 0, 256, 256, 90, 90, 90);
    const char* path = "build/decode-limit";
    auto check = [&](const std::string& data, size_t limit) {
      writeFile(path, data);
      auto first = decodeImage(path);
      // Each buffer fits in 300 kB, but the input and output buffers together do not.
      CHECK(errorOf([&] { decodeImage(path, 300'000); }).starts_with("The photo is too large to open."));
      for (int i = 0; i < 32; i++) {
        auto next = decodeImage(path, limit);
        CHECK(next.image.width == 256 && next.image.height == 256);
        CHECK(next.image.row(255)[767] == first.image.row(255)[767]);
      }
    };
    // RGB pixels need 196,608 bytes. JPEG also needs three planes and decoder state.
    check(jpegOf(source), 420'000);
    // PNG also needs the expanded data and two filter rows.
    check(pngOf(source.pixels.get(), 256, 256, 3), 396'000);
    std::remove(path);
  });

  test("the decode memory estimate gives the peak of the decoder for each kind of file", [] {
    struct Case {
      const char* name;
      std::string data;
      int64_t bytes;
    };
    const std::string end = pngChunk("IEND", "");
    // The decoder state and the small buffers: a fixed 1 MB.
    constexpr int64_t state = 1'000'000;
    const Case cases[] = {
        // Planes: Y at full size, Cb and Cr at half width and half height, padded to MCUs of 16 x 16.
        // Then the output at 3 bytes for each pixel.
        {"12-megapixel baseline JPEG, 4:2:0", jpegWithFrame('\xc0', 4032, 3024, 90),
         4032 * 3024 + 2 * 2016 * 1512 + 4032 * 3024 * 3 + state},
        {"50-megapixel baseline JPEG, 4:2:0", jpegWithFrame('\xc0', 8160, 6120, 90),
         8160 * 6128 + 2 * 4080 * 3064 + 8160LL * 6120 * 3 + state},
        // A progressive file also has 2 bytes of coefficients for each plane byte.
        {"48-megapixel progressive JPEG, 4:2:0", jpegWithFrame('\xc2', 8000, 6000, 90),
         (8000 * 6000 + 2 * 4000 * 3000) * 3 + 8000LL * 6000 * 3 + state},
        {"64-megapixel progressive JPEG, 4:2:0", jpegWithFrame('\xc2', 8000, 8000, 90), 480'000'000 + state},
        {"64-megapixel progressive JPEG, 4:4:4", jpegWithFrame('\xc2', 8000, 8000, 95), 768'000'000 + state},
        // The zlib output with a filter byte for each row, the image at 2 bytes for each 16-bit
        // channel, and the filter buffer (2 rows). An interlaced file has 2 times the zlib output and
        // its largest pass (a half image).
        {"12-megapixel 16-bit RGBA PNG", pngHeader(4000, 3000, 16, 6) + end,
         3000 * (4000 * 8 + 1) + 96'000'000 + 2 * 4000 * 8 + state},
        {"12-megapixel interlaced 16-bit RGBA PNG", pngHeader(4000, 3000, 16, 6, 1) + end,
         2 * 3000 * (4000 * 8 + 1) + 96'000'000 + 2 * 4000 * 8 + 48'000'000 + state},
        {"64-megapixel 8-bit RGB PNG", pngHeader(8000, 8000, 8, 2) + end,
         8000 * (8000 * 3 + 1) + 192'000'000 + 2 * 8000 * 3 + state},
        {"64-megapixel 16-bit RGBA PNG", pngHeader(8000, 8000, 16, 6) + end,
         8000 * (8000 * 8 + 1) + 512'000'000LL + 2 * 8000 * 8 + state},
    };
    for (const Case& c : cases) {
      writeFile("build/estimate", c.data);
      int64_t bytes = decodeMemoryBytes("build/estimate");
      std::printf("  info: %s: %lld bytes\n", c.name, static_cast<long long>(bytes));
      CHECK(bytes == c.bytes);
    }
    std::remove("build/estimate");
    CHECK(kDecodeMemoryLimit == 400'000'000);

    // No decode without a header that reads.
    writeFile("build/no-header.jpg", "\xff\xd8\xff");
    CHECK(errorOf([] { decodeMemoryBytes("build/no-header.jpg"); }).rfind("Cannot decode the file build/no-header.jpg: ", 0) == 0);
    CHECK(errorOf([] { decodeImage("build/no-header.jpg"); }).rfind("Cannot decode the file build/no-header.jpg: ", 0) == 0);
    std::remove("build/no-header.jpg");
  });

  test("a 12-megapixel 16-bit RGBA PNG header is in the memory limit", [] {
    // The file has no image data, thus the decode fails after the checks.
    writeFile("build/12-megapixel.png", pngHeader(4000, 3000, 16, 6) + pngChunk("IEND", ""));
    std::string error = errorOf([] { decodeImage("build/12-megapixel.png"); });
    CHECK(error.rfind("Cannot decode the file build/12-megapixel.png: ", 0) == 0);
    std::remove("build/12-megapixel.png");
  });

  // Damaged files.

  test("truncated JPEG and PNG files and a zero-byte file give an error, not a crash", [] {
    Image image = patternImage(64, 48);
    std::string jpeg = withSegments(jpegOf(image), segment(0xe1, exifData({})));
    std::string png = pngOf(image.pixels.get(), 64, 48, 3);
    writeFile("build/empty.jpg", "");
    CHECK(errorOf([] { decodeImage("build/empty.jpg"); }).rfind("Cannot decode the file build/empty.jpg: ", 0) == 0);

    // Each length from 1 byte to the full length less 1 byte, in steps.
    for (const std::string& data : {jpeg, png}) {
      for (size_t length = 1; length < data.size(); length += length < 200 ? 1 : 97) {
        writeFile("build/truncated", data.substr(0, length));
        std::string error = errorOf([] { decodeImage("build/truncated"); });
        if (error.rfind("Cannot decode the file build/truncated: ", 0) != 0) {
          std::printf("  length %zu of %zu: \"%s\"\n", length, data.size(), error.c_str());
        }
        CHECK(error.rfind("Cannot decode the file build/truncated: ", 0) == 0);
      }
    }
    std::remove("build/empty.jpg");
    std::remove("build/truncated");
  });

  test("a JPEG edge of more than 65535 pixels gives a clear error, not a damaged file", [] {
    // The JPEG frame header has 16 bits for each edge.
    Image wide = makeImage(70000, 50);
    fill(wide, 0, 0, 70000, 50, 90, 90, 90);
    CHECK(errorOf([&] { encodeJpeg(wide, 90); }) ==
          "The image size 70000 x 50 is too large for a JPEG file. The maximum is 65535 pixels for each edge.");
    Image tall = makeImage(50, 70000);
    fill(tall, 0, 0, 50, 70000, 90, 90, 90);
    CHECK(errorOf([&] { encodeJpeg(tall, "build/tall.jpg", 90); }) ==
          "The image size 50 x 70000 is too large for a JPEG file. The maximum is 65535 pixels for each edge.");
    CHECK(readFile("build/tall.jpg").empty());

    Image largest = makeImage(65535, 2);
    fill(largest, 0, 0, 65535, 2, 90, 90, 90);
    encodeJpeg(largest, "build/largest-edge.jpg", 90);
    Image decoded = decodeImage("build/largest-edge.jpg").image;
    CHECK(decoded.width == 65535 && decoded.height == 2);
    std::remove("build/largest-edge.jpg");
  });

  // Atomic output.

  test("a written file replaces the earlier file and leaves no temporary file", [] {
    std::filesystem::remove_all("build/atomic");
    std::filesystem::create_directories("build/atomic");
    writeFile("build/atomic/page.jpg", "earlier contents");

    encodeJpeg(patternImage(32, 32), "build/atomic/page.jpg", 90);

    CHECK(markersOf(readFile("build/atomic/page.jpg")).size() > 2);
    CHECK(filesIn("build/atomic") == std::vector<std::string>{"page.jpg"});
    std::filesystem::remove_all("build/atomic");
  });

  test("a write that fails leaves no file at the output path and removes the temporary file", [] {
    std::filesystem::remove_all("build/atomic");
    std::filesystem::create_directories("build/atomic/page.jpg");  // A folder at the output path.

    std::string error = errorOf([] { encodeJpeg(patternImage(8, 8), "build/atomic/page.jpg", 90); });

    CHECK(error == "Cannot write the file build/atomic/page.jpg.");
    CHECK(std::filesystem::is_directory("build/atomic/page.jpg"));
    CHECK(filesIn("build/atomic") == std::vector<std::string>{"page.jpg"});
    CHECK(errorOf([] { writeFileAtomic("build/no-folder/page.jpg", "data"); }) ==
          "Cannot write the file build/no-folder/page.jpg.");
    std::filesystem::remove_all("build/atomic");
  });

  test("a write into a read-only folder fails and keeps the earlier file", [] {
    // The correct code cannot make the temporary file in the folder. A direct write to the path
    // succeeds, because the file itself can be written.
    if (geteuid() == 0) {
      std::printf("  skip: the user is root, thus the folder mode does not stop a write\n");
      return;
    }
    std::filesystem::remove_all("build/read-only");
    std::filesystem::create_directories("build/read-only");
    writeFile("build/read-only/page.jpg", "earlier contents");
    chmod("build/read-only", 0555);

    std::string error = errorOf([] { encodeJpeg(patternImage(8, 8), "build/read-only/page.jpg", 90); });

    chmod("build/read-only", 0755);
    CHECK(error == "Cannot write the file build/read-only/page.jpg.");
    CHECK(readFile("build/read-only/page.jpg") == "earlier contents");
    CHECK(filesIn("build/read-only") == std::vector<std::string>{"page.jpg"});
    std::filesystem::remove_all("build/read-only");
  });

  test("an output name of 255 bytes that a direct write accepts also works", [] {
    std::filesystem::remove_all("build/long-name");
    std::filesystem::create_directories("build/long-name");
    std::string name = std::string(251, 'p') + ".jpg";
    std::string path = "build/long-name/" + name;
    writeFile(path, "direct");
    CHECK(readFile(path) == "direct");

    encodeJpeg(patternImage(8, 8), path, 90);

    CHECK(markersOf(readFile(path)).size() > 2);
    CHECK(filesIn("build/long-name") == std::vector<std::string>{name});
    std::filesystem::remove_all("build/long-name");
  });

  // Large photos and the resize.

  test("the working size keeps a 12-megapixel photo and downscales a larger photo", [] {
    auto same = [](Size a, Size b) { return a.width == b.width && a.height == b.height; };
    double noEdge = std::numeric_limits<double>::infinity();
    CHECK(same(fitSize({4032, 3024}, kWorkingPixels, noEdge), {4032, 3024}));
    CHECK(same(fitSize({4000, 4000}, kWorkingPixels, noEdge), {4000, 4000}));

    Size large = fitSize({8160, 6120}, kWorkingPixels, noEdge);  // 50 megapixels.
    int64_t pixels = static_cast<int64_t>(large.width) * large.height;
    CHECK(pixels <= kWorkingPixels && pixels > 15'900'000);
    CHECK(std::abs(static_cast<double>(large.width) / large.height - 8160.0 / 6120) < 0.001);

    CHECK(same(fitSize({4032, 3024}, kWorkingPixels, 400), {400, 300}));
    CHECK(same(fitSize({3024, 4032}, kWorkingPixels, 400), {300, 400}));
    CHECK(same(fitSize({100, 50}, kWorkingPixels, 400), {100, 50}));  // Never larger.
    CHECK(same(fitSize({1, 20000}, kWorkingPixels, 400), {1, 400}));
  });

  test("the downscale gives the mean of each area", [] {
    Image flat = makeImage(100, 80);
    fill(flat, 0, 0, 100, 80, 10, 20, 30);
    Image smallFlat = downscale(flat, {33, 27});
    CHECK(smallFlat.width == 33 && smallFlat.height == 27);
    bool allSame = true;
    for (int y = 0; y < 27; y++) {
      for (int x = 0; x < 33; x++) allSame = allSame && std::memcmp(pixel(smallFlat, x, y), "\x0a\x14\x1e", 3) == 0;
    }
    CHECK(allSame);

    // A 1-pixel checkerboard becomes grey, not black or white (no aliasing).
    Image board = makeImage(64, 64);
    for (int y = 0; y < 64; y++) {
      for (int x = 0; x < 64; x++) {
        uint8_t v = (x + y) % 2 == 0 ? 255 : 0;
        fill(board, x, y, x + 1, y + 1, v, v, v);
      }
    }
    Image grey = downscale(board, {21, 21});
    bool allGrey = true;
    for (int y = 0; y < 21; y++) {
      for (int x = 0; x < 21; x++) allGrey = allGrey && std::abs(pixel(grey, x, y)[0] - 128) <= 30;
    }
    CHECK(allGrey);
    CHECK(errorOf([&] { downscale(flat, {101, 80}); }) == "The size 101 x 80 is larger than the image (100 x 80).");
  });

  test("the downscale gives the mean for a non-integer factor and for a very narrow image", [] {
    // 3 pixels to 2: each output pixel covers 1.5 source pixels.
    Image row = makeImage(3, 1);
    fill(row, 0, 0, 1, 1, 0, 0, 0);
    fill(row, 1, 0, 2, 1, 90, 90, 90);
    fill(row, 2, 0, 3, 1, 180, 180, 180);
    Image two = downscale(row, {2, 1});
    CHECK(pixel(two, 0, 0)[0] == 30);   // (0 + 90 / 2) / 1.5
    CHECK(pixel(two, 1, 0)[0] == 150);  // (90 / 2 + 180) / 1.5

    // An edge is 1 pixel or more, thus a 1 x 60000 image becomes 1 x 400: the aspect ratio changes.
    Size size = fitSize({1, 60000}, kWorkingPixels, 400);
    CHECK(size.width == 1 && size.height == 400);
    Image narrow = makeImage(1, 60000);
    for (int y = 0; y < 60000; y++) {
      uint8_t v = static_cast<uint8_t>(y % 150);
      fill(narrow, 0, y, 1, y + 1, v, v, v);
    }
    Image small = downscale(narrow, size);
    CHECK(small.width == 1 && small.height == 400);
    bool allMean = true;  // Each output pixel covers 150 rows: the mean of 0 to 149 is 74.5.
    for (int y = 0; y < 400; y++) allMean = allMean && std::abs(pixel(small, 0, y)[0] - 74.5) <= 1;
    CHECK(allMean);
  });

  test("a photo larger than 16 megapixels is downscaled and the corners are scaled in the same way", [] {
    // 20 megapixels with colour marks at the corners of a page.
    Image source = makeImage(5000, 4000);
    fill(source, 0, 0, 5000, 4000, 60, 60, 60);
    fill(source, 1000, 500, 1100, 600, 255, 0, 0);
    fill(source, 3900, 700, 4000, 800, 0, 255, 0);
    fill(source, 4100, 3400, 4200, 3500, 0, 0, 255);
    fill(source, 800, 3200, 900, 3300, 255, 255, 0);
    writeFile("build/large.jpg", jpegOf(source));

    auto start = std::chrono::steady_clock::now();
    Photo photo = loadPhoto("build/large.jpg");
    long long loadMs = msSince(start);
    CHECK(photo.source.width == 5000 && photo.source.height == 4000);
    CHECK(static_cast<int64_t>(photo.image.width) * photo.image.height <= kWorkingPixels);
    CHECK(photo.image.width < 5000);
    CHECK(std::abs(static_cast<double>(photo.image.width) / photo.image.height - 1.25) < 0.001);

    Image page = cropPage(photo, {{1000, 500}, {4000, 700}, {4200, 3500}, {800, 3300}});
    CHECK(isColour(page, 4, 4, 255, 0, 0));
    CHECK(isColour(page, page.width - 5, 4, 0, 255, 0));
    CHECK(isColour(page, page.width - 5, page.height - 5, 0, 0, 255));
    CHECK(isColour(page, 4, page.height - 5, 255, 255, 0));

    // The corners are checked against the source size, not the working size.
    CHECK(errorOf([&] { cropPage(photo, {{0, 0}, {5001, 0}, {5000, 4000}, {0, 4000}}); }) ==
          "Corner (5001, 0) is outside the image (5000 x 4000).");
    std::printf("  info: 20-megapixel JPEG decode and downscale to %d x %d: %lld ms\n", photo.image.width,
                photo.image.height, loadMs);
    std::remove("build/large.jpg");
  });

  test("a photo larger than 16 megapixels with orientation 6 is downscaled, upright, and the corners fit", [] {
    // The upright photo has the same marks as the test above. The file stores it turned, with
    // EXIF orientation 6.
    Image upright = makeImage(5000, 4000);
    fill(upright, 0, 0, 5000, 4000, 60, 60, 60);
    fill(upright, 1000, 500, 1100, 600, 255, 0, 0);
    fill(upright, 3900, 700, 4000, 800, 0, 255, 0);
    fill(upright, 4100, 3400, 4200, 3500, 0, 0, 255);
    fill(upright, 800, 3200, 900, 3300, 255, 255, 0);
    Image stored = applyOrientation(std::move(upright), inverseOrientation(6));
    CHECK(stored.width == 4000 && stored.height == 5000);
    writeFile("build/large-6.jpg", withSegments(jpegOf(stored), exifSegment(6)));

    Photo photo = loadPhoto("build/large-6.jpg");
    CHECK(photo.source.width == 5000 && photo.source.height == 4000);
    CHECK(static_cast<int64_t>(photo.image.width) * photo.image.height <= kWorkingPixels);
    CHECK(photo.image.width < 5000 && photo.image.width > photo.image.height);

    Image page = cropPage(photo, {{1000, 500}, {4000, 700}, {4200, 3500}, {800, 3300}});
    CHECK(isColour(page, 4, 4, 255, 0, 0));
    CHECK(isColour(page, page.width - 5, 4, 0, 255, 0));
    CHECK(isColour(page, page.width - 5, page.height - 5, 0, 0, 255));
    CHECK(isColour(page, 4, page.height - 5, 255, 255, 0));
    std::remove("build/large-6.jpg");
  });

  test("the resize gives a long edge of the maximum or less and refuses a maximum less than 1", [] {
    Image image = makeImage(300, 200);
    fill(image, 0, 0, 300, 200, 50, 100, 150);
    writeFile("build/resize.jpg", jpegOf(image));

    Photo small = loadPhoto("build/resize.jpg", 120);
    CHECK(small.image.width == 120 && small.image.height == 80);
    CHECK(small.source.width == 300 && small.source.height == 200);
    Photo same = loadPhoto("build/resize.jpg", 1000);  // Never larger.
    CHECK(same.image.width == 300 && same.image.height == 200);
    CHECK(errorOf([] { loadPhoto("build/resize.jpg", 0); }) == "The maximum edge must be 1 pixel or more.");
    CHECK(errorOf([] { loadPhoto("build/resize.jpg", NAN); }) == "The maximum edge must be 1 pixel or more.");
    std::remove("build/resize.jpg");
  });

  test("the test photo with orientation 6 gives the same upright photo as with orientation 1", [] {
    Quad upright = writeTestPhoto("build/test-photo-1.jpg", 1);
    Quad turned = writeTestPhoto("build/test-photo-6.jpg", 6);
    CHECK(near(upright.topLeft, turned.topLeft) && near(upright.bottomRight, turned.bottomRight));
    std::vector<uint8_t> uprightMarkers = markersOf(readFile("build/test-photo-1.jpg"));
    CHECK(std::count(uprightMarkers.begin(), uprightMarkers.end(), 0xe1) == 0);

    Decoded stored = decodeImage("build/test-photo-6.jpg");
    CHECK(stored.orientation == 6);
    CHECK(stored.image.width == 3024 && stored.image.height == 4032);
    auto loadStart = std::chrono::steady_clock::now();
    Photo a = loadPhoto("build/test-photo-1.jpg");
    long long uprightMs = msSince(loadStart);
    loadStart = std::chrono::steady_clock::now();
    Photo b = loadPhoto("build/test-photo-6.jpg");
    std::printf("  info: decode of the test photo: orientation 1 %lld ms, orientation 6 %lld ms\n", uprightMs,
                msSince(loadStart));
    CHECK(b.image.width == 4032 && b.image.height == 3024);
    CHECK(b.source.width == 4032 && b.source.height == 3024);
    if (sameSize(a.image, b.image)) {
      double difference = meanDifference(a.image, b.image);
      std::printf("  info: mean difference of the upright photos: %.2f levels\n", difference);
      CHECK(difference < 4);
    }

    auto start = std::chrono::steady_clock::now();
    Photo thumbnail = loadPhoto("build/test-photo-6.jpg", 400);
    encodeJpeg(thumbnail.image, "build/thumbnail.jpg", 90);
    std::printf("  info: thumbnail %d x %d of the test photo: %lld ms\n", thumbnail.image.width,
                thumbnail.image.height, msSince(start));
    CHECK(thumbnail.image.width == 400 && thumbnail.image.height == 300);

    for (double orientation : {0.0, 9.0, 1.5, static_cast<double>(NAN)}) {
      CHECK(errorOf([&] { writeTestPhoto("build/test-photo-x.jpg", orientation); }) ==
            "The orientation must be a whole number from 1 to 8.");
    }
    std::remove("build/test-photo-1.jpg");
    std::remove("build/test-photo-6.jpg");
    std::remove("build/thumbnail.jpg");
  });

  test("the photo size is the upright size from the header and the EXIF orientation", [] {
    Image stored = makeImage(40, 30);
    fill(stored, 0, 0, 40, 30, 128, 128, 128);
    std::string jpeg = jpegOf(stored);
    writeFile("build/size-1.jpg", jpeg);
    writeFile("build/size-6.jpg", withSegments(jpeg, segment(0xe1, exifData({.value = 6}))));
    writeFile("build/size-3.jpg", withSegments(jpeg, segment(0xe1, exifData({.littleEndian = true, .value = 3}))));
    writeFile("build/size.png", pngOf(stored.pixels.get(), 40, 30, 3));

    Size upright = photoSize("build/size-1.jpg");
    CHECK(upright.width == 40 && upright.height == 30);
    Size turned = photoSize("build/size-6.jpg");
    CHECK(turned.width == 30 && turned.height == 40);
    Size upsideDown = photoSize("build/size-3.jpg");
    CHECK(upsideDown.width == 40 && upsideDown.height == 30);
    Size png = photoSize("build/size.png");
    CHECK(png.width == 40 && png.height == 30);
    // The same size as the photo that loadPhoto gives.
    CHECK(loadPhoto("build/size-6.jpg").source.width == turned.width);
    for (const char* name : {"build/size-1.jpg", "build/size-6.jpg", "build/size-3.jpg", "build/size.png"}) {
      std::remove(name);
    }
  });

  test("the photo size reads only the header", [] {
    // A PNG header with no image data: the decode fails, the size does not.
    writeFile("build/size-header.png", pngHeader(3000, 2000, 8, 2) + pngChunk("IEND", ""));
    CHECK(errorOf([] { decodeImage("build/size-header.png"); }) != "");
    Size png = photoSize("build/size-header.png");
    CHECK(png.width == 3000 && png.height == 2000);
    // A 48-megapixel baseline JPEG header on a file of 16 x 16 pixels.
    writeFile("build/size-header.jpg", jpegWithFrame('\xc0', 8000, 6000, 90));
    Size jpeg = photoSize("build/size-header.jpg");
    CHECK(jpeg.width == 8000 && jpeg.height == 6000);
    std::remove("build/size-header.png");
    std::remove("build/size-header.jpg");
  });

  test("the photo size gives the errors of the decode for a file that the decode refuses", [] {
    CHECK(errorOf([] { photoSize("build/no-such-file.jpg"); }) == "Cannot open the file build/no-such-file.jpg.");
    writeFile("build/size-text.jpg", "This is not an image.");
    CHECK(errorOf([] { photoSize("build/size-text.jpg"); }).rfind("Cannot decode the file build/size-text.jpg", 0) == 0);
    writeFile("build/size-large.png", pngHeader(10000, 10000, 8, 2) + pngChunk("IEND", ""));
    CHECK(errorOf([] { photoSize("build/size-large.png"); }) ==
          "The image size 10000 x 10000 is too large. The maximum is 64 megapixels.");
    writeFile("build/size-memory.jpg", jpegWithFrame('\xc2', 8000, 8000, 95));
    CHECK(errorOf([] { photoSize("build/size-memory.jpg"); }) ==
          "The photo is too large to open. The decode needs approximately 769 MB of memory. The maximum is 400 MB.");
    for (const char* name : {"build/size-text.jpg", "build/size-large.png", "build/size-memory.jpg"}) {
      std::remove(name);
    }
  });

  // The outline detector (detect.hpp). The tolerance is 1 % of the long edge of the image, about
  // 2.5 pixels of the gray image of the detector.

  test("the detector finds a light page with a perspective on a dark background", [] {
    Quad page{{130, 70}, {500, 95}, {540, 420}, {100, 400}};
    Image image = sceneImage(640, 480, page, 225, 55);
    addText(image, page);
    addNoise(image, 6, 1);
    checkFinds("perspective", image, page, 6.4);
  });

  test("the detector finds a turned page in a portrait photo", [] {
    Quad page = turnedRectangle(240, 330, 260, 360, 28);
    Image image = sceneImage(480, 640, page, 230, 70);
    addText(image, page);
    addNoise(image, 6, 2);
    checkFinds("turned", image, page, 6.4);
  });

  test("the detector finds a page in strong noise", [] {
    Quad page{{150, 90}, {470, 80}, {500, 400}, {120, 410}};
    Image image = sceneImage(640, 480, page, 200, 80);
    addNoise(image, 50, 3);
    checkFinds("noise", image, page, 6.4);
  });

  test("the detector finds a page with low contrast", [] {
    Quad page{{140, 100}, {480, 85}, {500, 390}, {130, 400}};
    Image image = sceneImage(640, 480, page, 198, 176);
    addNoise(image, 4, 4);
    checkFinds("low contrast", image, page, 6.4);
  });

  test("the detector finds the page and not the straight lines of the table", [] {
    Quad page{{170, 110}, {450, 120}, {440, 380}, {160, 370}};
    Image image = sceneImage(640, 480, page, 228, 90);
    // Dark gaps between the boards of the table, from edge to edge of the photo.
    for (int y = 0; y < 480; y++) {
      for (int x = 0; x < 640; x++) {
        if (!isInQuad(page, {x + 0.5, y + 0.5}) && (x + y / 6) % 70 < 3) std::memset(pixel(image, x, y), 30, 3);
      }
    }
    addText(image, page);
    addNoise(image, 6, 5);
    checkFinds("boards", image, page, 6.4);
  });

  test("the detector finds a light page and not the printed box on it", [] {
    // A form on a light table: the page edge has low contrast, the printed box has high contrast.
    Quad page{{220, 190}, {640, 215}, {640, 830}, {160, 805}};
    Image image = sceneImage(768, 1024, page, 236, 214);
    Quad box{{245, 420}, {600, 440}, {598, 715}, {212, 705}};
    for (int y = 0; y < 1024; y++) {
      for (int x = 0; x < 768; x++) {
        Point p{x + 0.5, y + 0.5};
        // A line of 2 pixels on each side of the box.
        Quad inner{{box.topLeft.x + 2, box.topLeft.y + 2},
                   {box.topRight.x - 2, box.topRight.y + 2},
                   {box.bottomRight.x - 2, box.bottomRight.y - 2},
                   {box.bottomLeft.x + 2, box.bottomLeft.y - 2}};
        if (isInQuad(box, p) && !isInQuad(inner, p)) std::memset(pixel(image, x, y), 60, 3);
      }
    }
    addText(image, page);
    addNoise(image, 3, 11);
    checkFinds("printed box", image, page, 10.24);
  });

  test("the detector finds the larger of two pages and not an outline around the two", [] {
    Quad large{{60, 80}, {330, 80}, {330, 420}, {60, 420}};
    Quad small{{400, 150}, {590, 150}, {590, 360}, {400, 360}};
    Image image = sceneImage(640, 480, {large, small}, 220, 60);
    addNoise(image, 6, 6);
    checkFinds("two pages", image, large, 6.4);
  });

  test("the detector gives no outline for a page that goes out of the photo", [] {
    Quad page{{200, 60}, {760, 90}, {740, 420}, {190, 410}};
    Image image = sceneImage(640, 480, page, 225, 55);
    addText(image, page);
    addNoise(image, 6, 7);
    Detection d = detectPage(image);
    printDetection("out of the photo", d);
    CHECK(!d.found);
    CHECK(isValidDetection(d, 640, 480));
  });

  test("the detector moves a corner that is a little outside the photo to the edge of the photo", [] {
    // The top-left corner is 3 pixels outside the photo: in the margin that the detector accepts.
    Quad page{{-3, 40}, {300, 30}, {320, 260}, {20, 270}};
    Image image = sceneImage(kDetectEdge, 288, page, 225, 55);
    addText(image, page);
    addNoise(image, 6, 12);
    Detection d = detectPage(image);
    printDetection("corner outside", d);
    CHECK(d.found);
    CHECK(isValidDetection(d, kDetectEdge, 288));
    if (d.found) CHECK(cornerError(d.corners, {{0, 40}, {300, 30}, {320, 260}, {20, 270}}) < 4);
  });

  test("the detector gives no outline for a page with one weak side", [] {
    // A light area to the right of the page hides the bottom part of the right side: only about 60 %
    // of that side has an edge.
    Quad page{{120, 80}, {480, 80}, {480, 400}, {120, 400}};
    Quad light{{480, 270}, {640, 270}, {640, 480}, {480, 480}};
    Image image = sceneImage(640, 480, {page, light}, 225, 60);
    addText(image, page);
    addNoise(image, 6, 13);
    Detection d = detectPage(image);
    printDetection("one weak side", d);
    CHECK(!d.found);
    CHECK(d.confidence > 0.5 && d.confidence < kMinConfidence);
  });

  test("the detector finds the page and not an outline with the edge of the table", [] {
    // The page is lighter than the table. The floor below the edge of the table is lighter than the
    // table, thus an outline with the edge of the table as its bottom side has two polarities.
    Quad page{{150, 100}, {450, 100}, {450, 330}, {150, 330}};
    Quad floor{{0, 345}, {640, 345}, {640, 480}, {0, 480}};
    Image image = sceneImage(640, 480, page, 225, 110);
    Image floorImage = sceneImage(640, 480, floor, 200, 0);
    for (int y = 345; y < 480; y++) {
      for (int x = 0; x < 640; x++) *pixel(image, x, y) = *pixel(floorImage, x, y);
    }
    for (int y = 0; y < 480; y++) {
      for (int x = 0; x < 640; x++) pixel(image, x, y)[1] = pixel(image, x, y)[2] = pixel(image, x, y)[0];
    }
    addText(image, page);
    addNoise(image, 6, 14);
    checkFinds("edge of the table", image, page, 6.4);
  });

  test("the detector gives no outline for a blank photo", [] {
    Image blank = makeImage(640, 480);
    fill(blank, 0, 0, 640, 480, 128, 128, 128);
    Detection d = detectPage(blank);
    CHECK(!d.found);
    CHECK(d.confidence == 0);
    addNoise(blank, 30, 8);
    d = detectPage(blank);
    printDetection("noise only", d);
    CHECK(!d.found);
  });

  test("the detector finds the page of the synthetic 12-megapixel photo", [] {
    TestPhoto photo = makeTestPhoto();
    auto start = std::chrono::steady_clock::now();
    Detection d = detectPage(photo.image);
    std::printf("  info: detection on 4032 x 3024 pixels: %lld ms\n", msSince(start));
    printDetection("test photo", d);
    CHECK(d.found);
    if (d.found) CHECK(cornerError(d.corners, photo.page) < 40);
  });

  test("the detector gives corners in the upright source photo", [] {
    std::filesystem::create_directories("build");
    Quad page = writeTestPhoto("build/detect-6.jpg", 6);
    Photo photo = loadPhoto("build/detect-6.jpg", kDetectEdge);
    CHECK(photo.image.width == kDetectEdge && photo.source.width == 4032);
    Detection d = detectPage(photo);
    printDetection("photo with orientation 6", d);
    CHECK(d.found);
    CHECK(isValidDetection(d, photo.source.width, photo.source.height));
    if (d.found) CHECK(cornerError(d.corners, page) < 40);
    std::remove("build/detect-6.jpg");
  });

  test("the detector scales the corners with one scale for each direction", [] {
    // The downscale rounds each edge, thus the two scales are not equal: 1000 / 384 and 742 / 285.
    Quad page{{200, 120}, {800, 140}, {780, 640}, {230, 620}};
    Image image = sceneImage(1000, 742, page, 225, 55);
    addNoise(image, 6, 15);
    GrayImage gray = detectionImage(image);
    CHECK(gray.width == kDetectEdge && gray.height == 285);
    Detection small = detectPage(gray);
    Detection d = detectPage(image);
    CHECK(small.found && d.found);
    auto scaled = [](const Quad& q, double sx, double sy) {
      auto at = [&](Point p) { return Point{p.x * sx, p.y * sy}; };
      return Quad{at(q.topLeft), at(q.topRight), at(q.bottomRight), at(q.bottomLeft)};
    };
    CHECK(cornerError(d.corners, scaled(small.corners, 1000.0 / gray.width, 742.0 / gray.height)) < 1e-6);
    // A photo of 5801 x 4307 pixels, read with a long edge of 384 pixels: 384 x 285 pixels.
    Photo photo{sceneImage(kDetectEdge, 285, scaled(page, 0.384, 0.384), 225, 55), {5801, 4307}};
    small = detectPage(photo.image);
    d = detectPage(photo);
    CHECK(small.found && d.found);
    CHECK(isValidDetection(d, 5801, 4307));
    CHECK(cornerError(d.corners, scaled(small.corners, 5801.0 / kDetectEdge, 4307.0 / 285)) < 1e-6);
  });

  test("the detector image is a small gray copy", [] {
    Image image = makeImage(1000, 500);
    fill(image, 0, 0, 1000, 500, 255, 0, 0);
    fill(image, 500, 0, 1000, 500, 0, 0, 255);
    GrayImage gray = detectionImage(image);
    CHECK(gray.width == kDetectEdge && gray.height == 192);
    CHECK(gray.pixels.size() == static_cast<size_t>(kDetectEdge) * 192);
    // Rec. 601 luma: 0.299 for red and 0.114 for blue.
    if (gray.pixels.size() == static_cast<size_t>(kDetectEdge) * 192) {
      CHECK(std::abs(gray.pixels[0] - 76) <= 1);
      CHECK(std::abs(gray.pixels[kDetectEdge - 1] - 29) <= 1);
    }
    Image small = makeImage(30, 20);
    fill(small, 0, 0, 30, 20, 10, 20, 30);
    GrayImage same = detectionImage(small);
    CHECK(same.width == 30 && same.height == 20);
  });

  test("the detector refuses a gray image that is too large or not complete", [] {
    GrayImage large{kDetectEdge + 1, 10, std::vector<uint8_t>(static_cast<size_t>(kDetectEdge + 1) * 10)};
    CHECK(errorOf([&] { detectPage(large); }) ==
          "The gray image 385 x 10 is too large for the detector. The maximum edge is 384 pixels.");
    GrayImage empty{0, 10, {}};
    CHECK(errorOf([&] { detectPage(empty); }) ==
          "The gray image 0 x 10 is not valid. The width and the height must be 1 pixel or more.");
    GrayImage partial{10, 10, std::vector<uint8_t>(99)};
    CHECK(errorOf([&] { detectPage(partial); }) == "The gray image 10 x 10 has 99 pixels. It must have 100.");
  });

  test("the detector accepts each image size", [] {
    // Very small and very thin images, and a long thin image that the downscale makes 1 pixel wide.
    int sizes[][2] = {{1, 1}, {1, 500}, {500, 1}, {2, 2}, {7, 300}, {300, 7}, {23, 23}, {40, 40}, {1, 100000},
                      {kDetectEdge, kDetectEdge}, {kDetectEdge + 1, 3}};
    for (auto [width, height] : sizes) {
      Image image = makeImage(width, height);
      fill(image, 0, 0, width, height, 0, 0, 0);
      fill(image, width / 4, height / 4, width - width / 4, height - height / 4, 255, 255, 255);
      Detection d = detectPage(image);
      CHECK(isValidDetection(d, width, height));
    }
    // Random scenes of random sizes. The checks are on the shape of each outline, not on the page.
    Random random{9};
    for (int i = 0; i < 300; i++) {
      int width = random.between(1, 120), height = random.between(1, 120);
      Quad page{{random.between(-20, width) * 1.0, random.between(-20, height) * 1.0},
                {random.between(0, width + 20) * 1.0, random.between(-20, height) * 1.0},
                {random.between(0, width + 20) * 1.0, random.between(0, height + 20) * 1.0},
                {random.between(-20, width) * 1.0, random.between(0, height + 20) * 1.0}};
      Image image = sceneImage(width, height, page, random.between(0, 255), random.between(0, 255));
      addNoise(image, random.between(0, 60), random.next());
      Detection d = detectPage(image);
      CHECK(isValidDetection(d, width, height));
    }
  });

  test("the detector takes a short time on a gray image", [] {
    Quad page{{90, 50}, {300, 60}, {320, 270}, {70, 260}};
    Image image = sceneImage(kDetectEdge, 288, page, 225, 55);
    addText(image, page);
    addNoise(image, 10, 10);
    GrayImage gray = detectionImage(image);
    auto start = std::chrono::steady_clock::now();
    for (int i = 0; i < 20; i++) detectPage(gray);
    long long ms = msSince(start);
    std::printf("  info: 20 detections on 384 x 288 pixels: %lld ms\n", ms);
  });

  // Line segments for the snap of the crop editor.

  test("the segments lie along the four sides of a page, with sub-pixel positions", [] {
    // At 8.5 degrees the nearest Hough line is 0.5 degrees wrong: up to 1 pixel from the side at its
    // ends. Only the fit puts the ends in a quarter of a pixel.
    Quad page = turnedRectangle(192, 144, 240, 170, 8.5);
    Image image = pageScene(kDetectEdge, 288, page, 21);
    std::vector<Segment> segments = findSegments(detectionImage(image));
    std::printf("  info: %zu segments\n", segments.size());
    CHECK(hasSegmentOnSide(segments, page.topLeft, page.topRight, 0.25));
    CHECK(hasSegmentOnSide(segments, page.topRight, page.bottomRight, 0.25));
    CHECK(hasSegmentOnSide(segments, page.bottomRight, page.bottomLeft, 0.25));
    CHECK(hasSegmentOnSide(segments, page.bottomLeft, page.topLeft, 0.25));
    for (const Segment& s : segments) {
      for (Point p : {s.start, s.end}) CHECK(p.x >= 0 && p.y >= 0 && p.x <= kDetectEdge && p.y <= 288);
    }
  });

  test("the segments do not change the outline of the detector", [] {
    Quad page = turnedRectangle(192, 144, 240, 170, 8);
    Image image = pageScene(kDetectEdge, 288, page, 21);
    GrayImage gray = detectionImage(image);
    Detection before = detectPage(gray);
    findSegments(gray);
    CHECK(sameDetection(before, detectPage(gray)));
  });

  test("a flat image gives no segment", [] {
    Image blank = makeImage(640, 480);
    fill(blank, 0, 0, 640, 480, 128, 128, 128);
    CHECK(findSegments(detectionImage(blank)).empty());
    GrayImage small{20, 20, std::vector<uint8_t>(400, 0)};
    for (int y = 5; y < 15; y++) std::memset(small.pixels.data() + y * 20 + 5, 255, 10);
    CHECK(findSegments(small).empty());
  });

  test("a segment ends at the true ends of the side", [] {
    GrayImage image = grayScene(kDetectEdge, 288, [](int x, int y) { return x >= 40 && x < 340 && y >= 100 && y < 200; });
    std::vector<Segment> top = segmentsOnRow(findSegments(image), 100);
    CHECK(top.size() == 1);
    CHECK(!top.empty() && spans(top[0], 40, 340, 0.5));
  });

  test("a gap of more than 3 steps along a side gives the longer part only", [] {
    // A slit of 4 pixels at x = 200 across the page. Measured: it leaves a gap of 4 steps with no
    // edge pixel along the top side. The left part (160 pixels) is longer than the right part.
    GrayImage image = grayScene(kDetectEdge, 288, [](int x, int y) {
      return x >= 40 && x < 340 && !(x >= 200 && x < 204) && y >= 100 && y < 200;
    });
    std::vector<Segment> top = segmentsOnRow(findSegments(image), 100);
    CHECK(top.size() == 1);
    CHECK(!top.empty() && spans(top[0], 40, 200, 0.5));
  });

  test("a gap of 3 steps or less along a side gives one segment", [] {
    // A slit of 5 pixels. Measured: the blur gives edge pixels in the slit, which leave a gap of only 2
    // steps along the top side.
    GrayImage image = grayScene(kDetectEdge, 288, [](int x, int y) {
      return x >= 40 && x < 340 && !(x >= 200 && x < 205) && y >= 100 && y < 200;
    });
    std::vector<Segment> top = segmentsOnRow(findSegments(image), 100);
    CHECK(top.size() == 1);
    CHECK(!top.empty() && spans(top[0], 40, 340, 0.5));
  });

  test("a line with no run of the minimum length gives no segment", [] {
    // Two pages of 24 pixels with a gap of 10 pixels on one row. Their top sides give one line of the
    // Hough transform, but its longest run (24 steps) is shorter than the minimum length: a tenth of
    // the short edge (28 pixels). The vertical sides (100 pixels) give segments.
    GrayImage image = grayScene(kDetectEdge, 288, [](int x, int y) {
      return ((x >= 100 && x < 124) || (x >= 134 && x < 158)) && y >= 100 && y < 200;
    });
    std::vector<Segment> segments = findSegments(image);
    CHECK(segmentsOnRow(segments, 100).empty());
    CHECK(!segments.empty());
  });

  test("the segment ends stay in the image", [] {
    // A page edge at 54 degrees that goes out of the image. Measured: the fit puts one end 0.8 pixels
    // outside the image.
    double a = 54 * M_PI / 180;
    GrayImage image = grayScene(kDetectEdge, 288, [&](int x, int y) {
      return -(x + 0.5 - 192) * std::sin(a) + (y + 0.5 - 144) * std::cos(a) > -113;
    });
    std::vector<Segment> segments = findSegments(image);
    CHECK(!segments.empty());
    for (const Segment& s : segments) {
      for (Point p : {s.start, s.end}) CHECK(p.x >= 0 && p.y >= 0 && p.x <= kDetectEdge && p.y <= 288);
    }
  });

  test("the segments are 40 or less", [] {
    // findSegments gives at most one segment for each line of the Hough transform, which gives the 40
    // strongest lines. 45 short dark strokes, each in its own cell and at its own angle (4 degrees
    // apart, more than the peak window of the Hough transform), give 45 lines: more than the limit.
    // Most of the image is flat, thus the edge threshold stays low.
    std::vector<Quad> strokes;
    for (int k = 0; k < 45; k++) {
      double cx = (k % 8 + 0.5) * kDetectEdge / 8.0, cy = (k / 8 + 0.5) * 288 / 6.0;
      strokes.push_back(turnedRectangle(cx, cy, 44, 2, k * 4));
    }
    Image image = sceneImage(kDetectEdge, 288, strokes, 40, 220);
    std::vector<Segment> segments = findSegments(detectionImage(image));
    std::printf("  info: %zu segments for 45 strokes\n", segments.size());
    CHECK(segments.size() == 40);
  });

  test("findSegments refuses a gray image as detectPage does", [] {
    GrayImage large{kDetectEdge + 1, 10, std::vector<uint8_t>(static_cast<size_t>(kDetectEdge + 1) * 10)};
    CHECK(errorOf([&] { findSegments(large); }) ==
          "The gray image 385 x 10 is too large for the detector. The maximum edge is 384 pixels.");
    GrayImage partial{10, 10, std::vector<uint8_t>(99)};
    CHECK(errorOf([&] { findSegments(partial); }) == "The gray image 10 x 10 has 99 pixels. It must have 100.");
  });

  test("the segments of a photo are in the pixels of the upright source photo", [] {
    // A photo of 5801 x 4307 pixels, read with a long edge of 384 pixels: 384 x 285 pixels.
    Quad page{{77, 46}, {307, 54}, {300, 246}, {88, 238}};
    Photo photo{pageScene(kDetectEdge, 285, page, 22), {5801, 4307}};
    std::vector<Segment> small = findSegments(detectionImage(photo.image));
    std::vector<Segment> segments = findSegments(photo);
    CHECK(!segments.empty() && segments.size() == small.size());
    double sx = 5801.0 / kDetectEdge, sy = 4307.0 / 285;
    for (size_t i = 0; i < std::min(segments.size(), small.size()); i++) {
      CHECK(std::abs(segments[i].start.x - small[i].start.x * sx) < 1e-6);
      CHECK(std::abs(segments[i].start.y - small[i].start.y * sy) < 1e-6);
      CHECK(std::abs(segments[i].end.x - small[i].end.x * sx) < 1e-6);
      CHECK(std::abs(segments[i].end.y - small[i].end.y * sy) < 1e-6);
    }
  });

  // One decode for the detector and the page.

  test("one decode gives the same pixels as two loadPhoto calls", [] {
    std::filesystem::create_directories("build");
    // The 12-megapixel test photo stored turned, a photo of more than 16 megapixels stored turned,
    // and a photo that is smaller than the detector image.
    writeTestPhoto("build/preview-test.jpg", 6);
    Image large = applyOrientation(patternImage(5000, 4000), inverseOrientation(6));
    writeFile("build/preview-large.jpg", withSegments(jpegOf(large), exifSegment(6)));
    writeFile("build/preview-small.jpg", jpegOf(patternImage(100, 60)));
    for (const char* path : {"build/preview-test.jpg", "build/preview-large.jpg", "build/preview-small.jpg"}) {
      PhotoAndPreview both = loadPhotoAndPreview(path, kDetectEdge);
      Photo photo = loadPhoto(path);
      Photo preview = loadPhoto(path, kDetectEdge);
      CHECK(sameImage(both.photo.image, photo.image));
      CHECK(sameImage(both.preview.image, preview.image));
      CHECK(both.photo.source.width == photo.source.width && both.photo.source.height == photo.source.height);
      CHECK(both.preview.source.width == photo.source.width && both.preview.source.height == photo.source.height);
    }
    CHECK(errorOf([] { loadPhotoAndPreview("build/preview-small.jpg", 0); }) ==
          "The maximum edge must be 1 pixel or more.");
    std::remove("build/preview-test.jpg");
    std::remove("build/preview-large.jpg");
    std::remove("build/preview-small.jpg");
  });

  test("the preview base keeps the crop ratio, the turn and the original colours", [] {
    Image source = makeImage(320, 240);
    fill(source, 0, 0, 320, 240, 140, 140, 140);
    fill(source, 40, 60, 100, 120, 210, 30, 30);
    writeFile("build/crop.png", pngOf(source.row(0), 320, 240, 3));
    Quad crop{{40, 60}, {280, 60}, {280, 180}, {40, 180}};
    auto base = preparePreview("build/crop.png", crop, "build/base.jpg", 120);
    CHECK(base.width == 120 && base.height == 60);
    Image small = decodeImage("build/base.jpg").image;
    CHECK(small.width == 120 && small.height == 60 && isColour(small, 12, 12, 210, 30, 30) &&
          isColour(small, 80, 40, 140, 140, 140));

    Quad turned{crop.bottomLeft, crop.topLeft, crop.topRight, crop.bottomRight};
    preparePreview("build/crop.png", turned, "build/base.jpg", 1280);
    Image upright = decodeImage("build/base.jpg").image;
    CHECK(upright.width == 120 && upright.height == 240 && isColour(upright, 90, 30, 210, 30, 30));
    std::remove("build/crop.png");
    std::remove("build/base.jpg");
  });

  test("Original keeps the base pixels and Colour is near the full page at the preview size", [] {
    Quad page = writeTestPhoto("build/source-6.jpg", 6);
    auto base = preparePreview("build/source-6.jpg", page, "build/base.jpg", 1280);
    CHECK(base.width == 1280);
    auto original = previewFilter("build/base.jpg", "build/filtered.jpg", "original", 1);
    CHECK(original.autoChoice == "original");
    CHECK(peakSignalToNoise(decodeImage("build/base.jpg").image, decodeImage("build/filtered.jpg").image) > 35);

    auto start = std::chrono::steady_clock::now();
    auto colour = previewFilter("build/base.jpg", "build/filtered.jpg", "colour", 1);
    std::printf("  previewFilter at 1280 px: %lld ms\n", msSince(start));
    CHECK(colour.width == base.width && colour.height == base.height && colour.autoChoice == "colour");
    processPhoto("build/source-6.jpg", page, "build/full.jpg", 90, "colour", 1);
    Image reference = downscale(decodeImage("build/full.jpg").image, {base.width, base.height});
    double psnr = peakSignalToNoise(reference, decodeImage("build/filtered.jpg").image);
    std::printf("  Colour preview PSNR: %.2f dB\n", psnr);
    // The 64 px blocks cover different areas at the two sizes. Allow 1.6 dB below
    // the 36.64 dB of this photo for differences in rounding and JPEG loss.
    CHECK(psnr >= 35);
    for (const char* file : {"source-6.jpg", "base.jpg", "filtered.jpg", "full.jpg"}) {
      std::remove((std::string("build/") + file).c_str());
    }
  });

  test("the preview refuses a bad edge, filter or intensity", [] {
    encodeJpeg(patternImage(32, 32), "build/base.jpg", 95);
    Quad full{{0, 0}, {32, 0}, {32, 32}, {0, 32}};
    CHECK(errorOf([&] { preparePreview("build/base.jpg", full, "build/out.jpg", 0); }) ==
          "The preview edge must be 1 pixel or more.");
    CHECK(errorOf([&] { previewFilter("build/base.jpg", "build/out.jpg", "unknown", 1); }) ==
          "The page filter is unknown.");
    CHECK(errorOf([&] { previewFilter("build/base.jpg", "build/out.jpg", "original", -0.1); }) ==
          "The filter intensity must be from 0 to 1.");
    std::remove("build/base.jpg");
  });

  test("processPhoto checks the crop for blur and glare before the filter", [] {
    Quad full{{0, 0}, {640, 0}, {640, 480}, {0, 480}};
    auto process = [&](const Image& image) {
      writeFile("build/quality.png", pngOf(image.row(0), 640, 480, 3));
      return processPhoto("build/quality.png", full, "build/quality.jpg", 90, "black-and-white");
    };

    Image page = pageScene(640, 480, full, 31);
    PageRun sharp = process(page);
    CHECK(!sharp.blurry && !sharp.glare);
    PageRun blurred = process(boxBlurred(page, 3));
    CHECK(blurred.blurry && !blurred.glare);

    // The filter makes the paper white. Only the original crop shows the spot.
    for (int y = 40; y < 120; y++) std::memset(pixel(page, 200, y), 255, 80 * 3);
    PageRun spot = process(page);
    CHECK(spot.glare && !spot.blurry);

    std::memset(page.row(0), 255, 640 * 480 * 3);
    CHECK(!process(page).glare);
    std::remove("build/quality.png");
    std::remove("build/quality.jpg");
  });

  test("ten edits from the source keep the final bytes, but ten edits from the last page lose detail", [] {
    Image source = patternImage(128, 96);
    writeFile("build/edits.png", pngOf(source.row(0), 128, 96, 3));
    Quad full{{0, 0}, {128, 0}, {128, 96}, {0, 96}};
    auto render = [&](const char* input, const char* output, const char* filter, double intensity) {
      return processPhoto(input, full, output, 90, filter, intensity);
    };
    PageRun direct = render("build/edits.png", "build/direct.jpg", "colour", 1);
    CHECK(direct.autoChoice == "colour" && direct.filterMs >= direct.enhanceMs && direct.enhanceMs > 0);
    enhance(source);
    encodeJpeg(source, "build/old.jpg", 90);
    CHECK(readFile("build/direct.jpg") == readFile("build/old.jpg"));

    const char* filters[] = {"auto", "greyscale", "whiteboard", "faded-text", "colour"};
    for (int i = 0; i < 10; i++) {
      double intensity = (i + 1) / 10.0;
      PageRun edit = render("build/edits.png", "build/edit.jpg", filters[i % 5], intensity);
      if (i == 0) CHECK(edit.autoChoice == "colour");
      render(i == 0 ? "build/edits.png" : "build/chain.jpg", "build/chain.jpg", filters[i % 5], intensity);
    }
    render("build/edits.png", "build/edit.jpg", "colour", 1);
    CHECK(readFile("build/edit.jpg") == readFile("build/direct.jpg"));
    Image reference = decodeImage("build/direct.jpg").image;
    Image chain = decodeImage("build/chain.jpg").image;
    CHECK(sameSize(reference, chain));
    double psnr = peakSignalToNoise(reference, chain);
    std::printf("  PSNR of the chain: %.2f dB\n", psnr);
    CHECK(psnr < 40);
    for (const char* file : {"edits.png", "direct.jpg", "old.jpg", "edit.jpg", "chain.jpg"}) {
      std::remove((std::string("build/") + file).c_str());
    }
  });

  test("the page run with no corners finds the page and gives the page of the corners that it found", [] {
    Quad page = writeTestPhoto("build/process-6.jpg", 6);

    PageRun found = processPhoto("build/process-6.jpg", std::nullopt, "build/process-found.jpg", 90);

    CHECK(found.detection.has_value());
    if (!found.detection.has_value() || !found.detection->found) return;
    const Detection& d = *found.detection;
    printDetection("page run with orientation 6", d);
    CHECK(cornerError(d.corners, page) < 40);
    CHECK(d.confidence >= kMinConfidence);
    CHECK(found.detectMs > 0);
    // The same outline as from the small photo that the accuracy tool reads.
    Detection alone = detectPage(loadPhoto("build/process-6.jpg", kDetectEdge));
    CHECK(alone.found && cornerError(d.corners, alone.corners) == 0 && alone.confidence == d.confidence);
    CHECK(found.source.width == 4032 && found.source.height == 3024);
    CHECK(found.working.width == 4032 && found.working.height == 3024);

    PageRun given = processPhoto("build/process-6.jpg", d.corners, "build/process-given.jpg", 90);

    CHECK(found.page.width == given.page.width && found.page.height == given.page.height);
    std::string foundFile = readFile("build/process-found.jpg");
    CHECK(!foundFile.empty() && foundFile == readFile("build/process-given.jpg"));
    std::remove("build/process-6.jpg");
    std::remove("build/process-found.jpg");
    std::remove("build/process-given.jpg");
  });

  test("the page run with no corners and no outline gives the full photo and tells that it found none", [] {
    // A flat gray photo, stored turned with orientation 6: 800 x 600 pixels upright.
    Image stored = makeImage(600, 800);
    fill(stored, 0, 0, 600, 800, 128, 128, 128);
    writeFile("build/process-flat.jpg", withSegments(jpegOf(stored), exifSegment(6)));

    PageRun run = processPhoto("build/process-flat.jpg", std::nullopt, "build/process-flat-page.jpg", 90);

    CHECK(run.detection.has_value() && !run.detection->found);
    CHECK(run.source.width == 800 && run.source.height == 600);
    CHECK(run.page.width == 800 && run.page.height == 600);
    PageRun full = processPhoto("build/process-flat.jpg", Quad{{0, 0}, {800, 0}, {800, 600}, {0, 600}},
                                "build/process-flat-full.jpg", 90);
    std::string page = readFile("build/process-flat-page.jpg");
    CHECK(!page.empty() && page == readFile("build/process-flat-full.jpg"));
    CHECK(!full.detection.has_value());
    std::remove("build/process-flat.jpg");
    std::remove("build/process-flat-page.jpg");
    std::remove("build/process-flat-full.jpg");
  });

  test("the page run with corners from the caller does not run the detector", [] {
    Quad page = writeTestPhoto("build/process-1.jpg", 1);

    PageRun run = processPhoto("build/process-1.jpg", page, "build/process-1-page.jpg", 90);

    CHECK(!run.detection.has_value());
    CHECK(run.detectMs == 0);
    Size expected = outputSize(page);
    CHECK(run.page.width == expected.width && run.page.height == expected.height);
    CHECK(errorOf([] {
            processPhoto("build/process-1.jpg", Quad{{0, 0}, {5000, 0}, {4032, 3024}, {0, 3024}},
                         "build/process-1-page.jpg", 90);
          }) == "Corner (5000, 0) is outside the image (4032 x 3024).");
    std::remove("build/process-1.jpg");
    std::remove("build/process-1-page.jpg");
  });

  test("the page run with a segmenter uses its outline and gives it the small upright photo one time", [] {
    Quad page = writeTestPhoto("build/process-seg.jpg", 6);
    int calls = 0;
    int width = 0, height = 0;
    // A segmenter that is sure of a page in the centre of the photo, with its corners from 0 to 1.
    Segmenter segmenter = [&](const Image& upright) {
      calls++;
      width = upright.width;
      height = upright.height;
      return Segmentation{true, {{0.25, 0.25}, {0.75, 0.25}, {0.75, 0.75}, {0.25, 0.75}}, 0.9};
    };

    PageRun run = processPhoto("build/process-seg.jpg", std::nullopt, "build/process-seg-page.jpg", 90,
                               "colour", 1, false, segmenter);

    CHECK(calls == 1);
    // The detector copy of the upright 4032 x 3024 photo.
    CHECK(width == kDetectEdge && height == 288);
    CHECK(run.detection.has_value() && run.detection->found);
    if (!run.detection.has_value() || !run.detection->found) return;
    CHECK(near(run.detection->corners.topLeft, {1008, 756}));
    CHECK(near(run.detection->corners.bottomRight, {3024, 2268}));
    CHECK(run.detection->confidence == 0.9);
    CHECK(run.page.width == 2016 && run.page.height == 1512);

    // A segmenter that is not sure gives the outline of the classic detector.
    Segmenter unsure = [](const Image&) {
      return Segmentation{true, {{0.25, 0.25}, {0.75, 0.25}, {0.75, 0.75}, {0.25, 0.75}}, 0.5};
    };
    PageRun classic = processPhoto("build/process-seg.jpg", std::nullopt, "build/process-seg-page.jpg", 90,
                                   "colour", 1, false, unsure);
    CHECK(classic.detection.has_value() && classic.detection->found);
    if (classic.detection.has_value() && classic.detection->found) {
      CHECK(cornerError(classic.detection->corners, page) < 40);
    }

    // With corners from the caller, no detector runs.
    calls = 0;
    processPhoto("build/process-seg.jpg", page, "build/process-seg-page.jpg", 90, "colour", 1, false, segmenter);
    CHECK(calls == 0);
    std::remove("build/process-seg.jpg");
    std::remove("build/process-seg-page.jpg");
  });

  // The choice between the segmentation outline and the classic outline (choose-outline.hpp).

  test("the confidence limit has the value that the accuracy data gave", [] {
    // The other tests use the constant by its name. This check makes a change of the value visible:
    // a new value needs a new accuracy run (ARCHITECTURE.md, "Confidence limit").
    CHECK(kMinSegmentationConfidence == 0.8);
  });

  test("a sure segmentation outline is used, in the pixels of the source photo", [] {
    Detection classic{true, {{10, 10}, {90, 10}, {90, 70}, {10, 70}}, 0.95};
    Segmentation sure{true, {{0.1, 0.2}, {0.9, 0.1}, {0.8, 0.9}, {0.2, 0.8}}, kMinSegmentationConfidence};

    ChosenOutline chosen = chooseOutline(classic, sure, {1000, 500});

    CHECK(chosen.source == OutlineSource::segmentation);
    CHECK(chosen.detection.found);
    CHECK(chosen.detection.confidence == kMinSegmentationConfidence);
    CHECK(near(chosen.detection.corners.topLeft, {100, 100}));
    CHECK(near(chosen.detection.corners.topRight, {900, 50}));
    CHECK(near(chosen.detection.corners.bottomRight, {800, 450}));
    CHECK(near(chosen.detection.corners.bottomLeft, {200, 400}));
  });

  test("a segmentation outline below the confidence limit gives the classic result", [] {
    Segmentation unsure{true, {{0.1, 0.1}, {0.9, 0.1}, {0.9, 0.9}, {0.1, 0.9}}, kMinSegmentationConfidence - 0.01};
    Detection found{true, {{10, 10}, {90, 10}, {90, 70}, {10, 70}}, 0.95};
    Detection none{false, {}, 0.4};

    ChosenOutline withClassic = chooseOutline(found, unsure, {100, 80});
    ChosenOutline withNone = chooseOutline(none, unsure, {100, 80});

    CHECK(withClassic.source == OutlineSource::classic);
    CHECK(withClassic.detection.found && near(withClassic.detection.corners.bottomRight, {90, 70}));
    CHECK(withClassic.detection.confidence == 0.95);
    CHECK(withNone.source == OutlineSource::classic);
    CHECK(!withNone.detection.found && withNone.detection.confidence == 0.4);
  });

  test("no segmentation outline, a corner that is not a number or a shape that is not convex gives the classic result",
       [] {
         Detection classic{true, {{10, 10}, {90, 10}, {90, 70}, {10, 70}}, 0.95};
         Quad crossed{{0.1, 0.1}, {0.9, 0.9}, {0.9, 0.1}, {0.1, 0.9}};
         Quad collinear{{0.1, 0.1}, {0.5, 0.1}, {0.9, 0.1}, {0.1, 0.9}};
         // Two corners out of the image on the same side become one point after the clamp.
         Quad flatAfterClamp{{-0.5, -0.2}, {1.5, -0.2}, {1.5, -0.1}, {-0.5, -0.1}};
         Quad nan{{NAN, 0.1}, {0.9, 0.1}, {0.9, 0.9}, {0.1, 0.9}};
         Quad infinite{{0.1, 0.1}, {INFINITY, 0.1}, {0.9, 0.9}, {0.1, 0.9}};
         Quad good{{0.1, 0.1}, {0.9, 0.1}, {0.9, 0.9}, {0.1, 0.9}};
         for (const Segmentation& s :
              {Segmentation{false, {}, 0}, Segmentation{false, good, 1}, Segmentation{true, crossed, 1},
               Segmentation{true, collinear, 1}, Segmentation{true, flatAfterClamp, 1}, Segmentation{true, nan, 1},
               Segmentation{true, infinite, 1}}) {
           ChosenOutline chosen = chooseOutline(classic, s, {100, 80});
           CHECK(chosen.source == OutlineSource::classic);
           CHECK(chosen.detection.found && near(chosen.detection.corners.topLeft, {10, 10}));
         }
       });

  test("a segmentation outline is clamped into the photo and put in the order of the detector", [] {
    Detection none{false, {}, 0};
    // A little out of the image, counter-clockwise on the screen, and the first corner is not the corner
    // with the smallest x + y.
    Segmentation s{true, {{1.02, 0.1}, {0.1, -0.03}, {0.1, 0.9}, {0.9, 0.9}}, 0.95};

    ChosenOutline chosen = chooseOutline(none, s, {200, 100});

    CHECK(chosen.source == OutlineSource::segmentation);
    const Quad& q = chosen.detection.corners;
    CHECK(near(q.topLeft, {20, 0}));
    CHECK(near(q.topRight, {200, 10}));
    CHECK(near(q.bottomRight, {180, 90}));
    CHECK(near(q.bottomLeft, {20, 90}));
    // The page step accepts these corners.
    checkCorners(q, 200, 100);
  });

  // The camera frame entry (detectFrame in detect.hpp).

  test("the frame detector gives the mean light level with no page and ignores row padding", [] {
    std::vector<uint8_t> bytes(80 * 48, 255);
    for (int y = 0; y < 48; y++) std::fill_n(bytes.data() + y * 80, 64, 51);
    GrayFrame frame{bytes.data(), bytes.size(), 64, 48, 80, 90};
    FrameDetection uniform = detectFrame(frame);
    CHECK(!uniform.detection.found);
    CHECK(std::abs(uniform.lightLevel - 0.2) < 1e-6);
    for (int y = 0; y < 24; y++) std::fill_n(bytes.data() + y * 80, 64, 0);
    CHECK(std::abs(detectFrame(frame).lightLevel - 0.1) < 1e-6);
  });

  test("the frame detector gives the same result as the photo detector for the same gray pixels", [] {
    Quad page{{130, 70}, {500, 95}, {540, 420}, {100, 400}};
    // 640 x 480 is downscaled to the detector size; 320 x 240 is not.
    for (int scale : {2, 1}) {
      Quad scaled{{page.topLeft.x / scale, page.topLeft.y / scale},
                  {page.topRight.x / scale, page.topRight.y / scale},
                  {page.bottomRight.x / scale, page.bottomRight.y / scale},
                  {page.bottomLeft.x / scale, page.bottomLeft.y / scale}};
      Image upright = sceneImage(640 / scale, 480 / scale, scaled, 225, 55);
      addText(upright, scaled);
      addNoise(upright, 6, 21);
      // Make the three channels equal, as in a gray photo.
      for (int y = 0; y < upright.height; y++) {
        for (int x = 0; x < upright.width; x++) std::memset(pixel(upright, x, y), pixel(upright, x, y)[0], 3);
      }
      Detection expected = detectPage(upright);
      CHECK(expected.found);
      for (int rotation : {0, 90, 180, 270}) {
        for (int padding : {0, 48}) {
          TestFrame t = frameOf(upright, rotation, padding);
          FrameDetection d = detectFrame(t.frame);
          printDetection("frame", d.detection);
          CHECK(d.uprightWidth == upright.width && d.uprightHeight == upright.height);
          CHECK(d.lightLevel > 0 && d.lightLevel < 1);
          CHECK(sameDetection(d.detection, expected));
        }
      }
    }
  });

  test("the frame detector finds a turned page in a turned frame", [] {
    Quad page = turnedRectangle(240, 330, 260, 360, 28);
    Image upright = sceneImage(480, 640, page, 230, 70);
    addText(upright, page);
    addNoise(upright, 6, 22);
    for (int rotation : {0, 90, 180, 270}) {
      TestFrame t = frameOf(upright, rotation, 16);
      FrameDetection d = detectFrame(t.frame);
      CHECK(d.detection.found);
      CHECK(isValidDetection(d.detection, 480, 640));
      if (d.detection.found) CHECK(cornerError(d.detection.corners, page) < 6.4);
    }
  });

  test("the frame detector accepts a last row that is shorter than the row stride", [] {
    Image upright = sceneImage(64, 48, Quad{{10, 8}, {54, 8}, {54, 40}, {10, 40}}, 220, 40);
    TestFrame t = frameOf(upright, 0, 12);
    t.frame.byteCount = static_cast<size_t>(t.frame.rowStride) * 47 + 64;
    FrameDetection d = detectFrame(t.frame);
    CHECK(d.uprightWidth == 64 && d.uprightHeight == 48);
    CHECK(isValidDetection(d.detection, 64, 48));
  });

  test("the frame detector refuses an empty, a short or a wrong frame", [] {
    std::vector<uint8_t> bytes(100 * 10, 128);
    GrayFrame good{bytes.data(), bytes.size(), 100, 10, 100, 0};
    CHECK(errorOf([&] { detectFrame(good); }).empty());
    GrayFrame noPixels = good;
    noPixels.pixels = nullptr;
    CHECK(errorOf([&] { detectFrame(noPixels); }) == "The camera frame has no pixels.");
    GrayFrame empty = good;
    empty.byteCount = 0;
    CHECK(errorOf([&] { detectFrame(empty); }) == "The camera frame has no pixels.");
    GrayFrame short1 = good;
    short1.byteCount = 100 * 9 + 99;
    CHECK(errorOf([&] { detectFrame(short1); }) ==
          "The camera frame 100 x 10 needs 1000 bytes with a row stride of 100. It has 999.");
    GrayFrame stride = good;
    stride.rowStride = 99;
    CHECK(errorOf([&] { detectFrame(stride); }) ==
          "The row stride 99 of the camera frame is less than its width 100.");
    GrayFrame size = good;
    size.width = 0;
    CHECK(errorOf([&] { detectFrame(size); }) == "The image size 0 x 10 is not valid. The width and the height must be 1 pixel or more.");
    for (int rotation : {-90, 45, 360}) {
      GrayFrame turned = good;
      turned.rotation = rotation;
      CHECK(errorOf([&] { detectFrame(turned); }) ==
            "The rotation " + std::to_string(rotation) + " is not valid. It must be 0, 90, 180 or 270.");
    }
    // A tiny frame gives no outline, not an error.
    uint8_t one = 200;
    FrameDetection tiny = detectFrame(GrayFrame{&one, 1, 1, 1, 1, 90});
    CHECK(!tiny.detection.found && tiny.uprightWidth == 1 && tiny.uprightHeight == 1);
  });

  test("the frame detector takes a short time on a 640 x 480 frame", [] {
    Quad page{{130, 70}, {500, 95}, {540, 420}, {100, 400}};
    Image upright = sceneImage(640, 480, page, 225, 55);
    addText(upright, page);
    addNoise(upright, 10, 23);
    TestFrame t = frameOf(upright, 90, 64);
    auto start = std::chrono::steady_clock::now();
    for (int i = 0; i < 20; i++) detectFrame(t.frame);
    std::printf("  info: 20 frame detections on 640 x 480 pixels: %lld ms\n", msSince(start));
  });

  // The sharpness figure of the page in a camera frame (sharpness.hpp).

  test("the sharpness figure of a sharp page is clearly higher than of the blurred page", [] {
    Quad page{{130, 70}, {500, 95}, {540, 420}, {100, 400}};
    Image sharp = pageScene(640, 480, page, 31);
    Quad corners = normalizedQuad(page, 640, 480);
    for (int rotation : {0, 90, 180, 270}) {
      double s = frameSharpness(frameOf(sharp, rotation, 0).frame, corners);
      double b1 = frameSharpness(frameOf(boxBlurred(sharp, 1), rotation, 0).frame, corners);
      double b2 = frameSharpness(frameOf(boxBlurred(sharp, 2), rotation, 0).frame, corners);
      std::printf("  info: rotation %d: sharp %.3f, blur radius 1 %.3f, blur radius 2 %.3f\n", rotation, s, b1, b2);
      CHECK(s > 0.3);
      CHECK(s > 1.5 * b1);
      CHECK(b1 > b2);
      CHECK(b2 > 0);
    }
  });

  test("the sharpness figure does not change with the turn of the frame or the row padding", [] {
    Quad page{{130, 70}, {500, 95}, {540, 420}, {100, 400}};
    Image upright = pageScene(640, 480, page, 32);
    Quad corners = normalizedQuad(page, 640, 480);
    double upright0 = frameSharpness(frameOf(upright, 0, 0).frame, corners);
    for (int rotation : {0, 90, 180, 270}) {
      TestFrame plain = frameOf(upright, rotation, 0);
      TestFrame padded = frameOf(upright, rotation, 48);
      double a = frameSharpness(plain.frame, corners);
      // The padding bytes have random values: when the function read them, the figure would change.
      CHECK(a == frameSharpness(padded.frame, corners));
      CHECK(std::abs(a - upright0) < 0.1 * upright0);
    }
  });

  test("the sharpness figure reads only the area in the outline", [] {
    // A blurred page on a background with sharp noise.
    Quad page{{160, 120}, {480, 120}, {480, 360}, {160, 360}};
    Image image = boxBlurred(pageScene(640, 480, page, 33), 2);
    Random random{34};
    for (int y = 0; y < 480; y++) {
      for (int x = 0; x < 640; x++) {
        if (x >= 150 && x < 490 && y >= 110 && y < 370) continue;
        std::memset(pixel(image, x, y), random.between(0, 1) == 0 ? 20 : 235, 3);
      }
    }
    Quad inner{{170, 130}, {470, 130}, {470, 350}, {170, 350}};
    double inPage = frameSharpness(frameOf(image, 0, 0).frame, normalizedQuad(inner, 640, 480));
    double all = frameSharpness(frameOf(image, 0, 0).frame, Quad{{0, 0}, {1, 0}, {1, 1}, {0, 1}});
    std::printf("  info: blurred page %.3f, full frame with sharp noise %.3f\n", inPage, all);
    CHECK(all > 1.5 * inPage);
  });

  test("the sharpness figure reads the correct region of the frame after each turn", [] {
    // Sharp detail only in the upright top-left part; the other parts are flat gray. A wrong turn of
    // the corners reads a different part of the memory: then the page gives about 0.
    Quad page{{30, 25}, {290, 30}, {285, 215}, {25, 210}};
    Image scene = pageScene(640, 480, page, 41);
    for (int y = 0; y < 480; y++) {
      for (int x = 0; x < 640; x++) {
        if (x >= 320 || y >= 240) std::memset(pixel(scene, x, y), 128, 3);
      }
    }
    Quad corners = normalizedQuad(page, 640, 480);
    Quad flat = normalizedQuad(Quad{{360, 270}, {610, 270}, {610, 450}, {360, 450}}, 640, 480);
    for (int rotation : {0, 90, 180, 270}) {
      TestFrame t = frameOf(scene, rotation, 16);
      double detail = frameSharpness(t.frame, corners);
      double none = frameSharpness(t.frame, flat);
      std::printf("  info: rotation %d: top-left page %.3f, flat bottom-right %.3f\n", rotation, detail, none);
      CHECK(detail > 0.3);
      CHECK(none < 0.01);
    }
  });

  test("the sharpness figure does not depend much on the page size or the frame size", [] {
    Quad large{{60, 40}, {580, 40}, {580, 440}, {60, 440}};
    Quad small{{220, 160}, {420, 160}, {420, 320}, {220, 320}};
    double l = frameSharpness(frameOf(pageScene(640, 480, large, 35), 90, 0).frame, normalizedQuad(large, 640, 480));
    double s = frameSharpness(frameOf(pageScene(640, 480, small, 36), 90, 0).frame, normalizedQuad(small, 640, 480));
    std::printf("  info: large page %.3f, small page %.3f\n", l, s);
    CHECK(std::abs(l - s) < 0.2 * l);
    // The same scene in a frame of 1920 x 1440 pixels (as the preview-sized frames on iOS).
    Image scene = pageScene(640, 480, large, 37);
    double normal = frameSharpness(frameOf(scene, 90, 0).frame, normalizedQuad(large, 640, 480));
    double big = frameSharpness(frameOf(enlarged(scene, 3), 90, 0).frame, normalizedQuad(large, 640, 480));
    std::printf("  info: 640 x 480 %.3f, 1920 x 1440 %.3f\n", normal, big);
    CHECK(std::abs(normal - big) < 0.15 * normal);
  });

  test("the sharpness figure does not change with the brightness or the contrast", [] {
    Quad page{{130, 70}, {500, 95}, {540, 420}, {100, 400}};
    Image image = pageScene(640, 480, page, 38);
    Image darker = makeImage(640, 480);
    for (int y = 0; y < 480; y++) {
      for (int x = 0; x < 640; x++) std::memset(pixel(darker, x, y), 20 + pixel(image, x, y)[0] / 2, 3);
    }
    Quad corners = normalizedQuad(page, 640, 480);
    double a = frameSharpness(frameOf(image, 0, 0).frame, corners);
    double b = frameSharpness(frameOf(darker, 0, 0).frame, corners);
    std::printf("  info: normal %.3f, half contrast %.3f\n", a, b);
    CHECK(std::abs(a - b) < 0.15 * a);
  });

  test("the sharpness figure is 0 for an area with no edges and reads no pixel out of the frame", [] {
    std::vector<uint8_t> flat(64 * 48, 128);
    GrayFrame frame{flat.data(), flat.size(), 64, 48, 64, 0};
    CHECK(frameSharpness(frame, Quad{{0, 0}, {1, 0}, {1, 1}, {0, 1}}) == 0);
    // An outline on the frame border, a last row that is shorter than the row stride, and a tiny frame.
    Image upright = pageScene(64, 48, Quad{{0, 0}, {64, 0}, {64, 48}, {0, 48}}, 39);
    for (int rotation : {0, 90, 180, 270}) {
      TestFrame t = frameOf(upright, rotation, 12);
      t.frame.byteCount = static_cast<size_t>(t.frame.rowStride) * (t.frame.height - 1) + t.frame.width;
      double s = frameSharpness(t.frame, Quad{{0, 0}, {1, 0}, {1, 1}, {0, 1}});
      CHECK(s >= 0 && std::isfinite(s));
    }
    uint8_t one = 200;
    CHECK(frameSharpness(GrayFrame{&one, 1, 1, 1, 1, 90}, Quad{{0, 0}, {1, 0}, {1, 1}, {0, 1}}) == 0);
  });

  test("the sharpness figure refuses a wrong frame and wrong corners", [] {
    std::vector<uint8_t> bytes(100 * 10, 128);
    GrayFrame good{bytes.data(), bytes.size(), 100, 10, 100, 0};
    Quad all{{0, 0}, {1, 0}, {1, 1}, {0, 1}};
    CHECK(errorOf([&] { frameSharpness(good, all); }).empty());
    GrayFrame noPixels = good;
    noPixels.pixels = nullptr;
    CHECK(errorOf([&] { frameSharpness(noPixels, all); }) == "The camera frame has no pixels.");
    GrayFrame short1 = good;
    short1.byteCount = 100 * 9 + 99;
    CHECK(errorOf([&] { frameSharpness(short1, all); }) ==
          "The camera frame 100 x 10 needs 1000 bytes with a row stride of 100. It has 999.");
    GrayFrame stride = good;
    stride.rowStride = 99;
    CHECK(errorOf([&] { frameSharpness(stride, all); }) ==
          "The row stride 99 of the camera frame is less than its width 100.");
    GrayFrame turned = good;
    turned.rotation = 45;
    CHECK(errorOf([&] { frameSharpness(turned, all); }) == "The rotation 45 is not valid. It must be 0, 90, 180 or 270.");
    for (double bad : {-0.1, 1.1, std::numeric_limits<double>::quiet_NaN()}) {
      Quad corners = all;
      corners.bottomRight.x = bad;
      CHECK(errorOf([&] { frameSharpness(good, corners); }).find("is not in the frame") != std::string::npos);
    }
  });

  test("the corners for the sharpness figure are clamped to the frame, and a corner that is not a number gives none",
       [] {
         // Apple Vision can give a corner a little out of the frame (the corners are not clamped).
         Quad out{{-0.003, 0.1}, {1.004, -0.002}, {0.9, 1.0001}, {0.1, 0.95}};
         std::optional<Quad> in = cornersInFrame(out);
         CHECK(in.has_value());
         if (in) {
           CHECK(near(in->topLeft, Point{0, 0.1}));
           CHECK(near(in->topRight, Point{1, 0}));
           CHECK(near(in->bottomRight, Point{0.9, 1}));
           CHECK(near(in->bottomLeft, Point{0.1, 0.95}));
         }
         // Corners in the frame do not change.
         Quad good{{0.2, 0.1}, {0.8, 0.12}, {0.82, 0.9}, {0.18, 0.88}};
         std::optional<Quad> same = cornersInFrame(good);
         CHECK(same.has_value() && near(same->topLeft, good.topLeft) && near(same->topRight, good.topRight) &&
               near(same->bottomRight, good.bottomRight) && near(same->bottomLeft, good.bottomLeft));
         // The clamped copy goes into frameSharpness with no error; the corners out of the frame do not.
         TestFrame t = frameOf(pageScene(640, 480, Quad{{60, 40}, {580, 40}, {580, 440}, {60, 440}}, 42), 90, 0);
         CHECK(errorOf([&] { frameSharpness(t.frame, out); }).find("is not in the frame") != std::string::npos);
         if (in) CHECK(errorOf([&] { frameSharpness(t.frame, *in); }).empty());
         // A coordinate that is not a finite number gives no corners: no outline and no figure.
         for (double bad : {std::numeric_limits<double>::quiet_NaN(), std::numeric_limits<double>::infinity(),
                            -std::numeric_limits<double>::infinity()}) {
           Quad q = good;
           q.bottomLeft.y = bad;
           CHECK(!cornersInFrame(q).has_value());
           q = good;
           q.topRight.x = bad;
           CHECK(!cornersInFrame(q).has_value());
         }
       });

  test("the sharpness figure takes a short time", [] {
    Quad page{{60, 40}, {580, 40}, {580, 440}, {60, 440}};
    Image scene = pageScene(640, 480, page, 40);
    Quad corners = normalizedQuad(page, 640, 480);
    TestFrame small = frameOf(scene, 90, 64);
    TestFrame big = frameOf(enlarged(scene, 3), 90, 64);
    auto start = std::chrono::steady_clock::now();
    for (int i = 0; i < 100; i++) frameSharpness(small.frame, corners);
    std::printf("  info: 100 sharpness figures on 640 x 480 pixels: %lld ms\n", msSince(start));
    start = std::chrono::steady_clock::now();
    for (int i = 0; i < 100; i++) frameSharpness(big.frame, corners);
    std::printf("  info: 100 sharpness figures on 1920 x 1440 pixels: %lld ms\n", msSince(start));
  });

  std::printf(failures == 0 ? "All checks pass.\n" : "%d checks fail.\n", failures);
  return failures;
}
