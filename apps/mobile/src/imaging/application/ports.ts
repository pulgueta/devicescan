/** A point in pixels of the source photo. */
export type Point = { x: number; y: number };

/** The four corners of a page in the source photo. */
export type Quad = { topLeft: Point; topRight: Point; bottomRight: Point; bottomLeft: Point };

/** The time of each stage in milliseconds, and the size of the output page in pixels. */
export type PipelineRun = {
  decodeMs: number;
  perspectiveMs: number;
  enhanceMs: number;
  encodeMs: number;
  width: number;
  height: number;
};

/** The native image pipeline. Each method runs off the JavaScript thread. */
export type ImagePipeline = {
  /** Writes a synthetic full-resolution photo of a page to a JPEG file. Gives the page corners. */
  writeTestPhoto(path: string): Promise<Quad>;
  /** Crops the page, corrects its perspective, enhances it and writes it to a JPEG file. */
  process(inputPath: string, corners: Quad, outputPath: string): Promise<PipelineRun>;
};

/** Temporary files, by name. */
export type TemporaryFiles = {
  /** Gives the file path that native code opens. */
  path(name: string): string;
  /** Gives the URI that an image component shows. */
  uri(name: string): string;
  /** Removes the file, if it exists. */
  remove(name: string): Promise<void>;
};
