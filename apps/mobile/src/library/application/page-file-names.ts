/**
 * Gives the name of the thumbnail file of a page from the name of its image file. The schema has no
 * thumbnail column: the Library finds the thumbnail from `pages.image_file`. Thus a new version of a
 * page image needs a new thumbnail with the new name.
 */
export function thumbnailFileOf(imageFile: string) {
  return `${imageFile}.thumbnail`;
}

/**
 * Gives new names for the three page files of a new page. Page files are written one time, thus
 * each name comes from a new id.
 */
export function newPageFileNames(newId: () => string) {
  const imageFile = `page-${newId()}`;

  return {
    imageFile,
    originalFile: `original-${newId()}`,
    thumbnailFile: thumbnailFileOf(imageFile),
  };
}
