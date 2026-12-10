#pragma once

#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>

// Reads and writes the EXIF orientation tag. The data comes from files that the app does not
// control, thus each read checks the bounds of the data first.
namespace pipeline {

// Gives the orientation (1 to 8) from the data of an APP1 segment (the bytes after the length
// field). Gives 0 when the segment is not an EXIF segment, has no orientation tag, or is damaged.
// Both byte orders ("II" and "MM") are supported.
int exifOrientation(const uint8_t* data, size_t size);

// Reads the markers of a JPEG file from its start, up to the start of the image data, and gives the
// orientation of the first APP1 segment that has a valid orientation (exifOrientation is 1 to 8).
// An APP1 segment without a valid orientation (XMP, or a damaged EXIF segment) does not stop the
// search. Gives 1 when no APP1 segment has a valid orientation, or when the markers are damaged.
// Reads only the file, never past its end.
int readJpegOrientation(std::FILE* file);

// An APP1 segment (marker, length and data) with an EXIF orientation tag, in big-endian ("MM")
// order. The test photo uses it. Throws std::invalid_argument when the orientation is not 1 to 8.
std::string exifSegment(int orientation);

}  // namespace pipeline
