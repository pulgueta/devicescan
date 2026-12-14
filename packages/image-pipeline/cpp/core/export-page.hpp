#pragma once

#include <cstdint>
#include <string>

namespace pipeline {

struct ExportPageRun {
  int width, height;
  uint64_t bytes;
};

// Use the saved page, not the original photo. Never enlarge the page.
// The format is "jpeg" or "png". Only JPEG uses the quality (1 to 100).
ExportPageRun exportPage(const std::string& inputPath, const std::string& outputPath,
                         double maxWidth, double maxHeight, const std::string& format, double quality);

}  // namespace pipeline
