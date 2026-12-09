#include "HybridImagePipeline.hpp"

#include <chrono>

#include "core/codec.hpp"
#include "core/enhance.hpp"
#include "core/perspective.hpp"
#include "core/test-photo.hpp"

namespace margelo::nitro::imagepipeline {

static constexpr int kJpegQuality = 90;

using Clock = std::chrono::steady_clock;

static double millisecondsSince(Clock::time_point& start) {
  Clock::time_point end = Clock::now();
  double ms = std::chrono::duration<double, std::milli>(end - start).count();
  start = end;
  return ms;
}

static pipeline::Point toCore(const Point& p) { return {p.x, p.y}; }
static Point fromCore(const pipeline::Point& p) { return Point(p.x, p.y); }

std::shared_ptr<Promise<Quad>> HybridImagePipeline::writeTestPhoto(const std::string& path) {
  return Promise<Quad>::async([path]() {
    pipeline::TestPhoto photo = pipeline::makeTestPhoto();
    pipeline::encodeJpeg(photo.image, path, kJpegQuality);
    const pipeline::Quad& q = photo.page;
    return Quad(fromCore(q.topLeft), fromCore(q.topRight), fromCore(q.bottomRight), fromCore(q.bottomLeft));
  });
}

std::shared_ptr<Promise<PipelineRun>> HybridImagePipeline::process(const std::string& inputPath, const Quad& corners,
                                                                   const std::string& outputPath) {
  pipeline::Quad quad{toCore(corners.topLeft), toCore(corners.topRight), toCore(corners.bottomRight),
                      toCore(corners.bottomLeft)};
  return Promise<PipelineRun>::async([inputPath, quad, outputPath]() {
    Clock::time_point time = Clock::now();
    pipeline::Image page;
    double decodeMs, perspectiveMs;
    {
      // The source photo is freed at the end of this block, before the page is enhanced.
      pipeline::Image source = pipeline::decodeJpeg(inputPath);
      decodeMs = millisecondsSince(time);
      page = pipeline::correctPerspective(source, quad);
    }
    perspectiveMs = millisecondsSince(time);
    pipeline::enhance(page);
    double enhanceMs = millisecondsSince(time);
    pipeline::encodeJpeg(page, outputPath, kJpegQuality);
    double encodeMs = millisecondsSince(time);
    return PipelineRun(decodeMs, perspectiveMs, enhanceMs, encodeMs, page.width, page.height);
  });
}

}  // namespace margelo::nitro::imagepipeline
