#include "HybridImagePipeline.hpp"

#include <chrono>
#include <cstdint>
#include <mutex>
#include <stdexcept>

#include "core/choose-outline.hpp"
#include "core/codec.hpp"
#include "core/detect.hpp"
#include "core/export-page.hpp"
#include "core/pdf.hpp"
#include "core/photo.hpp"
#include "core/preview.hpp"
#include "core/process.hpp"
#include "core/resize.hpp"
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

// Only one filter preview at a time. The small base lets it run with a full page.
static std::mutex previewJob;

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
static pipeline::Quad toCore(const Quad& q) {
  return {toCore(q.topLeft), toCore(q.topRight), toCore(q.bottomRight), toCore(q.bottomLeft)};
}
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
                                                                   const std::string& outputPath,
                                                                   const std::string& filter, double intensity,
                                                                   bool removeShadows) {
  std::optional<pipeline::Quad> quad;
  if (corners.has_value()) quad = toCore(*corners);
  return Promise<PipelineRun>::async([inputPath, quad, outputPath, filter, intensity, removeShadows]() {
    // The times start after the wait.
    std::lock_guard<std::mutex> lock(heavyJob);
    pipeline::PageRun run = pipeline::processPhoto(inputPath, quad, outputPath, kJpegQuality, filter,
                                                    intensity, removeShadows, photoSegmenter());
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
    return PipelineRun(run.decodeMs, run.perspectiveMs, run.filterMs, run.enhanceMs, run.encodeMs,
                       run.autoChoice, run.page.width, run.page.height, run.source.width, run.source.height,
                       run.working.width, run.working.height, run.blurry, run.glare, detect);
  });
}

std::shared_ptr<Promise<PreviewBaseRun>> HybridImagePipeline::preparePreview(
    const std::string& inputPath, const Quad& corners, const std::string& outputPath, double maxEdge) {
  return Promise<PreviewBaseRun>::async([inputPath, quad = toCore(corners), outputPath, maxEdge]() {
    std::lock_guard<std::mutex> lock(heavyJob);
    auto run = pipeline::preparePreview(inputPath, quad, outputPath, maxEdge);
    return PreviewBaseRun(run.width, run.height, run.decodeMs, run.perspectiveMs, run.encodeMs);
  });
}

std::shared_ptr<Promise<PreviewFilterRun>> HybridImagePipeline::previewFilter(
    const std::string& basePath, const std::string& outputPath, const std::string& filter,
    double intensity, bool removeShadows) {
  return Promise<PreviewFilterRun>::async([basePath, outputPath, filter, intensity, removeShadows]() {
    std::lock_guard<std::mutex> lock(previewJob);
    auto run = pipeline::previewFilter(basePath, outputPath, filter, intensity, removeShadows);
    return PreviewFilterRun(run.width, run.height, run.decodeMs, run.filterMs, run.encodeMs, run.autoChoice);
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

std::shared_ptr<Promise<ExportPageRun>> HybridImagePipeline::exportPage(
    const std::string& inputPath, const std::string& outputPath, double maxWidth, double maxHeight,
    ExportFormat format, double quality) {
  return Promise<ExportPageRun>::async([inputPath, outputPath, maxWidth, maxHeight, format, quality]() {
    std::lock_guard<std::mutex> lock(heavyJob);
    auto run = pipeline::exportPage(inputPath, outputPath, maxWidth, maxHeight,
                                    format == ExportFormat::JPEG ? "jpeg" : "png", quality);
    return ExportPageRun(run.width, run.height, static_cast<double>(run.bytes));
  });
}

std::shared_ptr<Promise<double>> HybridImagePipeline::writePdf(
    const std::vector<PdfPage>& pages, const std::string& title, const std::string& outputPath) {
  return Promise<double>::async([pages, title, outputPath]() {
    std::lock_guard<std::mutex> lock(heavyJob);
    std::vector<pipeline::PdfPage> inputs;
    inputs.reserve(pages.size());
    for (const auto& page : pages) inputs.push_back({page.jpegPath, page.widthPt, page.heightPt});
    return static_cast<double>(pipeline::writePdf(inputs, title, outputPath));
  });
}

std::shared_ptr<Promise<CropAid>> HybridImagePipeline::prepareCrop(const std::string& inputPath,
                                                                  const std::string& displayPath,
                                                                  double displayEdge) {
  return Promise<CropAid>::async([inputPath, displayPath, displayEdge]() {
    // The negated form also refuses NaN.
    if (!(displayEdge >= 1)) throw std::invalid_argument("The display edge must be 1 pixel or more.");
    std::lock_guard<std::mutex> lock(heavyJob);
    // One decode: the working photo for the display copy, and the small copy for the detector.
    pipeline::PhotoAndPreview both = pipeline::loadPhotoAndPreview(inputPath, pipeline::kDetectEdge);
    std::vector<Segment> segments;
    for (const pipeline::Segment& s : pipeline::findSegments(both.preview)) {
      segments.emplace_back(fromCore(s.start), fromCore(s.end));
    }
    // The classic detector only. On iOS, process can choose the outline of Apple Vision instead.
    pipeline::Detection detection = pipeline::detectPage(both.preview);
    std::optional<Quad> outline;
    if (detection.found) {
      const pipeline::Quad& c = detection.corners;
      outline = Quad(fromCore(c.topLeft), fromCore(c.topRight), fromCore(c.bottomRight), fromCore(c.bottomLeft));
    }
    // The display copy is the last step: a step that throws before it leaves no plain file.
    const pipeline::Image& working = both.photo.image;
    pipeline::Size size = pipeline::fitSize({working.width, working.height}, INT64_MAX, displayEdge);
    if (size.width == working.width && size.height == working.height) {
      pipeline::encodeJpeg(working, displayPath, kJpegQuality);
    } else {
      pipeline::encodeJpeg(pipeline::downscale(working, size), displayPath, kJpegQuality);
    }
    return CropAid(both.photo.source.width, both.photo.source.height, size.width, size.height, segments, outline);
  });
}

}  // namespace margelo::nitro::imagepipeline
