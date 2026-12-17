#include "codec.hpp"

#include <algorithm>
#include <atomic>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <random>
#include <sstream>
#include <stdexcept>

#include "exif.hpp"

namespace {

// Keep the alignment of malloc for the data after the header.
struct alignas(std::max_align_t) DecoderBlock {
  size_t bytes;
};

struct DecodeBudget {
  static thread_local DecodeBudget* current;
  DecodeBudget* previous = current;
  size_t limit;
  size_t live = 0;
  uint64_t refused = 0;

  explicit DecodeBudget(size_t bytes) : limit(std::min<size_t>(bytes, pipeline::kDecodeMemoryLimit)) {
    current = this;
  }
  ~DecodeBudget() { current = previous; }
};

thread_local DecodeBudget* DecodeBudget::current = nullptr;

static void* resizeDecoderBlock(void* data, size_t size) {
  DecodeBudget* budget = DecodeBudget::current;
  if (size > SIZE_MAX - sizeof(DecoderBlock)) {
    if (budget) budget->refused = size;
    return nullptr;
  }
  size_t bytes = size + sizeof(DecoderBlock);
  // If realloc moves the data, both blocks can be live until the copy is complete.
  if (budget && bytes > budget->limit - budget->live) {
    budget->refused = static_cast<uint64_t>(budget->live) + bytes;
    return nullptr;
  }
  auto* old = data ? static_cast<DecoderBlock*>(data) - 1 : nullptr;
  size_t oldBytes = old ? old->bytes : 0;
  auto* block = static_cast<DecoderBlock*>(std::realloc(old, bytes));
  if (!block) return nullptr;
  block->bytes = bytes;
  if (budget) budget->live = budget->live - oldBytes + bytes;
  return block + 1;
}

// The image can outlive the decode or move to a different thread. Do not use a budget here.
static void freeDecoderPixels(void* data) noexcept {
  std::free(static_cast<DecoderBlock*>(data) - 1);
}

static void freeDecoderBlock(void* data) {
  if (!data) return;
  if (auto* budget = DecodeBudget::current) {
    budget->live -= (static_cast<DecoderBlock*>(data) - 1)->bytes;
  }
  freeDecoderPixels(data);
}

}  // namespace

// stb_image 2.34 and stb_image_write 1.19, public domain or MIT (refer to vendor/stb/LICENSE),
// from https://github.com/nothings/stb at commit 6b5799b. Source only, so that F-Droid can build it.
#define STB_IMAGE_IMPLEMENTATION
#define STB_IMAGE_WRITE_IMPLEMENTATION
#define STBI_MALLOC(size) resizeDecoderBlock(nullptr, size)
#define STBI_REALLOC(data, size) resizeDecoderBlock(data, size)
#define STBI_FREE(data) freeDecoderBlock(data)
// Only the JPEG and PNG decoders: less code that reads untrusted files.
#define STBI_ONLY_JPEG
#define STBI_ONLY_PNG
#if defined(__aarch64__)
#define STBI_NEON  // stb_image uses NEON only on request. The SSE2 path is automatic on x86.
#endif
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wmissing-field-initializers"
#pragma GCC diagnostic ignored "-Wsign-compare"
#include "../vendor/stb/stb_image.h"
#include "../vendor/stb/stb_image_write.h"
#pragma GCC diagnostic pop

