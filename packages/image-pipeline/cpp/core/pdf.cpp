#include "pdf.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <iomanip>
#include <locale>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <string_view>

#include "codec.hpp"

namespace pipeline {
namespace {

// Refuse invalid UTF-8. Put each UTF-16 code unit in the PDF with the high byte first.
std::string titleHex(const std::string& title) {
  std::string hex = "FEFF";
  auto unit = [&](uint32_t value) {
    for (int shift = 12; shift >= 0; shift -= 4) hex += "0123456789ABCDEF"[(value >> shift) & 15];
  };
  const char* error = "The title is not valid UTF-8.";
  for (size_t i = 0; i < title.size();) {
    uint8_t first = title[i++];
    if (first < 0x80) {
      unit(first);
      continue;
    }
    if (first < 0xc2 || first > 0xf4) throw std::invalid_argument(error);
    int extra = first < 0xe0 ? 1 : first < 0xf0 ? 2 : 3;
    uint32_t value = first & (0x3f >> extra);
    for (int n = 0; n < extra; n++) {
      if (i == title.size()) throw std::invalid_argument(error);
      uint8_t next = title[i++];
      if ((next & 0xc0) != 0x80) throw std::invalid_argument(error);
      value = (value << 6) | (next & 0x3f);
    }
    if ((extra == 2 && value < 0x800) || (extra == 3 && value < 0x10000) ||
        (value >= 0xd800 && value <= 0xdfff) || value > 0x10ffff) {
      throw std::invalid_argument(error);
    }
    if (value < 0x10000) {
      unit(value);
    } else {
      value -= 0x10000;
      unit(0xd800 + (value >> 10));
      unit(0xdc00 + (value & 0x3ff));
    }
  }
  return hex;
}

// PDF numbers use a point and no exponent, in all languages.
std::string points(double value) {
  if (value == 0) return "0";
  std::ostringstream text;
  text.imbue(std::locale::classic());
  int precision = 6;
  if (value < 1) precision += static_cast<int>(-std::floor(std::log10(value)));
  text << std::fixed << std::setprecision(precision) << value;
  std::string number = text.str();
  number.erase(number.find_last_not_of('0') + 1);
  if (number.back() == '.') number.pop_back();
  return number;
}

std::string placement(const PdfPage& page, JpegHeader image) {
  double scale = std::min(page.widthPt / image.width, page.heightPt / image.height);
  double width = std::min(page.widthPt, scale * image.width);
  double height = std::min(page.heightPt, scale * image.height);
  double x = (page.widthPt - width) / 2;
  double y = (page.heightPt - height) / 2;
  // Paint the page white first: without a fill, the margins are transparent in viewers that do
  // not draw white paper, for example on a dark background.
  return "1 g\n0 0 " + points(page.widthPt) + " " + points(page.heightPt) + " re\nf\nq\n" + points(width) + " 0 0 " + points(height) + " " + points(x) + " " + points(y) +
         " cm\n/Im Do\nQ\n";
}

class PdfWriter {
 public:
  explicit PdfWriter(std::FILE* file) : file(file) {}

  void write(const std::vector<PdfPage>& pages, const std::string& title) {
    put("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
    object("<< /Type /Catalog /Pages 2 0 R >>");
    // Objects 1 to 3 are the catalog, the page tree and the title.
    // Each page has three more objects: the page, its image and its drawing commands.
    beginObject();
    put("<< /Type /Pages /Count " + std::to_string(pages.size()) + " /Kids [");
    for (size_t i = 0; i < pages.size(); i++) put(std::to_string(4 + 3 * i) + " 0 R ");
    put("] >>\nendobj\n");
    object("<< /Title <" + titleHex(title) + "> >>");
    for (const auto& page : pages) writePage(page);
    finish();
  }

 private:
  std::FILE* file;
  std::vector<long> offsets;

  void put(std::string_view data) {
    if (std::fwrite(data.data(), 1, data.size(), file) != data.size()) {
      throw std::runtime_error("Cannot write the PDF file.");
    }
  }

  long position() const {
    long offset = std::ftell(file);
    if (offset < 0 || offset > 9'999'999'999LL) {
      throw std::runtime_error("Cannot write the PDF offset in 10 digits.");
    }
    return offset;
  }

  void beginObject() {
    offsets.push_back(position());
    put(std::to_string(offsets.size()) + " 0 obj\n");
  }

  void object(const std::string& data) {
    beginObject();
    put(data);
    put("\nendobj\n");
  }

  void writePage(const PdfPage& page) {
    if (!std::isfinite(page.widthPt) || !std::isfinite(page.heightPt) ||
        page.widthPt <= 0 || page.heightPt <= 0) {
      throw std::invalid_argument("Each PDF page size must be positive and finite.");
    }
    std::unique_ptr<std::FILE, int (*)(std::FILE*)> jpeg(std::fopen(page.jpegPath.c_str(), "rb"), &std::fclose);
    if (!jpeg) throw std::runtime_error("Cannot open the file " + page.jpegPath + ".");
    JpegHeader image = readJpegHeader(jpeg.get());
    if (image.components != 1 && image.components != 3) {
      throw std::invalid_argument("A PDF page needs a grey or RGB JPEG file.");
    }
    if (std::fseek(jpeg.get(), 0, SEEK_END) != 0) throw std::runtime_error("Cannot find the JPEG size.");
    long length = std::ftell(jpeg.get());
    if (length <= 0 || std::fseek(jpeg.get(), 0, SEEK_SET) != 0) {
      throw std::runtime_error("Cannot read the JPEG file.");
    }

    size_t imageId = offsets.size() + 2;
    object("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + points(page.widthPt) + " " + points(page.heightPt) +
           "] /Resources << /XObject << /Im " + std::to_string(imageId) + " 0 R >> >> /Contents " +
           std::to_string(imageId + 1) + " 0 R >>");
    beginObject();
    put("<< /Type /XObject /Subtype /Image /Width " + std::to_string(image.width) +
        " /Height " + std::to_string(image.height) + " /ColorSpace " +
        (image.components == 1 ? "/DeviceGray" : "/DeviceRGB") +
        " /BitsPerComponent 8 /Filter /DCTDecode /Length " + std::to_string(length) + " >>\nstream\n");
    char buffer[65536];
    while (length > 0) {
      size_t count = std::min<long>(length, sizeof(buffer));
      if (std::fread(buffer, 1, count, jpeg.get()) != count) throw std::runtime_error("Cannot read the JPEG file.");
      put({buffer, count});
      length -= count;
    }
    put("\nendstream\nendobj\n");
    std::string commands = placement(page, image);
    object("<< /Length " + std::to_string(commands.size()) + " >>\nstream\n" + commands + "\nendstream");
  }

  void finish() {
    long start = position();
    std::string size = std::to_string(offsets.size() + 1);
    put("xref\n0 " + size + "\n0000000000 65535 f \n");
    for (long offset : offsets) {
      std::string digits = std::to_string(offset);
      put(std::string(10 - digits.size(), '0') + digits + " 00000 n \n");
    }
    put("trailer\n<< /Size " + size + " /Root 1 0 R /Info 3 0 R >>\nstartxref\n" +
        std::to_string(start) + "\n%%EOF\n");
  }
};

}  // namespace

uint64_t writePdf(const std::vector<PdfPage>& pages, const std::string& title, const std::string& outputPath) {
  if (pages.empty()) throw std::invalid_argument("A PDF needs at least one page.");
  return writeStreamAtomic(outputPath, [&](std::FILE* file) { PdfWriter(file).write(pages, title); });
}

}  // namespace pipeline
