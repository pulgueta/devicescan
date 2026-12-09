# Attribution: FairScan dataset

This folder is NOT under the MIT licence of the repository. The photos in this folder, the corner annotations of these photos in `packages/test-set/annotations.json` and the categories of these photos in `packages/test-set/labels.json` are under the licence CC BY-NC-SA 4.0. `LICENSE` in this folder is the full licence text.

The photos never go into the app. The app does not depend on the `test-set` package.

## Source

- Work: FairScan dataset, release v2.1 (published 2026-02-25).
- Author: Pierre-Yves Nicolas (GitHub: pynicolas).
- Source: https://github.com/pynicolas/fairscan-dataset
- Release file: https://github.com/pynicolas/fairscan-dataset/releases/download/v2.1/fairscan-dataset-v2.1.zip
- Licence: Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0), https://creativecommons.org/licenses/by-nc-sa/4.0/

## Changes that we made

- Selection: we use 100 of the 835 photos. The rule is in `packages/test-set/README.md`. All 100 photos come from the validation split (`val`) of the dataset.
- Photos: we did not change the photo files. They are copies of the files in the release (the dataset gives them with a long edge of 1024 pixels).
- Corners: we changed the quadrilaterals of the dataset (`val/quads`, normalized coordinates) to pixels, rounded them to 0.01 pixel, and put the corners in the order top-left, top-right, bottom-right, bottom-left.
- Check: we compared each quadrilateral with the mask of the page in the dataset (`val/masks`). We did not use the 5 photos where the quadrilateral and the mask agree less (IoU below 0.95).
- Categories: the dataset has no labels for the type of document or the light. We added categories (`plain`, `shadow`, `book`, `receipt`, `low-light`, `other`) by inspection of each photo on 2026-12-09. They are in `packages/test-set/labels.json` and in `annotations.json`. The dataset author did not make these labels.
- We do not include the masks.

The corner annotations and the categories are an adaptation of the dataset. Thus they have the same licence, CC BY-NC-SA 4.0.

`packages/test-set/scripts/import-fairscan.ts` does these changes again from the release file.
