// Host tests for the shared C++ core. No test framework: each failed check prints a line, and the
// exit code is the number of failed checks. `bun run test:native` builds and runs this file.

#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <functional>
#include <stdexcept>
#include <string>

#include "core/codec.hpp"
#include "core/enhance.hpp"
#include "core/perspective.hpp"
#include "core/test-photo.hpp"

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

int main() {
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

    std::string error = errorOf([] { decodeJpeg("build/large-header.jpg"); });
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

  test("decode after encode gives the same size", [] {
    Image image = makeImage(320, 200);
    for (int y = 0; y < 200; y++) fill(image, 0, y, 320, y + 1, static_cast<uint8_t>(y), 128, 200);

    encodeJpeg(image, "build/codec-test.jpg", 90);
    Image decoded = decodeJpeg("build/codec-test.jpg");

    CHECK(decoded.width == 320);
    CHECK(decoded.height == 200);
    CHECK(std::abs(pixel(decoded, 160, 100)[0] - 100) < 8);
    std::remove("build/codec-test.jpg");
  });

  test("a missing file and a file that is not a JPEG give clear errors", [] {
    CHECK(errorOf([] { decodeJpeg("build/missing.jpg"); }) == "Cannot open the file build/missing.jpg.");

    std::FILE* file = std::fopen("build/not-a-jpeg.jpg", "wb");
    std::fputs("not a JPEG", file);
    std::fclose(file);
    std::string error = errorOf([] { decodeJpeg("build/not-a-jpeg.jpg"); });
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

  std::printf(failures == 0 ? "All checks pass.\n" : "%d checks fail.\n", failures);
  return failures;
}
