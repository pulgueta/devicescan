#include "exif.hpp"

#include <cstring>
#include <stdexcept>
#include <vector>

namespace pipeline {

static constexpr uint16_t kOrientationTag = 0x0112;
static constexpr uint16_t kShortType = 3;

int exifOrientation(const uint8_t* data, size_t size) {
  // "Exif", two zero bytes, then a TIFF header: byte order, the number 42, the offset of IFD0.
  static constexpr size_t kPrefix = 6;
  if (size < kPrefix + 8 || std::memcmp(data, "Exif\0\0", kPrefix) != 0) return 0;
  const uint8_t* tiff = data + kPrefix;
  size_t length = size - kPrefix;

  bool littleEndian;
  if (tiff[0] == 'I' && tiff[1] == 'I') littleEndian = true;
  else if (tiff[0] == 'M' && tiff[1] == 'M') littleEndian = false;
  else return 0;
  // The callers check that `at` + 2 (or + 4) is in the data.
  auto u16 = [&](size_t at) {
    return static_cast<uint16_t>(littleEndian ? tiff[at] | tiff[at + 1] << 8 : tiff[at] << 8 | tiff[at + 1]);
  };
  auto u32 = [&](size_t at) {
    return littleEndian ? static_cast<uint32_t>(u16(at)) | static_cast<uint32_t>(u16(at + 2)) << 16
                        : static_cast<uint32_t>(u16(at)) << 16 | static_cast<uint32_t>(u16(at + 2));
  };
  if (u16(2) != 42) return 0;

  // `length` is less than 2^16 (one segment), thus these sums do not wrap.
  uint32_t ifd = u32(4);
  if (ifd > length || length - ifd < 2) return 0;
  // An IFD with more entries than the segment has room for is damaged.
  size_t entries = u16(ifd);
  if ((length - ifd - 2) / 12 < entries) return 0;
  for (size_t i = 0; i < entries; i++) {
    size_t entry = ifd + 2 + i * 12;
    if (u16(entry) != kOrientationTag) continue;
    // One SHORT value, in the first 2 bytes of the value field.
    if (u16(entry + 2) != kShortType || u32(entry + 4) != 1) return 0;
    int value = u16(entry + 8);
    return value >= 1 && value <= 8 ? value : 0;
  }
  return 0;
}

int readJpegOrientation(std::FILE* file) {
  if (std::fseek(file, 0, SEEK_SET) != 0) return 1;
  if (std::fgetc(file) != 0xff || std::fgetc(file) != 0xd8) return 1;
  std::vector<uint8_t> data;
  while (true) {
    int c = std::fgetc(file);
    if (c != 0xff) return 1;
    int marker;
    do marker = std::fgetc(file);
    while (marker == 0xff);  // Fill bytes.
    if (marker == EOF) return 1;
    // Start of the image data, end of the image, or a start of frame: no EXIF segment follows.
    if (marker == 0xda || marker == 0xd9 || (marker >= 0xc0 && marker <= 0xcf && marker != 0xc4 && marker != 0xc8 &&
                                             marker != 0xcc)) {
      return 1;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker == 0x01) continue;  // Markers without a length.
    int high = std::fgetc(file);
    int low = std::fgetc(file);
    if (high == EOF || low == EOF) return 1;
    int length = (high << 8 | low) - 2;
    if (length < 0) return 1;
    if (marker != 0xe1) {
      if (std::fseek(file, length, SEEK_CUR) != 0) return 1;
      continue;
    }
    data.resize(static_cast<size_t>(length));
    if (std::fread(data.data(), 1, data.size(), file) != data.size()) return 1;
    // An APP1 segment can also be XMP. Then look at the next segment.
    int orientation = exifOrientation(data.data(), data.size());
    if (orientation != 0) return orientation;
  }
}

std::string exifSegment(int orientation) {
  if (orientation < 1 || orientation > 8) {
    throw std::invalid_argument("The orientation " + std::to_string(orientation) + " is not valid. It must be 1 to 8.");
  }
  // TIFF header (big-endian, IFD0 at offset 8), one entry, no next IFD.
  const uint8_t tiff[] = {'M', 'M', 0, 42, 0, 0, 0, 8,                                      // Header.
                          0, 1,                                                             // 1 entry.
                          0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, static_cast<uint8_t>(orientation), 0, 0,  // Orientation.
                          0, 0, 0, 0};                                                      // No next IFD.
  std::string data = std::string("Exif\0\0", 6) + std::string(reinterpret_cast<const char*>(tiff), sizeof(tiff));
  size_t length = data.size() + 2;
  return std::string{'\xff', '\xe1', static_cast<char>(length >> 8), static_cast<char>(length & 0xff)} + data;
}

}  // namespace pipeline
