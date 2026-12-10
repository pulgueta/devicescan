import { NitroModules } from "react-native-nitro-modules";

import type { ImagePipeline } from "./specs/image-pipeline.nitro";

export type {
  ImagePipeline,
  PhotoSize,
  PipelineRun,
  Point,
  Quad,
  ResizeRun,
} from "./specs/image-pipeline.nitro";

let imagePipeline: ImagePipeline | undefined;

/**
 * Gives the native image pipeline. The first call creates it, so that a registration failure
 * stops only the call that uses it and not the start of the app.
 */
export function getImagePipeline(): ImagePipeline {
  imagePipeline ??= NitroModules.createHybridObject<ImagePipeline>("ImagePipeline");
  return imagePipeline;
}
