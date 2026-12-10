// Runs the outline detector on photo files on the host, for the accuracy check of the test set
// (`bun run accuracy`). The app does not use this program.
//
//   detect-photos <photo>...
//
// Reads each photo with loadPhoto with a maximum edge of kDetectEdge, then runs detectPage. These are
// the pixels that the detector of `process` gets (the preview of loadPhotoAndPreview). Writes one
// JSON line for each photo:
//   {"path":"<photo>","corners":[[x,y],[x,y],[x,y],[x,y]],"confidence":0.91,"ms":3.2}
// "corners" is null when the detector found no outline. "ms" is the time of the decode and the
// detection. When a photo does not open, the line is {"path":"<photo>","error":"<text>"}.
// The exit code is 0 when each photo opens, and 1 otherwise.

#include <chrono>
#include <cstdio>
#include <exception>
#include <string>

#include "core/detect.hpp"
#include "core/photo.hpp"

using namespace pipeline;

static std::string jsonText(const std::string& text) {
  std::string out = "\"";
  for (char c : text) {
    if (c == '"' || c == '\\') {
      out += '\\';
      out += c;
    } else if (static_cast<unsigned char>(c) < 0x20) {
      char escaped[8];
      std::snprintf(escaped, sizeof escaped, "\\u%04x", c);
      out += escaped;
    } else {
      out += c;
    }
  }
  return out + "\"";
}

int main(int argc, char** argv) {
  int status = 0;
  for (int i = 1; i < argc; i++) {
    std::string path = argv[i];
    try {
      auto start = std::chrono::steady_clock::now();
      Photo photo = loadPhoto(path, kDetectEdge);
      Detection d = detectPage(photo);
      double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
      std::printf("{\"path\":%s,\"corners\":", jsonText(path).c_str());
      if (d.found) {
        const Quad& q = d.corners;
        std::printf("[[%.2f,%.2f],[%.2f,%.2f],[%.2f,%.2f],[%.2f,%.2f]]", q.topLeft.x, q.topLeft.y, q.topRight.x,
                    q.topRight.y, q.bottomRight.x, q.bottomRight.y, q.bottomLeft.x, q.bottomLeft.y);
      } else {
        std::printf("null");
      }
      std::printf(",\"confidence\":%.3f,\"ms\":%.2f}\n", d.confidence, ms);
    } catch (const std::exception& error) {
      std::printf("{\"path\":%s,\"error\":%s}\n", jsonText(path).c_str(), jsonText(error.what()).c_str());
      status = 1;
    }
  }
  return status;
}
