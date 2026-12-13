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
//
// The Vision build (`bun run accuracy:vision`, macOS 12 or later) defines DETECT_WITH_VISION and links
// ios/DocumentSegmentation.mm. Then it also runs Apple Vision document segmentation on the same small
// photo and writes the outline that chooseOutline chooses, as `process` does on iOS. The line has two
// more fields: "source" ("segmentation" or "classic") and "vision", the result of Vision before the
// choice ({"corners":[...] or null,"confidence":0.97}, corners in the pixels of the source photo and
// not clamped). Vision on macOS can give other results than Vision on iOS: the figure is an estimate.

#include <chrono>
#include <cstdio>
#include <exception>
#include <string>

#include "core/detect.hpp"
#include "core/photo.hpp"

#ifdef DETECT_WITH_VISION
#include "../ios/DocumentSegmentation.hpp"
#include "core/choose-outline.hpp"
#endif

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

// Writes the corners in the form [[x,y],[x,y],[x,y],[x,y]].
static void printCorners(const Quad& q) {
  std::printf("[[%.2f,%.2f],[%.2f,%.2f],[%.2f,%.2f],[%.2f,%.2f]]", q.topLeft.x, q.topLeft.y, q.topRight.x,
              q.topRight.y, q.bottomRight.x, q.bottomRight.y, q.bottomLeft.x, q.bottomLeft.y);
}

int main(int argc, char** argv) {
  int status = 0;
  for (int i = 1; i < argc; i++) {
    std::string path = argv[i];
    try {
      auto start = std::chrono::steady_clock::now();
      Photo photo = loadPhoto(path, kDetectEdge);
      Detection d = detectPage(photo);
#ifdef DETECT_WITH_VISION
      apple::DocumentSegmentation vision = apple::segmentDocument(photo.image);
      ChosenOutline chosen = chooseOutline(d, {vision.found, vision.corners, vision.confidence}, photo.source);
      d = chosen.detection;
#endif
      double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
      std::printf("{\"path\":%s,\"corners\":", jsonText(path).c_str());
      if (d.found) {
        printCorners(d.corners);
      } else {
        std::printf("null");
      }
      std::printf(",\"confidence\":%.3f,\"ms\":%.2f", d.confidence, ms);
#ifdef DETECT_WITH_VISION
      std::printf(",\"source\":\"%s\",\"vision\":{\"corners\":",
                  chosen.source == OutlineSource::segmentation ? "segmentation" : "classic");
      if (vision.found) {
        double w = photo.source.width, h = photo.source.height;
        const Quad& v = vision.corners;
        printCorners({{v.topLeft.x * w, v.topLeft.y * h},
                      {v.topRight.x * w, v.topRight.y * h},
                      {v.bottomRight.x * w, v.bottomRight.y * h},
                      {v.bottomLeft.x * w, v.bottomLeft.y * h}});
      } else {
        std::printf("null");
      }
      std::printf(",\"confidence\":%.6g}", vision.confidence);
#endif
      std::printf("}\n");
    } catch (const std::exception& error) {
      std::printf("{\"path\":%s,\"error\":%s}\n", jsonText(path).c_str(), jsonText(error.what()).c_str());
      status = 1;
    }
  }
  return status;
}
