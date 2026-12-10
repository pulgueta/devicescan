# test-set

A public set of document photos with marked corners, and the check that measures the edge accuracy of a page detector (F41).

The app does not depend on this package. Metro does not bundle the photos.

## Licence

The code in `src` and `scripts` is under the MIT licence of the repository.

The photos in `photos/fairscan`, their corner annotations in `annotations.json` and their categories in `labels.json` are NOT under the MIT licence. They come from the FairScan dataset and are under the licence CC BY-NC-SA 4.0. The corner annotations and the categories are an adaptation of the dataset, thus they have the same licence. Refer to `photos/fairscan/ATTRIBUTION.md` and `photos/fairscan/LICENSE`.

## Contents

```
annotations.json              The photos, their categories and their marked corners.
labels.json                   Our categories for the FairScan photos. The import script reads them.
photos/fairscan/              100 photos from the FairScan dataset v2.1, with LICENSE and ATTRIBUTION.md.
src/quad.ts                   The IoU of two quadrilaterals.
src/accuracy.ts               The figure of the set and of each category.
src/annotations.ts            Reads and validates annotations.json and a predictions file.
src/detector.ts               Reads the output of a detector program and counts the photos with no outline and the wrong outlines.
src/run-accuracy.ts           The command `bun run accuracy`.
scripts/import-fairscan.ts    Makes the FairScan part of the set again from the release file.
```

## Annotation format

`annotations.json` is a list of photos. Each photo has these fields:

| Field        | Value                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `path`       | The photo file, relative to this package.                                                            |
| `categories` | A list of one or more categories. Refer to "Categories" below.                                       |
| `width`      | The image width in pixels.                                                                           |
| `height`     | The image height in pixels.                                                                          |
| `corners`    | Four pairs `[x, y]` in pixels: top-left, top-right, bottom-right, bottom-left. The y axis goes down. |
| `source`     | The name of the source.                                                                              |

The corners must be a convex quadrilateral. They go clockwise on the screen, and the first corner is the corner with the smallest x + y. This is the same order as `Quad` in `packages/image-pipeline`. The reader gives a clear error for a wrong shape, a missing photo file, a corner outside the image, or corners that are not in this order.

The pixel coordinates are for the stored pixels of the JPEG file. The photos have no EXIF orientation tag.

## Categories

The categories come from the product spec (F41). A photo has one or more of these values:

| Category    | Use it when                                                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `plain`     | The document is one flat sheet or card of paper (letter, printed page, form, flyer, card), not bound, not a receipt.                      |
| `book`      | The document is a page or two pages of a bound book, magazine or notebook (a spine, a curved page or the edge of other pages is visible). |
| `receipt`   | The document is a till receipt or a ticket on narrow paper.                                                                               |
| `shadow`    | A clear cast shadow (of a hand, a phone, a person or an object) falls on the document area. Soft, even light does not count.              |
| `low-light` | The scene is clearly dark or under-exposed. A dark document on a bright background does not count.                                        |
| `other`     | No category above applies, for example a screen, a box or a folded map.                                                                   |

Rules:

- `plain`, `book` and `receipt` are document types. `shadow` and `low-light` are conditions. A photo gets one document type when one applies, and each condition that applies. A photo with a condition but no clear document type gets only the condition.
- A photo can have more than one category, for example `["book", "shadow"]`. The list has no duplicates.
- `other` is permitted only as the single entry.
- The reader gives a clear error for an empty list, a duplicate, an unknown value, or `other` together with a different value.

The mean for a category uses each photo that has that category, thus one photo can count in two categories. The figure for the set counts each photo one time.

We labelled the FairScan photos by inspection on 2026-12-09. The dataset author did not make these labels. When we were not sure, we used the more careful label. The owner examines the list.

To change a label:

1. Change the entry of the photo in `labels.json`.
2. Make the same change to the `categories` field of the photo in `annotations.json`. A test makes sure that the two files agree. Or, when you have the extracted dataset, run the import script again (refer to "FairScan photos").
3. Run `bun run test` and `bun run accuracy`.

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

From the repository root, `bun run accuracy` builds the classic edge detector of `packages/image-pipeline` (`cpp/core/detect.cpp`) with the C++ compiler of the system, and runs it on each photo:

```sh
bun run accuracy
bun run accuracy --minimum 43.6
```

To give the corners from a file, or to get the baseline, run the check in this package:

```sh
bun run --cwd packages/test-set accuracy
bun run --cwd packages/test-set accuracy --predictions predictions.json
```

