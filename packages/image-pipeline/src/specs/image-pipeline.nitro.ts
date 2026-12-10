import type { HybridObject } from "react-native-nitro-modules";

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
  /** Read the file, decode, downscale to the working size and turn upright. */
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
   * and the text dark, and writes the page to a JPEG file. Runs off the JavaScript thread.
   * The output file has no metadata (no EXIF and no XMP), and is written to a temporary file that
   * is then renamed, so that the output path never has a part of a page.
   */
  process(inputPath: string, corners: Quad, outputPath: string): Promise<PipelineRun>;
  /**
   * Decodes a JPEG or PNG photo as `process` does, downscales it so that its long edge is `maxEdge`
   * pixels or less (never larger), and writes it to a JPEG file in the same way as `process`.
   */
  resize(inputPath: string, outputPath: string, maxEdge: number): Promise<ResizeRun>;
}
