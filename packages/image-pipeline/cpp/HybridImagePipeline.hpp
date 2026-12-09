#pragma once

#include "HybridImagePipelineSpec.hpp"

namespace margelo::nitro::imagepipeline {

// Connects the shared core in `core/` to JavaScript. Each method runs on the Nitro thread pool.
class HybridImagePipeline : public HybridImagePipelineSpec {
 public:
  HybridImagePipeline() : HybridObject(TAG) {}

  std::shared_ptr<Promise<Quad>> writeTestPhoto(const std::string& path) override;
  std::shared_ptr<Promise<PipelineRun>> process(const std::string& inputPath, const Quad& corners,
                                                const std::string& outputPath) override;
};

}  // namespace margelo::nitro::imagepipeline