- `--detector <program>`: runs the program one time with the path of each photo as an argument, in the folder of `annotations.json`. For each photo, the program writes one line `{"path": "<path>", "corners": [[x, y], [x, y], [x, y], [x, y]] | null, "ms": <time>}`, or `{"path": "<path>", "error": "<text>"}`. The corners are in the upright photo, in the order top left, top right, bottom right, bottom left. `null` means "no outline". `ms` is the time to decode the photo and find the outline. A line for each photo is necessary, and no other line.
- `--predictions <file>`: a JSON object that maps each photo path to four corners `[x, y]` or `null`. The file must have a value for each photo and no other path. Do not give it with `--detector`.
- Without `--detector` and `--predictions`, a baseline detector gives the full image frame for each photo.
- `--minimum <percent>`: the exit code is 1 when the figure for the set is lower than this value. The release process gives the figure of the last release. A release does not ship when the figure is lower.

The output has one line for each category in a fixed order (`plain`, `shadow`, `book`, `receipt`, `low-light`, `other`), one line for the set, and a last line `ACCURACY <json>` for machines. With `--detector`, more lines come before the last line: the photos with no outline, the wrong outlines (an outline with an IoU below 0.9), the "app figure", the median and maximum time, and a line `OUTLINES <json>`. The app figure is the figure when the app uses the full photo for each photo with no outline, as the import does. The normal figure counts a photo with no outline as IoU 0. A category with 0 photos shows `0 photos` and no percentage. The `ACCURACY` line has only the categories that have photos. The exit code is 0 when the run is complete, and 1 for an incorrect annotation file, an incorrect predictions file, an incorrect option, or a figure below `--minimum`.

The baseline figure is 39.5%.

The figures of the classic edge detector (M1), on a Mac host:

| Measure                                                           | Value                                             |
| ----------------------------------------------------------------- | ------------------------------------------------- |
| Figure for the set (no outline is IoU 0)                          | 43.6%                                             |
| Photos with no outline                                            | 54 (54.0%)                                        |
| Wrong outlines (found, IoU below 0.9)                             | 3 (3.0%)                                          |
| App figure (full photo when there is no outline)                  | 64.3%                                             |
| Time for one photo (decode of the 1024-pixel photo and detection) | median 9 to 11 ms, maximum 17 to 31 ms (two runs) |

The detector refuses an outline when it is not sure, because a wrong outline is worse than no outline. Thus many photos have no outline, mostly in the categories `book`, `shadow` and `receipt`.

## FairScan photos

The FairScan dataset v2.1 has 835 photos (655 in `train`, 180 in `val`), JPEG files with a long edge of 1024 pixels, and a 1-bit PNG mask of the page for each photo. It also has a quadrilateral file (`quads/<name>.txt`: 8 normalized coordinates) for 633 photos. The dataset scripts make each quadrilateral from the page outline, and the dataset instructions say to examine and adjust each quadrilateral by hand.

Selection rule:

1. Use the validation split (`val`) only. The dataset is for the training (`train`) and the evaluation (`val`) of the FairScan model, and it keeps the photos of one document in one split.
2. Use the photos with a quadrilateral file: 117 photos.
3. Compare each quadrilateral with the mask of the page (IoU of the pixels; a pixel is in the quadrilateral when its center is). Leave out the photos with a mask IoU below 0.95. There, a quadrilateral is not a good model of the page, for example a folded receipt or a curved book page. This removes 5 photos. The lowest mask IoU is 0.933 and the median is 0.989.
4. Sort the 112 photos that stay by file name, and take 100 at equal intervals (index ⌊i × 112 / 100⌋ for i = 0 to 99).

The dataset has no labels for the type of document or the light, and the file names do not tell them. The import script takes the categories from `labels.json` (our labels, refer to "Categories"). A photo without an entry in `labels.json` gets `other`. The script stops with an error when `labels.json` names a photo that is not in the set.

The categories at this time (one photo can count in two lines):

| Category    | Photos |
| ----------- | -----: |
| `plain`     |     78 |
| `shadow`    |      5 |
| `book`      |     16 |
| `receipt`   |      5 |
| `low-light` |      1 |
| `other`     |      1 |

To make the FairScan part again, download and extract the release file, then run:

```sh
bun scripts/import-fairscan.ts <folder of the extracted fairscan-dataset>
bun run format
```

The import keeps the categories, because it reads them from `labels.json`.

The script reads only data files. It does not run code from the dataset. It decodes the masks with its own PNG decoder (`node:zlib`) and needs no other package.

Limits of the method:

- The script does not make corners from a mask. It uses the quadrilaterals of the dataset, and the mask is only a check. The 63 photos in `val` without a quadrilateral file are not in the set.
- The mask check finds a page that is not a quadrilateral. It does not find a quadrilateral that is wrong in the same way as the mask.

## Add a photo

1. Put the photo in a folder under `photos/` with its licence. Do not add a photo without a licence that permits it.
2. Add an entry to `annotations.json` with the corners in pixels, in the order above.
3. Give the categories that the photo shows (refer to "Categories"). When no category applies, use `["other"]`.
4. Run `bun run test` and `bun run accuracy`. A change to the set changes the figure. Give the new figure in the release notes.

Keep the set at 100 photos or fewer, and the photos at approximately 40 MB or less.
