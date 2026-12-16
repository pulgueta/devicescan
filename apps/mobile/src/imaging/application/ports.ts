/** A point in pixels of the upright source photo. */
export type Point = { x: number; y: number };

/** The four corners of a page in the upright source photo. */
export type Quad = { topLeft: Point; topRight: Point; bottomRight: Point; bottomLeft: Point };

/** The filter names that the native pipeline accepts. */
export const IMAGE_FILTERS = [
  "auto",
  "colour",
  "greyscale",
  "black-and-white",
  "original",
  "whiteboard",
  "faded-text",
] as const;

export type ImageFilter = (typeof IMAGE_FILTERS)[number];

/**
 * The time of each stage in milliseconds, the size of the output page, the upright size of the
 * source photo, and the size that the perspective step used (16 megapixels or less), in pixels.
 * `detect` is the result of the detector, or `null` when the caller gave the corners.
 */
export type PipelineRun = {
  decodeMs: number;
  perspectiveMs: number;
  /** The full filter time. This includes `enhanceMs`. */
  filterMs: number;
  enhanceMs: number;
  /** For Auto, the filter that the pipeline selected. Else, the input name. */
  autoChoice: string;
  encodeMs: number;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  workingWidth: number;
  workingHeight: number;
  /** Warnings for the crop before the filter. */
  blurry: boolean;
  glare: boolean;
  detect: DetectRun | null;
};

/**
 * The result of the outline detector. `corners` is the page in the upright source photo, or `null`
 * when the detector found no page that it is sure of. `confidence` is from 0 to 1. `detectMs` is
 * the time of the detection in milliseconds.
 */
export type DetectRun = {
  corners: Quad | null;
  confidence: number;
  detectMs: number;
};

export type ExportFormat = "jpeg" | "png";

/** The size in pixels and the number of bytes in the output file. */
export type ExportPageRun = { width: number; height: number; bytes: number };

/** A saved page with no metadata. The page size is in PDF points. */
export type PdfPage = { jpegPath: string; widthPt: number; heightPt: number };

/** The size of the resized image in pixels, and the time of the full resize in milliseconds. */
export type ResizeRun = { width: number; height: number; totalMs: number };

/** A straight edge in the upright source photo, from `start` to `end`, in pixels. */
export type Segment = { start: Point; end: Point };

/**
 * What the manual crop needs for one photo, in pixels. `sourceWidth` and `sourceHeight` are the
 * upright size of the source photo (the unit of the crop corners). `displayWidth` and
 * `displayHeight` are the size of the display copy. `segments` are the straight edges that the
 * classic detector found, in the source photo, for the snap (40 or less). `outline` is the page that
 * the classic detector found, or `null` when it found no clear outline.
 */
export type CropAid = {
  sourceWidth: number;
  sourceHeight: number;
  displayWidth: number;
  displayHeight: number;
  segments: Segment[];
  outline: Quad | null;
};

/**
 * Each method runs off the JavaScript thread. Only one full photo job can run at a time:
 * each decode can use up to 400 MB. One small filter preview can run with it.
 */
export type ImagePipeline = {
  /**
   * Writes a synthetic full-resolution photo of a page to a JPEG file. Gives the page corners in the
   * upright photo. With an EXIF orientation from 2 to 8, the file stores the pixels turned.
   */
  writeTestPhoto(path: string, orientation: number): Promise<Quad>;
  /**
   * Reads a JPEG or PNG photo upright, crops the page, corrects its perspective, applies the filter and
   * writes it to a JPEG file with no metadata. The photo is decoded one time. The intensity is from 0 to 1.
   *
   * Original ignores `removeShadows`.
   * With `corners` equal to `null`, the detector finds the outline of the page in a small gray copy
   * of the photo, and the page is in this outline. When the detector is not sure, the page is the
   * full photo and `detect.corners` is `null`: a wrong outline is worse than no outline.
   */
  process(
    inputPath: string,
    corners: Quad | null,
    outputPath: string,
    filter: ImageFilter,
    intensity: number,
    removeShadows: boolean,
  ): Promise<PipelineRun>;
  /** Crops and turns the upright photo. Writes a JPEG with no filter and a long edge of at most `maxEdge`. */
  preparePreview(
    inputPath: string,
    corners: Quad,
    outputPath: string,
    maxEdge: number,
  ): Promise<Pick<PipelineRun, "width" | "height" | "decodeMs" | "perspectiveMs" | "encodeMs">>;
  /** Filters the small JPEG from `preparePreview` into a new JPEG. The intensity is from 0 to 1. */
  previewFilter(
    basePath: string,
    outputPath: string,
    filter: ImageFilter,
    intensity: number,
    removeShadows: boolean,
  ): Promise<
    Pick<PipelineRun, "width" | "height" | "decodeMs" | "filterMs" | "encodeMs" | "autoChoice">
  >;
  /** Reads a JPEG or PNG photo upright and writes a smaller JPEG copy with a long edge of `maxEdge` or less. */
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
   * Reads a JPEG or PNG photo upright one time, writes a display copy as `resize` does (a long edge
   * of `displayEdge` or less), and gives the sizes and the aids of the classic detector for the
   * manual crop. On iOS the outline can differ from the outline of `process`, which can use Apple
   * Vision.
   */
  prepareCrop(inputPath: string, displayPath: string, displayEdge: number): Promise<CropAid>;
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

/**
 * The plain files of the pipeline, in one work folder in the cache folder of the app. A caller
 * removes each file that it made when its work ends, and the app empties the folder at each start.
 * No plain page bytes go to another place on the disk.
 */
export type WorkFiles = {
  /** Gives the file path that native code opens. */
  path(name: string): string;
  read(name: string): Promise<Uint8Array>;
  /** Removes the file, if it exists. */
  remove(name: string): Promise<void>;
};
