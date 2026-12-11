/** The photo picker of the system. It needs no permission. */
export type PhotoPicker = {
  /**
   * Lets the person pick one photo. Gives the name of a plain copy of the photo in the work folder
   * (see `WorkFiles`), or `null` when the person cancels. The caller removes the copy.
   */
  pickPhoto(): Promise<string | null>;
};

/** The camera of the phone. The scan screen asks for the camera permission before it uses it. */
export type PhotoCamera = {
  /**
   * Takes one photo of about 12 megapixels. The adapter asks for this size for speed. The camera
   * can give a different size, and the pipeline makes a photo of more than 16 megapixels smaller
   * (`kWorkingPixels` in `packages/image-pipeline/cpp/core/photo.hpp`). Gives the name of the plain
   * photo file in the work folder (see `WorkFiles`). The caller removes the file. When a step fails,
   * no plain file of the photo stays in the work folder.
   */
  takePhoto(): Promise<string>;
};
