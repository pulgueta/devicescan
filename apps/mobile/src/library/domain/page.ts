/** The filters of F03 and F36. `original` keeps the unprocessed pixels. */
export type PageFilter =
  | "auto"
  | "colour"
  | "greyscale"
  | "black-and-white"
  | "original"
  | "whiteboard"
  | "faded-text";

/** A point in pixels of the original photo. */
export type PagePoint = { x: number; y: number };

/** The four corners of the page in the original photo. */
export type CropQuad = {
  topLeft: PagePoint;
  topRight: PagePoint;
  bottomRight: PagePoint;
  bottomLeft: PagePoint;
};

/**
 * One page of a document. The order of the pages in a document is the order in the PDF. The app
 * makes the page file again from the original photo when the crop or the filter changes (F35).
 */
export type Page = {
  id: string;
  /** Only a page from a PDF has this mark. A photo can also use Original. */
  isPdf?: true;
  /** The name of the encrypted file of the processed page. */
  imageFile: string;
  /** The name of the encrypted file of the original photo. `null` after the user deletes originals. */
  originalFile: string | null;
  filter: PageFilter;
  /** The intensity of the filter, from 0 to 1 (F36). */
  filterIntensity: number;
  /** `false` when the user turned off shadow removal for this page (F29). */
  removeShadows: boolean;
  cropQuad: CropQuad;
  /**
   * `true` when the outline detector found no page in the photo. Then `cropQuad` is the full photo,
   * and the user must set the crop by hand (T9). The field is not there when the detector found the
   * page, or when the user set the crop.
   */
  noOutlineFound?: true;
  /** Clockwise rotation in degrees. */
  rotation: 0 | 90 | 180 | 270;
  /** The size of the processed page in pixels. */
  width: number;
  height: number;
};

/** Use these settings for a PDF page, also after a crop or a turn. */
export const PDF_PAGE_SETTINGS = {
  isPdf: true,
  filter: "original",
  filterIntensity: 1,
  removeShadows: false,
} as const satisfies Pick<Page, "isPdf" | "filter" | "filterIntensity" | "removeShadows">;

/** New photos use Auto at full intensity with shadow removal off (Q35). */
export const NEW_PAGE_SETTINGS = {
  filter: "auto",
  filterIntensity: 1,
  removeShadows: false,
  rotation: 0,
} as const satisfies Pick<Page, "filter" | "filterIntensity" | "removeShadows" | "rotation">;