namespace pipeline {

using File = std::unique_ptr<std::FILE, int (*)(std::FILE*)>;

static bool isJpeg(std::FILE* file) {
  unsigned char start[3] = {};
  bool jpeg = std::fread(start, 1, 3, file) == 3 && start[0] == 0xff && start[1] == 0xd8 && start[2] == 0xff;
  std::fseek(file, 0, SEEK_SET);
  return jpeg;
}

// Puts RGBA pixels on white and packs them as RGB, in the same buffer. Each RGB write is at or
// before the RGBA pixel that it comes from, thus no write changes a pixel that is not read yet.
static void onWhite(uint8_t* pixels, size_t count) {
  for (size_t i = 0; i < count; i++) {
    const uint8_t* in = pixels + i * 4;
    int alpha = in[3];
    for (int c = 0; c < 3; c++) {
      pixels[i * 3 + c] = static_cast<uint8_t>((in[c] * alpha + 255 * (255 - alpha) + 127) / 255);
    }
  }
}

// The frame header (SOF0, SOF1 or SOF2) of a JPEG file.
struct JpegFrame {
  bool progressive = false;
  int components = 0;
  int h[4] = {};  // The horizontal sampling factor of each component, 1 to 4.
  int v[4] = {};  // The vertical sampling factor of each component, 1 to 4.
  int width = 0, height = 0, precision = 0;
};

// Reads the markers of a JPEG file from its start to the first frame header. Gives false when the
// markers are damaged, or when the frame is not one that stb_image decodes. Moves the file to its
// start.
static bool readJpegFrame(std::FILE* file, JpegFrame& frame) {
  bool found = false;
  // After the start-of-image marker. isJpeg checked it.
  bool ok = std::fseek(file, 2, SEEK_SET) == 0;
  while (ok) {
    if (std::fgetc(file) != 0xff) break;
    int marker;
    do marker = std::fgetc(file);
    while (marker == 0xff);  // Fill bytes.
    if (marker == EOF || marker == 0xd9 || marker == 0xda) break;
    if ((marker >= 0xd0 && marker <= 0xd7) || marker == 0x01) continue;  // Markers without a length.
    int high = std::fgetc(file);
    int low = std::fgetc(file);
    if (high == EOF || low == EOF) break;
    int length = (high << 8 | low) - 2;
    if (marker == 0xc0 || marker == 0xc1 || marker == 0xc2) {
      // Precision (1 byte), height and width (2 bytes each), component count, then 3 bytes for each
      // component: the ID, the sampling factors (4 bits each) and the table.
      uint8_t data[6 + 3 * 4];
      if (length < 6 || std::fread(data, 1, 6, file) != 6) break;
      int count = data[5];
      if (count < 1 || count > 4 || length < 6 + 3 * count) break;
      if (std::fread(data + 6, 1, static_cast<size_t>(3 * count), file) != static_cast<size_t>(3 * count)) break;
      frame.precision = data[0];
      frame.height = data[1] << 8 | data[2];
      frame.width = data[3] << 8 | data[4];
      frame.progressive = marker == 0xc2;
      frame.components = count;
      found = true;
      for (int i = 0; i < count; i++) {
        frame.h[i] = data[6 + 3 * i + 1] >> 4;
        frame.v[i] = data[6 + 3 * i + 1] & 15;
        found = found && frame.h[i] >= 1 && frame.h[i] <= 4 && frame.v[i] >= 1 && frame.v[i] <= 4;
      }
      break;
    }
    // Another start of frame: stb_image does not decode it.
    if (marker >= 0xc0 && marker <= 0xcf && marker != 0xc4 && marker != 0xc8 && marker != 0xcc) break;
    ok = length >= 0 && std::fseek(file, length, SEEK_CUR) == 0;
  }
  std::fseek(file, 0, SEEK_SET);
  return found;
}

JpegHeader readJpegHeader(std::FILE* file) {
  JpegFrame frame;
  if (!isJpeg(file) || !readJpegFrame(file, frame) || frame.precision != 8 ||
      frame.width == 0 || frame.height == 0) {
    throw std::runtime_error("Cannot read the JPEG frame.");
  }
  return {frame.width, frame.height, frame.components};
}

// The number of output channels: grey with alpha (2) and RGB with alpha (4) decode as RGBA, to put
// the pixels on white. All other files decode as RGB.
static int outputChannels(int fileChannels) { return fileChannels == 2 || fileChannels == 4 ? 4 : 3; }

// The decoder state, the JPEG line buffers (4 rows of 65535 pixels or less) and other small buffers.
static constexpr int64_t kDecoderStateBytes = 1'000'000;

// The peak memory in bytes that stb_image 2.34 uses to decode the file, from its header. The terms
// come from the allocations in stb_image.h. W and H are the width and the height. A probe with a
// counting allocator found the estimate to be equal to or more than the peak for JPEG files (baseline
// and progressive, 4:2:0, 4:2:2, 4:4:4 and grey) and PNG files (8-bit and 16-bit, RGB, RGBA, grey,
// palette, interlaced).
//
// JPEG (stbi__process_frame_header, then load_jpeg_image): each component has a plane with 1 byte
// for each sample, padded to whole MCUs. A progressive file also keeps 2 bytes of coefficients for
// each sample until the end. The output (3 bytes for each pixel) is allocated before the planes are
// freed.
//   mcuX, mcuY = W / (8 * hmax), H / (8 * vmax), rounded up
//   planes     = sum for each component of (mcuX * h * 8) * (mcuY * v * 8)
//   bytes      = planes * (progressive ? 3 : 1) + W * H * 3 + state
// When the frame header does not read here, the estimate is for the worst frame that stb_image
// decodes: progressive, with 4 components and no subsampling.
//
// PNG (stbi__parse_png_file, then stbi__create_png_image and the conversions): c is the channel
// count that stb_image gives (after the palette and tRNS), b is 2 for a 16-bit file, else 1, F is
// the file size, and `out` is the number of output channels (3 or 4). The terms are upper limits: a
// palette file and a file with tRNS have fewer channels in the zlib data.
//   raw        = H * (W * c * b + 1)     (the zlib output with a filter byte for each row: the size
//                                         that stb_image allocates first)
//   zlib       = raw, or 2 * raw for an interlaced file (its passes have more filter bytes than
//                                         `raw`, thus the buffer grows to 2 times once)
//   image      = W * H * c * b
//   collect    = 3 * F + 4096            (the IDAT buffer grows to 2 times its data or less, and the
//                                         old buffer stays until the copy is done)
//   inflate    = 2 * F + 4096 + zlib, + raw for an interlaced file (the old buffer during the growth)
//   filter     = zlib + image + 2 * W * c * b (the filter buffer), + image / 2 for an interlaced
//                                         file (the largest pass)
//   convert    = W * H * b * (c + out)   (only when c is not `out`)
//   to 8 bits  = W * H * out * 3         (only for a 16-bit file)
//   bytes      = the largest of collect, inflate, filter, convert and to 8 bits, + state
// A zlib stream that gives more data than `zlib` makes the buffer grow more. A valid file does not.
//
// After the decode, loadPhoto keeps the decoded pixels and a working copy of 48 MB or less. For a
// file in the limit, that is less than kDecodeMemoryLimit.
static int64_t estimateDecodeBytes(std::FILE* file, const stbi_info_res& info) {
  int64_t w = info.x, h = info.y;
  if (info.type == STBI_type_jpeg) {
    JpegFrame frame;
    if (!readJpegFrame(file, frame)) {
      frame = JpegFrame{true, 4, {1, 1, 1, 1}, {1, 1, 1, 1}};
    }
    int hMax = *std::max_element(frame.h, frame.h + frame.components);
    int vMax = *std::max_element(frame.v, frame.v + frame.components);
    int64_t mcuX = (w + 8 * hMax - 1) / (8 * hMax);
    int64_t mcuY = (h + 8 * vMax - 1) / (8 * vMax);
    int64_t planes = 0;
    for (int i = 0; i < frame.components; i++) planes += (mcuX * frame.h[i] * 8) * (mcuY * frame.v[i] * 8);
    return planes * (frame.progressive ? 3 : 1) + w * h * 3 + kDecoderStateBytes;
  }
  // PNG: the file size, and the interlace method in the header (byte 28). An unknown method counts
  // as interlaced.
  std::fseek(file, 0, SEEK_END);
  int64_t fileSize = std::ftell(file);
  std::fseek(file, 0, SEEK_SET);
  if (fileSize < 0) fileSize = kDecodeMemoryLimit;  // Refuse a file whose size is not known.
  uint8_t header[29];
  bool interlaced = std::fread(header, 1, sizeof(header), file) != sizeof(header) || header[28] != 0;
  std::fseek(file, 0, SEEK_SET);

  int64_t c = info.comp, b = info.is_16_bit ? 2 : 1, out = outputChannels(info.comp);
  int64_t raw = h * (w * c * b + 1);
  int64_t zlib = interlaced ? 2 * raw : raw;
  int64_t image = w * h * c * b;
  int64_t collect = 3 * fileSize + 4096;
  int64_t inflate = 2 * fileSize + 4096 + zlib + (interlaced ? raw : 0);
  int64_t filter = zlib + image + 2 * w * c * b + (interlaced ? image / 2 : 0);
  int64_t convert = c != out ? w * h * b * (c + out) : 0;
  int64_t to8Bits = b == 2 ? w * h * out * 3 : 0;
  return std::max({collect, inflate, filter, convert, to8Bits}) + kDecoderStateBytes;
}

// Reads the header of the file to `info`, checks the size, and gives decodeMemoryBytes. Throws as
// decodeMemoryBytes does. The file is at its start after this call.
static int64_t readHeader(std::FILE* file, const std::string& path, stbi_info_res& info) {
  info = stbi_info2_from_file(file);
  // A file whose header does not read is not decoded, so that no decode occurs without the checks.
  if (info.type == STBI_type_unsupported) {
    throw std::runtime_error("Cannot decode the file " + path + ": " + stbi_failure_reason() + ".");
  }
  checkImageSize(info.x, info.y);
  return estimateDecodeBytes(file, info);
}

int64_t decodeMemoryBytes(const std::string& path) {
  File file(std::fopen(path.c_str(), "rb"), &std::fclose);
  if (file == nullptr) throw std::runtime_error("Cannot open the file " + path + ".");
  stbi_info_res info;
  return readHeader(file.get(), path, info);
}

[[noreturn]] static void refuseDecode(uint64_t bytes, size_t limit) {
  std::ostringstream message;
  message << "The photo is too large to open. The decode needs approximately " << bytes / 1'000'000
          << " MB of memory. The maximum is " << limit / 1'000'000 << " MB.";
  throw std::invalid_argument(message.str());
}

// Reads the orientation and the header of the open file to `info`, and does all checks that occur
// before a decode. Gives the orientation. The file is at its start after this call.
static int checkHeader(std::FILE* file, const std::string& path, stbi_info_res& info) {
  int orientation = 1;
  if (isJpeg(file)) {
    orientation = readJpegOrientation(file);
    std::fseek(file, 0, SEEK_SET);
  }
  int64_t bytes = readHeader(file, path, info);
  if (bytes > kDecodeMemoryLimit) refuseDecode(bytes, kDecodeMemoryLimit);
  return orientation;
}

ImageHeader readImageHeader(const std::string& path) {
  File file(std::fopen(path.c_str(), "rb"), &std::fclose);
  if (file == nullptr) throw std::runtime_error("Cannot open the file " + path + ".");
  stbi_info_res info;
  int orientation = checkHeader(file.get(), path, info);
  return {info.x, info.y, orientation};
}

Decoded decodeImage(const std::string& path, size_t allocationLimit) {
  File file(std::fopen(path.c_str(), "rb"), &std::fclose);
  if (file == nullptr) throw std::runtime_error("Cannot open the file " + path + ".");
  Decoded decoded;
  Image& image = decoded.image;
  // Check the header first, so that the decoder does not allocate memory for an image that is too
  // large.
  stbi_info_res info;
  decoded.orientation = checkHeader(file.get(), path, info);
  // A 16-bit PNG decodes to 8 bits.
  int channels = outputChannels(info.comp);
  bool hasAlpha = channels == 4;
  int fileChannels = 0;
  {
    DecodeBudget budget(allocationLimit);
    auto* pixels = stbi_load_from_file(file.get(), &image.width, &image.height, &fileChannels, channels);
    image.pixels = {pixels, &freeDecoderPixels};
    if (budget.refused) refuseDecode(budget.refused, budget.limit);
  }
  if (!image.pixels) {
    throw std::runtime_error("Cannot decode the file " + path + ": " + stbi_failure_reason() + ".");
  }
  if (hasAlpha) onWhite(image.pixels.get(), static_cast<size_t>(image.width) * image.height);
  return decoded;
}

static void appendTo(void* context, void* data, int size) {
  static_cast<std::string*>(context)->append(static_cast<const char*>(data), static_cast<size_t>(size));
}

static void checkEdges(const Image& image, const char* format) {
  // stb_image_write writes only the low 16 bits of each edge and reports success.
  if (image.width > kMaxJpegEdge || image.height > kMaxJpegEdge) {
    std::ostringstream message;
    message << "The image size " << image.width << " x " << image.height
            << " is too large for a " << format << " file. The maximum is " << kMaxJpegEdge
            << " pixels for each edge.";
    throw std::invalid_argument(message.str());
  }
}

std::string encodeJpeg(const Image& image, int quality) {
  checkEdges(image, "JPEG");
  // stb_image_write writes the JFIF segment (APP0), the tables and the image data, and no other
  // segment. The host tests check that an output has no APP1 segment and no comment.
  std::string data;
  data.reserve(static_cast<size_t>(image.width) * image.height / 4);
  if (stbi_write_jpg_to_func(appendTo, &data, image.width, image.height, 3, image.pixels.get(), quality) == 0) {
    throw std::runtime_error("Cannot encode the image.");
  }
  return data;
}

uint64_t writeStreamAtomic(const std::string& path, const std::function<void(std::FILE*)>& write) {
  // Random bits make the temporary name different for each process, and a number makes it
  // different for each write in this process. The output name is not in the temporary name, so
  // that the temporary name stays short.
  static const std::string processBits = [] {
    std::random_device random;
    char bits[17];
    std::snprintf(bits, sizeof(bits), "%08x%08x", static_cast<unsigned>(random()), static_cast<unsigned>(random()));
    return std::string(bits);
  }();
  static std::atomic<unsigned long long> counter{0};
  size_t slash = path.find_last_of('/');
  std::string folder = slash == std::string::npos ? "" : path.substr(0, slash + 1);
  std::string temporary = folder + "." + processBits + "-" + std::to_string(counter++) + ".tmp";
  File file(std::fopen(temporary.c_str(), "wb"), &std::fclose);
  if (!file) throw std::runtime_error("Cannot write the file " + path + ".");
  try {
    write(file.get());
    long bytes = std::ftell(file.get());
    bool ok = bytes >= 0 && !std::ferror(file.get());
    // The last buffer can fail at close.
    if (std::fclose(file.release()) != 0 || !ok || std::rename(temporary.c_str(), path.c_str()) != 0) {
      throw std::runtime_error("Cannot write the file " + path + ".");
    }
    return static_cast<uint64_t>(bytes);
  } catch (...) {
    file.reset();
    std::remove(temporary.c_str());
    throw;
  }
}

void writeFileAtomic(const std::string& path, const std::string& data) {
  writeStreamAtomic(path, [&](std::FILE* file) {
    if (std::fwrite(data.data(), 1, data.size(), file) != data.size()) {
      throw std::runtime_error("Cannot write the file " + path + ".");
    }
  });
}

uint64_t encodePng(const Image& image, const std::string& path) {
  checkEdges(image, "PNG");
  return writeStreamAtomic(path, [&](std::FILE* file) {
    // Write the buffer from stb directly. Do not make a second copy of the PNG.
    auto save = [](void* out, void* data, int size) {
      std::fwrite(data, 1, static_cast<size_t>(size), static_cast<std::FILE*>(out));
    };
    if (!stbi_write_png_to_func(save, file, image.width, image.height, 3, image.pixels.get(), 0)) {
      throw std::runtime_error("Cannot encode the image.");
    }
  });
}

void encodeJpeg(const Image& image, const std::string& path, int quality) {
  writeFileAtomic(path, encodeJpeg(image, quality));
}

}  // namespace pipeline
