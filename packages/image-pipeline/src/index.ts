import { NitroModules } from "react-native-nitro-modules";

import type { FrameDetector, ImagePipeline } from "./specs/image-pipeline.nitro";

export type {
  CropAid,
  DetectRun,
  FrameDetector,
  FrameOutline,
  ImagePipeline,
  PipelineRun,
  Point,
  PreviewBaseRun,
  PreviewFilterRun,
  Quad,
  ResizeRun,
  Segment,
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

/**
 * Creates a page detector for camera frames. Create it on the JavaScript thread: a frame worklet
 * that captures it gets its own reference on the frame thread.
 */
export function createFrameDetector(): FrameDetector {
  return NitroModules.createHybridObject<FrameDetector>("FrameDetector");
}
