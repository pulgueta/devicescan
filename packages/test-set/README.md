# test-set

A public set of document photos with marked corners, and the check that measures the edge accuracy of a page detector (F41).

The app does not depend on this package. Metro does not bundle the photos.

## Licence

The code in `src` and `scripts` is under the MIT licence of the repository.

The photos in `photos/fairscan` and their corner annotations in `annotations.json` are NOT under the MIT licence. They come from the FairScan dataset and are under the licence CC BY-NC-SA 4.0. The corner annotations are an adaptation of the dataset, thus they have the same licence. Refer to `photos/fairscan/ATTRIBUTION.md` and `photos/fairscan/LICENSE`.

## Contents

```
annotations.json              The photos and their marked corners.
photos/fairscan/              100 photos from the FairScan dataset v2.1, with LICENSE and ATTRIBUTION.md.
src/quad.ts                   The IoU of two quadrilaterals.
src/accuracy.ts               The figure of the set and of each category.
src/annotations.ts            Reads and validates annotations.json and a predictions file.
src/run-accuracy.ts           The command `bun run accuracy`.
scripts/import-fairscan.ts    Makes the FairScan part of the set again from the release file.
```

## Annotation format

`annotations.json` is a list of photos. Each photo has these fields:

| Field      | Value                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| `path`     | The photo file, relative to this package.                                                            |
| `category` | `plain`, `shadow`, `book`, `receipt`, `low-light`, or `other` when the source gives no better label. |
| `width`    | The image width in pixels.                                                                           |
| `height`   | The image height in pixels.                                                                          |
| `corners`  | Four pairs `[x, y]` in pixels: top-left, top-right, bottom-right, bottom-left. The y axis goes down. |
| `source`   | The name of the source.                                                                              |

The corners must be a convex quadrilateral. They go clockwise on the screen, and the first corner is the corner with the smallest x + y. This is the same order as `Quad` in `packages/image-pipeline`. The reader gives a clear error for a wrong shape, a missing photo file, a corner outside the image, or corners that are not in this order.

The pixel coordinates are for the stored pixels of the JPEG file. The photos have no EXIF orientation tag.

## Measure

The figure for one photo is the intersection over union (IoU) of the detected quadrilateral D and the marked quadrilateral M:

```
IoU = area(D ∩ M) / (area(D) + area(M) − area(D ∩ M))
```

- The area is the shoelace area. The intersection is the exact polygon from Sutherland–Hodgman clipping. There is no pixel rasterization.
- The detected corners can start at any corner and go in the two directions.
- An absent detection (`null`) gives 0. A detection that is not a convex quadrilateral gives 0.

The figure for the set is the mean IoU of all photos, as a percentage with one decimal place. The check also gives the mean for each category and the count of photos with an IoU below 0.9.

## Run the check

From the repository root:

```sh
bun run accuracy
bun run accuracy --predictions predictions.json
bun run accuracy --minimum 39.5
```

- `--predictions <file>`: a JSON object that maps each photo path to four corners `[x, y]` or `null`. The file must have a value for each photo and no other path. Without this option, a baseline detector gives the full image frame for each photo. The edge detector comes in M1.
- `--minimum <percent>`: the exit code is 1 when the figure for the set is lower than this value. The release process gives the figure of the last release. A release does not ship when the figure is lower.

The output has one line for each category, one line for the set, and a last line `ACCURACY <json>` for machines. The exit code is 0 when the run is complete, and 1 for an incorrect annotation file, an incorrect predictions file, an incorrect option, or a figure below `--minimum`.

The baseline figure is 39.5%.

## FairScan photos

The FairScan dataset v2.1 has 835 photos (655 in `train`, 180 in `val`), JPEG files with a long edge of 1024 pixels, and a 1-bit PNG mask of the page for each photo. It also has a quadrilateral file (`quads/<name>.txt`: 8 normalized coordinates) for 633 photos. The dataset scripts make each quadrilateral from the page outline, and the dataset instructions say to examine and adjust each quadrilateral by hand.

Selection rule:

1. Use the validation split (`val`) only. The dataset is for the training (`train`) and the evaluation (`val`) of the FairScan model, and it keeps the photos of one document in one split.
2. Use the photos with a quadrilateral file: 117 photos.
3. Compare each quadrilateral with the mask of the page (IoU of the pixels; a pixel is in the quadrilateral when its center is). Leave out the photos with a mask IoU below 0.95. There, a quadrilateral is not a good model of the page, for example a folded receipt or a curved book page. This removes 5 photos. The lowest mask IoU is 0.933 and the median is 0.989.
4. Sort the 112 photos that stay by file name, and take 100 at equal intervals (index ⌊i × 112 / 100⌋ for i = 0 to 99).

The dataset has no labels for the type of document or the light, and the file names do not tell them. Thus all photos have the category `other`. The categories `plain`, `shadow`, `book`, `receipt` and `low-light` have no photo at this time.

To make the FairScan part again, download and extract the release file, then run:

```sh
bun scripts/import-fairscan.ts <folder of the extracted fairscan-dataset>
bun run format
```

The script reads only data files. It does not run code from the dataset. It decodes the masks with its own PNG decoder (`node:zlib`) and needs no other package.

Limits of the method:

- The script does not make corners from a mask. It uses the quadrilaterals of the dataset, and the mask is only a check. The 63 photos in `val` without a quadrilateral file are not in the set.
- The mask check finds a page that is not a quadrilateral. It does not find a quadrilateral that is wrong in the same way as the mask.

## Add a photo

1. Put the photo in a folder under `photos/` with its licence. Do not add a photo without a licence that permits it.
2. Add an entry to `annotations.json` with the corners in pixels, in the order above.
3. Use a spec category only when the photo shows it. Else use `other`.
4. Run `bun run test` and `bun run accuracy`. A change to the set changes the figure. Give the new figure in the release notes.

Keep the set at 100 photos or fewer, and the photos at approximately 40 MB or less.
