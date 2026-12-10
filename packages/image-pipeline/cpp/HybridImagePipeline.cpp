#include "HybridImagePipeline.hpp"

#include <chrono>
#include <mutex>

#include "core/codec.hpp"
#include "core/enhance.hpp"
#include "core/photo.hpp"
#include "core/test-photo.hpp"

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

std::shared_ptr<Promise<PhotoSize>> HybridImagePipeline::photoSize(const std::string& inputPath) {
  return Promise<PhotoSize>::async([inputPath]() {
    // Reads only the header, thus it does not wait for a heavy job.
    pipeline::Size size = pipeline::photoSize(inputPath);
    return PhotoSize(size.width, size.height);
  });
}

std::shared_ptr<Promise<PipelineRun>> HybridImagePipeline::process(const std::string& inputPath, const Quad& corners,
                                                                   const std::string& outputPath) {
  pipeline::Quad quad{toCore(corners.topLeft), toCore(corners.topRight), toCore(corners.bottomRight),
                      toCore(corners.bottomLeft)};
  return Promise<PipelineRun>::async([inputPath, quad, outputPath]() {
    // The times start after the wait.
    std::lock_guard<std::mutex> lock(heavyJob);
    Clock::time_point time = Clock::now();
    pipeline::Image page;
    pipeline::Size source, working;
    double decodeMs, perspectiveMs;
    {
      // The source photo is freed at the end of this block, before the page is enhanced.
      pipeline::Photo photo = pipeline::loadPhoto(inputPath);
      decodeMs = millisecondsSince(time);
      source = photo.source;
      working = {photo.image.width, photo.image.height};
      page = pipeline::cropPage(photo, quad);
    }
    perspectiveMs = millisecondsSince(time);
    pipeline::enhance(page);
    double enhanceMs = millisecondsSince(time);
    pipeline::encodeJpeg(page, outputPath, kJpegQuality);
    double encodeMs = millisecondsSince(time);
    return PipelineRun(decodeMs, perspectiveMs, enhanceMs, encodeMs, page.width, page.height, source.width,
                       source.height, working.width, working.height);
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
