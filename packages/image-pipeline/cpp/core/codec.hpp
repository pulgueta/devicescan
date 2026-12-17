#pragma once

#include <cstdint>
#include <cstdio>
#include <functional>
#include <string>

#include "image.hpp"

namespace pipeline {

// The pixels of an image file as the file stores them, and the EXIF orientation that turns them
// upright (1 to 8; 1 is upright). Refer to applyOrientation in orientation.hpp.
struct Decoded {
  Image image;
  int orientation = 1;
};

// The largest memory that the decoder can use for one file, in bytes. A phone stops an app that
// uses too much memory, and then JavaScript gets no error. Thus a file that needs more is refused
// with an error.
constexpr int64_t kDecodeMemoryLimit = 400'000'000;

// Calculates from the file header the peak memory in bytes that decodeImage needs for the file:
// the buffers of the decoder and the decoded pixels. The formula is in codec.cpp.
// Throws std::runtime_error when the file does not open or its header is not a valid JPEG or PNG
// header, and std::invalid_argument when checkImageSize refuses the size in the header.
int64_t decodeMemoryBytes(const std::string& path);

// Decodes a JPEG or PNG file to 8-bit RGB. A 16-bit PNG becomes 8-bit, and a PNG with transparency
// is put on white. The orientation comes from the EXIF segment of a JPEG file. A damaged or absent
// EXIF segment, and a PNG file, give orientation 1.
// Throws std::runtime_error when the file does not open or is not a valid JPEG or PNG file (also
// when its header does not read), and std::invalid_argument when checkImageSize refuses the size in
// the file header or when decodeMemoryBytes is more than kDecodeMemoryLimit. These checks occur
// before the decoder allocates memory for the pixels.
// A smaller allocation limit does not change the header checks. If the live decoder buffers
// need more than this limit, decodeImage throws std::invalid_argument.
Decoded decodeImage(const std::string& path, size_t allocationLimit = kDecodeMemoryLimit);

// The size of an image file as the file stores it, and its EXIF orientation (as in Decoded).
struct ImageHeader {
  int width = 0;
  int height = 0;
  int orientation = 1;
};

// Reads only the header of a JPEG or PNG file, and the EXIF segment of a JPEG file. Does the checks
// of decodeImage before a decode: the type, checkImageSize and kDecodeMemoryLimit. Thus a file that
// this function accepts passes these checks in decodeImage too. Throws as decodeImage does for these
// checks.
ImageHeader readImageHeader(const std::string& path);

struct JpegHeader {
  int width, height, components;
};

// Read the frame without a decode. Move the file back to its start.
JpegHeader readJpegHeader(std::FILE* file);

// The JPEG frame header has 16 bits for each edge.
constexpr int kMaxJpegEdge = 65535;

// Encodes the image as JPEG data. The data has no metadata: no EXIF and no XMP segment (APP1), and
// no comment. Thus no location, time or device data of a source photo goes into an output file.
// Throws std::invalid_argument when the width or the height is more than kMaxJpegEdge.
std::string encodeJpeg(const Image& image, int quality);

// Writes the data to a temporary file in the folder of `path`, then renames it to `path`. After a
// failure, the temporary file is removed.
// What this gives: when the app or the write stops (a crash, a full disk), `path` has its earlier
// contents or the full new data, never a part of the data. A temporary file
// `.<16 random hexadecimal characters>-<number>.tmp` can stay in the folder after a crash. The
// random part is new for each process, thus two processes never write the same temporary file.
// The temporary name does not include the output name, thus each output name that a direct write
// accepts also works. The temporary path has 42 characters or less after the folder.
// What this does not give: there is no fsync, thus after a power loss the system can lose the data
// or the rename. Callers write to a temporary folder that the app empties at each start.
// Throws std::runtime_error when the file cannot be written.
void writeFileAtomic(const std::string& path, const std::string& data);

// The same atomic write for a stream. The callback must not close the file.
// Return the number of bytes after the rename.
uint64_t writeStreamAtomic(const std::string& path, const std::function<void(std::FILE*)>& write);

// Write RGB pixels with no metadata. Use the same edge limit as for JPEG.
uint64_t encodePng(const Image& image, const std::string& path);

// encodeJpeg, then writeFileAtomic.
void encodeJpeg(const Image& image, const std::string& path, int quality);

}  // namespace pipeline
