#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace pipeline {

struct PdfPage {
  std::string jpegPath;
  double widthPt, heightPt;
};

// Use only page files with no metadata. The PDF keeps each JPEG byte.
// Return the size of the PDF in bytes.
uint64_t writePdf(const std::vector<PdfPage>& pages, const std::string& title, const std::string& outputPath);

}  // namespace pipeline
