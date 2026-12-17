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
  /** The total filter time. This includes `enhanceMs`. */
  filterMs: number;
  enhanceMs: number;
  encodeMs: number;
  /** For Auto: "colour" or "greyscale". For all other filters: the input name. */
  autoChoice: string;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  workingWidth: number;
  workingHeight: number;
  /** Warnings for the crop before the filter. */
  blurry: boolean;
  glare: boolean;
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

/** The base size in pixels and the times in milliseconds. The crop time includes the change of size. */
export interface PreviewBaseRun {
  width: number;
  height: number;
  decodeMs: number;
  perspectiveMs: number;
  encodeMs: number;
}

/** The preview size in pixels, the times in milliseconds and the filter in use. */
export interface PreviewFilterRun {
  width: number;
  height: number;
  decodeMs: number;
  filterMs: number;
  encodeMs: number;
  autoChoice: string;
}

export type ExportFormat = "jpeg" | "png";

/** The size in pixels and the number of bytes in the output file. */
export interface ExportPageRun {
  width: number;
  height: number;
  bytes: number;
}

/** A saved page with no metadata. The page size is in PDF points. */
export interface PdfPage {
  jpegPath: string;
  widthPt: number;
  heightPt: number;
}

/** The size of the resized image in pixels, and the time of the full resize in milliseconds. */
export interface ResizeRun {
  width: number;
  height: number;
  totalMs: number;
}

/** A straight edge in the upright source photo, from `start` to `end`, in pixels. */
export interface Segment {
  start: Point;
  end: Point;
}

/** What the manual crop needs for one photo. All sizes are in pixels. */
export interface CropAid {
  /** The upright size of the source photo: the corners of a crop are in these pixels. */
  sourceWidth: number;
  sourceHeight: number;
  /** The size of the display copy that `prepareCrop` wrote. */
  displayWidth: number;
  displayHeight: number;
  /**
   * The straight edges that the classic detector found, in the upright source photo, for the snap
   * of the corners and the edges. 40 or less, the strongest first. Empty for a flat photo.
   */
  segments: Segment[];
  /** The outline of the page that the classic detector found. Absent when it found no clear outline. */
  outline?: Quad;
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
   * 16 megapixels or less, corrects the perspective of the page in `corners`, applies the filter
   * and writes the page to a JPEG file. Runs off the JavaScript thread, one heavy job at a time.
   * The filter is "auto", "colour", "greyscale", "black-and-white", "original", "whiteboard" or
   * "faded-text". The intensity is from 0 to 1. It sets the threshold for "black-and-white" and
   * has no effect on "original". Shadow removal also has no effect on "original".
   * With no `corners`, finds the outline of the page in a small gray copy of the same decode (a long
   * edge of 384 pixels or less) and uses it, or the full photo when it finds no clear outline. The
   * result then has `detect`.
   * The output file has no metadata (no EXIF and no XMP), and is written to a temporary file that
   * is then renamed, so that the output path never has a part of a page.
   */
  process(
    inputPath: string,
    corners: Quad | undefined,
    outputPath: string,
    filter: string,
    intensity: number,
    removeShadows: boolean,
  ): Promise<PipelineRun>;
  /** Crops the upright photo and writes a JPEG with no filter and a long edge of at most `maxEdge`. */
  preparePreview(
    inputPath: string,
    corners: Quad,
    outputPath: string,
    maxEdge: number,
  ): Promise<PreviewBaseRun>;
  /** Filters the small JPEG from `preparePreview` without a wait for a full page. */
  previewFilter(
    basePath: string,
    outputPath: string,
    filter: string,
    intensity: number,
    removeShadows: boolean,
  ): Promise<PreviewFilterRun>;
  /**
   * Decodes a JPEG or PNG photo as `process` does, downscales it so that its long edge is `maxEdge`
   * pixels or less (never larger), and writes it to a JPEG file in the same way as `process`.
   */
  resize(inputPath: string, outputPath: string, maxEdge: number): Promise<ResizeRun>;
  /** Fit a saved page inside both pixel limits. Only JPEG uses the quality (1 to 100). */
  exportPage(
    inputPath: string,
    outputPath: string,
    maxWidth: number,
    maxHeight: number,
    format: ExportFormat,
    quality: number,
  ): Promise<ExportPageRun>;
  /** Write the JPEG files in order, with no new encode. Return the PDF size in bytes. */
  writePdf(pages: PdfPage[], title: string, outputPath: string): Promise<number>;
  /**
   * Decodes a JPEG or PNG photo one time, as `process` does, for the manual crop. Writes an upright
   * display copy to `displayPath` as `resize` does, with a long edge of `displayEdge` pixels or less
   * (never larger than the photo). Gives the sizes, the straight edges and the outline of the classic
   * detector (on the two systems; not Apple Vision). Runs one heavy job at a time, as `process` does.
   */
  prepareCrop(inputPath: string, displayPath: string, displayEdge: number): Promise<CropAid>;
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
  /** The mean luma of the frame, from 0 to 1, also when there is no outline. */
  lightLevel: number;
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
