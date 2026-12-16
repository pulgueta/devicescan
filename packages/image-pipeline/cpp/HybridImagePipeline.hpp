#pragma once

#include "HybridImagePipelineSpec.hpp"

namespace margelo::nitro::imagepipeline {

// Connects the shared core in `core/` to JavaScript. Each method runs on the Nitro thread pool. The
// heavy methods run one at a time in the process.
class HybridImagePipeline : public HybridImagePipelineSpec {
 public:
  HybridImagePipeline() : HybridObject(TAG) {}

  std::shared_ptr<Promise<Quad>> writeTestPhoto(const std::string& path, double orientation) override;
  std::shared_ptr<Promise<PipelineRun>> process(const std::string& inputPath, const std::optional<Quad>& corners,
                                                const std::string& outputPath, const std::string& filter,
                                                double intensity, bool removeShadows) override;
  std::shared_ptr<Promise<PreviewBaseRun>> preparePreview(const std::string& inputPath, const Quad& corners,
                                                           const std::string& outputPath, double maxEdge) override;
  std::shared_ptr<Promise<PreviewFilterRun>> previewFilter(const std::string& basePath, const std::string& outputPath,
                                                           const std::string& filter, double intensity,
                                                           bool removeShadows) override;
  std::shared_ptr<Promise<ResizeRun>> resize(const std::string& inputPath, const std::string& outputPath,
                                             double maxEdge) override;
  std::shared_ptr<Promise<ExportPageRun>> exportPage(const std::string& inputPath, const std::string& outputPath,
                                                     double maxWidth, double maxHeight, ExportFormat format,
                                                     double quality) override;
  std::shared_ptr<Promise<double>> writePdf(const std::vector<PdfPage>& pages, const std::string& title,
                                            const std::string& outputPath) override;
  std::shared_ptr<Promise<CropAid>> prepareCrop(const std::string& inputPath, const std::string& displayPath,
                                                double displayEdge) override;
};

}  // namespace margelo::nitro::imagepipeline
