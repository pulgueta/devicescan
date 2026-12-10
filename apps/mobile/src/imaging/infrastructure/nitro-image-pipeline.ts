import { getImagePipeline } from "image-pipeline";

import type { ImagePipeline } from "../application/ports";

/**
 * The own Nitro Module with the shared C++ core in `packages/image-pipeline`. The native object is
 * created on the first call, not when this file loads.
 */
export const nitroImagePipeline: ImagePipeline = {
  writeTestPhoto: (path, orientation) => getImagePipeline().writeTestPhoto(path, orientation),
  photoSize: (inputPath) => getImagePipeline().photoSize(inputPath),
  process: (inputPath, corners, outputPath) =>
    getImagePipeline().process(inputPath, corners, outputPath),
  resize: (inputPath, outputPath, maxEdge) =>
    getImagePipeline().resize(inputPath, outputPath, maxEdge),
};
