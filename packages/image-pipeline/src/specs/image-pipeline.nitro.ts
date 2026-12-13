import type { HybridObject, UInt64 } from "react-native-nitro-modules";

/** A point in pixels of the upright source photo. */
export interface Point {
  x: number;
  y: number;
}

/** The four corners of a page in the upright source photo. */
export interface Quad {
  topLeft: Point;
  topRight: Point;
  bottomRight: Point;
  bottomLeft: Point;
}

/**
 * The time of each stage in milliseconds, the size of the output page, the upright size of the
 * source photo, and the size that the perspective step used (16 megapixels or less), in pixels.
 */
export interface PipelineRun {
  /**
   * Read the file, decode, downscale to the working size and turn upright. With no corners from the
   * caller, also the small copy of the photo for the detector.
   */
  decodeMs: number;
  perspectiveMs: number;
  enhanceMs: number;
  encodeMs: number;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  workingWidth: number;
  workingHeight: number;
  /** The result of the detector. Absent when the caller gave the corners. */
  detect?: DetectRun;
}

/** The outline of the page that `process` found when the caller gave no corners. */
export interface DetectRun {
  /**
   * The four corners of the page in the upright source photo, in the order of `process`. Absent
   * when the detector found no clear outline: then `process` used the full photo, and the app shows
   * the manual crop.
   */
  corners?: Quad;
  /**
   * From 0 to 1: the part of the weakest side of the outline that has a clear edge. The detector
   * gives corners only at 0.8 or more. Also present with no corners, for the outline that it refused.
   */
  confidence: number;
  /** The time of the detection only. The small copy of the photo for the detector is in `decodeMs`. */
  detectMs: number;
}

/** The size of the resized image in pixels, and the time of the full resize in milliseconds. */
export interface ResizeRun {
  width: number;
  height: number;
  totalMs: number;
}

export interface ImagePipeline extends HybridObject<{ ios: "c++"; android: "c++" }> {
  /**
   * Writes a synthetic 4032 x 3024 photo of a page to a JPEG file. Gives the corners of the page in
   * the upright photo. With an orientation (a whole number from 2 to 8), the file stores the pixels
   * turned and has an EXIF orientation tag that makes them upright again.
   */
  writeTestPhoto(path: string, orientation: number): Promise<Quad>;
  /**
   * Decodes a JPEG or PNG photo, turns it upright with its EXIF orientation, downscales it to
   * 16 megapixels or less, corrects the perspective of the page in `corners`, makes the paper white
   * and the text dark, and writes the page to a JPEG file. Runs off the JavaScript thread, one heavy
   * job at a time in the process.
   * With no `corners`, finds the outline of the page in a small gray copy of the same decode (a long
   * edge of 384 pixels or less) and uses it, or the full photo when it finds no clear outline. The
   * result then has `detect`.
   * The output file has no metadata (no EXIF and no XMP), and is written to a temporary file that
   * is then renamed, so that the output path never has a part of a page.
   */
  process(inputPath: string, corners: Quad | undefined, outputPath: string): Promise<PipelineRun>;
  /**
   * Decodes a JPEG or PNG photo as `process` does, downscales it so that its long edge is `maxEdge`
   * pixels or less (never larger), and writes it to a JPEG file in the same way as `process`.
   */
  resize(inputPath: string, outputPath: string, maxEdge: number): Promise<ResizeRun>;
}

/**
 * The outline of a page in one camera frame. The corners are from 0 to 1 of the width and of the
 * height of the upright frame, from its top-left corner.
 */
export interface FrameOutline {
  /** The four corners of the page. Absent when the detector found no clear outline. */
  corners?: Quad;
  /** From 0 to 1. The meaning is different for each platform: see `FrameDetector`. */
  confidence: number;
  /** The size of the upright frame in pixels. */
  uprightWidth: number;
  uprightHeight: number;
  /**
   * The sharpness of the page in the outline (`frameSharpness` in `cpp/core/sharpness.hpp`): the sum
   * of the Laplacian divided by the sum of the gradient on the edge pixels in the outline. About 1
   * for a sharp step edge, lower for a blurred page. The same C++ function on the two platforms, on
   * the luma of the frame. 0 when there is no outline: the figure is not calculated then.
   */
  sharpness: number;
  /** The time of the detection in milliseconds, with the upright copy of the frame and the sharpness. */
  detectMs: number;
}

/**
 * Finds the page in camera frames. Each method runs on the thread of the caller (the frame thread
 * of the camera) and returns when the detection is complete. It does not keep the frame, and it
 * writes no file and no log.
 */
export interface FrameDetector extends HybridObject<{ ios: "c++"; android: "c++" }> {
  /**
   * The classic detector of the shared C++ core, on 8-bit gray pixels (the luma plane of a YUV
   * frame). `rotation` is the clockwise turn in degrees (0, 90, 180 or 270) that makes the frame
   * upright. The confidence is the part of the weakest side that has a clear edge; the detector gives
   * corners only at 0.8 or more. Used on Android.
   */
  detectLuma(
    luma: ArrayBuffer,
    width: number,
    height: number,
    bytesPerRow: number,
    rotation: number,
  ): FrameOutline;
  /**
   * Apple Vision document segmentation on a `CVPixelBuffer`, given as its address (the `pointer` of
   * the native buffer of a frame). The caller keeps the buffer until this method returns. `rotation`
   * is as in `detectLuma`. The confidence is the confidence of Vision. Only on iOS: on Android it
   * throws.
   */
  detectPixelBuffer(pixelBuffer: UInt64, rotation: number): FrameOutline;
}
