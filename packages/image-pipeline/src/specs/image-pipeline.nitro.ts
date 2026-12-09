import type { HybridObject } from "react-native-nitro-modules";

/** A point in pixels of the source photo. */
export interface Point {
  x: number;
  y: number;
}

/** The four corners of a page in the source photo. */
export interface Quad {
  topLeft: Point;
  topRight: Point;
  bottomRight: Point;
  bottomLeft: Point;
}

/** The time of each stage in milliseconds, and the size of the output page in pixels. */
export interface PipelineRun {
  decodeMs: number;
  perspectiveMs: number;
  enhanceMs: number;
  encodeMs: number;
  width: number;
  height: number;
}

export interface ImagePipeline extends HybridObject<{ ios: "c++"; android: "c++" }> {
  /** Writes a synthetic 4032 x 3024 photo of a page to a JPEG file. Gives the corners of the page. */
  writeTestPhoto(path: string): Promise<Quad>;
  /**
   * Decodes a JPEG photo, corrects the perspective of the page in `corners`, makes the paper white
   * and the text dark, and writes the page to a JPEG file. Runs off the JavaScript thread.
   */
  process(inputPath: string, corners: Quad, outputPath: string): Promise<PipelineRun>;
}
