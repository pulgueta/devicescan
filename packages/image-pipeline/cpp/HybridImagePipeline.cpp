#include "HybridImagePipeline.hpp"

#include <chrono>
#include <mutex>
#include <stdexcept>

#include "core/choose-outline.hpp"
#include "core/codec.hpp"
#include "core/photo.hpp"
#include "core/process.hpp"
#include "core/test-photo.hpp"

#ifdef __APPLE__
#include <TargetConditionals.h>
#include "../ios/DocumentSegmentation.hpp"
#endif

namespace margelo::nitro::imagepipeline {

static constexpr int kJpegQuality = 90;

using Clock = std::chrono::steady_clock;

// One heavy job at a time in the process. The Nitro thread pool has up to 10 threads, thus an import
// of many photos can start many jobs together. Each job can use up to kDecodeMemoryLimit (400 MB)
// for the decode, thus two or more together can make the system stop the app. A job waits on a pool
// thread until the job before it ends.
static std::mutex heavyJob;

static double millisecondsSince(Clock::time_point& start) {
  Clock::time_point end = Clock::now();
  double ms = std::chrono::duration<double, std::milli>(end - start).count();
  start = end;
  return ms;
}

// The document segmentation model of the still photo: Apple Vision on iOS. Android has none, thus
// processPhoto uses only the classic detector there. The iOS Simulator also gets none: Vision gives
// wrong outlines there with a high confidence (measured on the iOS 26.0 and 27.0 simulators: a strip
// at the bottom of the photo with a confidence of 0.97 for a photo that macOS detects correctly).
static pipeline::Segmenter photoSegmenter() {
#if defined(__APPLE__) && !TARGET_OS_SIMULATOR
  return [](const pipeline::Image& upright) {
    pipeline::Segmentation segmentation;
    try {
      pipeline::apple::DocumentSegmentation vision = pipeline::apple::segmentDocument(upright);
      segmentation = {vision.found, vision.corners, vision.confidence};
    } catch (const std::runtime_error&) {
      // When Vision fails, the photo gets the outline of the classic detector, not an error.
    }
    return segmentation;
  };
#else
  return nullptr;
#endif
}

static pipeline::Point toCore(const Point& p) { return {p.x, p.y}; }
static Point fromCore(const pipeline::Point& p) { return Point(p.x, p.y); }

std::shared_ptr<Promise<Quad>> HybridImagePipeline::writeTestPhoto(const std::string& path, double orientation) {
  return Promise<Quad>::async([path, orientation]() {
    // The test photo has 12 megapixels and a turned copy.
    std::lock_guard<std::mutex> lock(heavyJob);
    pipeline::Quad q = pipeline::writeTestPhoto(path, orientation);
    return Quad(fromCore(q.topLeft), fromCore(q.topRight), fromCore(q.bottomRight), fromCore(q.bottomLeft));
  });
}

std::shared_ptr<Promise<PipelineRun>> HybridImagePipeline::process(const std::string& inputPath,
                                                                   const std::optional<Quad>& corners,
                                                                   const std::string& outputPath) {
  std::optional<pipeline::Quad> quad;
  if (corners.has_value()) {
    quad = pipeline::Quad{toCore(corners->topLeft), toCore(corners->topRight), toCore(corners->bottomRight),
                          toCore(corners->bottomLeft)};
  }
  return Promise<PipelineRun>::async([inputPath, quad, outputPath]() {
    // The times start after the wait.
    std::lock_guard<std::mutex> lock(heavyJob);
    pipeline::PageRun run = pipeline::processPhoto(inputPath, quad, outputPath, kJpegQuality, photoSegmenter());
    std::optional<DetectRun> detect;
    if (run.detection.has_value()) {
      const pipeline::Detection& d = *run.detection;
      std::optional<Quad> found;
      if (d.found) {
        found = Quad(fromCore(d.corners.topLeft), fromCore(d.corners.topRight), fromCore(d.corners.bottomRight),
                     fromCore(d.corners.bottomLeft));
      }
      detect = DetectRun(found, d.confidence, run.detectMs);
    }
    return PipelineRun(run.decodeMs, run.perspectiveMs, run.enhanceMs, run.encodeMs, run.page.width,
                       run.page.height, run.source.width, run.source.height, run.working.width,
                       run.working.height, detect);
  });
}

std::shared_ptr<Promise<ResizeRun>> HybridImagePipeline::resize(const std::string& inputPath,
                                                                const std::string& outputPath, double maxEdge) {
  return Promise<ResizeRun>::async([inputPath, outputPath, maxEdge]() {
    std::lock_guard<std::mutex> lock(heavyJob);
    Clock::time_point time = Clock::now();
    pipeline::Photo photo = pipeline::loadPhoto(inputPath, maxEdge);
    pipeline::encodeJpeg(photo.image, outputPath, kJpegQuality);
    return ResizeRun(photo.image.width, photo.image.height, millisecondsSince(time));
  });
}

}  // namespace margelo::nitro::imagepipeline
