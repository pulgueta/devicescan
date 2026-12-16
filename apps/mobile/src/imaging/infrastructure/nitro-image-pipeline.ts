import { getImagePipeline } from "image-pipeline";

import type { ImagePipeline } from "../application/ports";

/**
 * The own Nitro Module with the shared C++ core in `packages/image-pipeline`. The native object is
 * created on the first call, not when this file loads.
 */
export const nitroImagePipeline: ImagePipeline = {
  writeTestPhoto: (path, orientation) => getImagePipeline().writeTestPhoto(path, orientation),
  process: async (inputPath, corners, outputPath, filter, intensity, removeShadows) => {
    const { detect, ...run } = await getImagePipeline().process(
      inputPath,
      corners ?? undefined,
      outputPath,
      filter,
      intensity,
      removeShadows,
    );
    // Keep both quality flags in the run. Only the optional fields need a conversion.
    // Nitro gives no `detect` property when the caller gave the corners, and no `corners` property
    // when the detector found no outline.
    return {
      ...run,
      detect:
        detect === undefined
          ? null
          : {
              corners: detect.corners ?? null,
              confidence: detect.confidence,
              detectMs: detect.detectMs,
            },
    };
  },
  preparePreview: (inputPath, corners, outputPath, maxEdge) =>
    getImagePipeline().preparePreview(inputPath, corners, outputPath, maxEdge),
  previewFilter: (basePath, outputPath, filter, intensity, removeShadows) =>
    getImagePipeline().previewFilter(basePath, outputPath, filter, intensity, removeShadows),
  resize: (inputPath, outputPath, maxEdge) =>
    getImagePipeline().resize(inputPath, outputPath, maxEdge),
  exportPage: (inputPath, outputPath, maxWidth, maxHeight, format, quality) =>
    getImagePipeline().exportPage(inputPath, outputPath, maxWidth, maxHeight, format, quality),
  writePdf: (pages, title, outputPath) => getImagePipeline().writePdf(pages, title, outputPath),
  prepareCrop: async (inputPath, displayPath, displayEdge) => {
    const { outline, ...aid } = await getImagePipeline().prepareCrop(
      inputPath,
      displayPath,
      displayEdge,
    );
    // Nitro gives no `outline` property when the detector found no outline.
    return { ...aid, outline: outline ?? null };
  },
};
