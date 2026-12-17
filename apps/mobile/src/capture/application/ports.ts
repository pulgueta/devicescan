import type { FrameOutline } from "../domain/frame-outline";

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

/**
 * Finds the page in one live camera frame (F01). It runs on the frame thread of the camera, as a
 * worklet, and returns when the detection is complete. It does not keep the frame. It writes no file
 * and no log. It throws when the frame cannot be read. `Frame` is the frame type of the camera
 * library: the application code does not read it.
 */
export type FrameOutlineDetector<Frame> = (frame: Frame) => FrameOutline;

/** Use the volume keys for capture. Call the returned function to restore the volume controls. */
export type CaptureButtons = {
  listen(press: () => void): () => void;
};
