/** The photo picker of the system. It needs no permission. */
export type PhotoPicker = {
  /**
   * Lets the person pick one photo. Gives the name of a plain copy of the photo in the work folder
   * (see `WorkFiles`), or `null` when the person cancels. The caller removes the copy.
   */
  pickPhoto(): Promise<string | null>;
};
