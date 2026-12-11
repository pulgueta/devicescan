#pragma once

#include "HybridFrameDetectorSpec.hpp"

namespace margelo::nitro::imagepipeline {

// Finds the page in camera frames. The methods are synchronous: they run on the thread of the caller
// (the frame thread of the camera), not on the Nitro thread pool, and they do not wait for the heavy
// jobs of HybridImagePipeline. They keep no frame and write no file and no log.
class HybridFrameDetector : public HybridFrameDetectorSpec {
 public:
  HybridFrameDetector() : HybridObject(TAG) {}

  FrameOutline detectLuma(const std::shared_ptr<ArrayBuffer>& luma, double width, double height, double bytesPerRow,
                          double rotation) override;
  FrameOutline detectPixelBuffer(uint64_t pixelBuffer, double rotation) override;
};

}  // namespace margelo::nitro::imagepipeline
