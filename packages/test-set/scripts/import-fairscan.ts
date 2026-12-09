/**
 * Makes the FairScan part of the test set again from an extracted release of the dataset.
 *
 *   bun scripts/import-fairscan.ts <folder of the extracted fairscan-dataset>
 *
 * The script uses the validation split (`val`). For each photo that has a quadrilateral file in
 * `val/quads`, it changes the normalized corners to pixels and puts them in the order top-left,
 * top-right, bottom-right, bottom-left. Then it compares the quadrilateral with the mask of the page
 * (`val/masks`). A photo with a mask IoU below 0.95 does not go into the set, because a
 * quadrilateral is not a good model of that page. From the photos that stay, sorted by file name,
 * it takes at most 100 at equal intervals. It copies these photos, writes `annotations.json` and
 * copies the licence of the dataset.
 *
 * The dataset has no categories. The script takes the categories of each photo from `labels.json`
 * (our labels). A photo without an entry gets the category `other`.
 *
 * The script reads only data files. It does not run code from the dataset.
 */
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { inflateSync } from "node:zlib";

import { readLabels } from "../src/annotations";
import type { Category, Photo } from "../src/annotations";
import type { Point, Quad } from "../src/quad";

const release = "v2.1";
const source = `FairScan dataset ${release}, val`;
const maximumPhotos = 100;
const minimumMaskIou = 0.95;
const packageFolder = join(import.meta.dir, "..");
const photoFolder = "photos/fairscan";

/** Reads the width and the height from the start-of-frame segment of a JPEG file. */
function jpegSize(data: Buffer): { width: number; height: number } {
  let offset = 2;
  while (offset + 9 < data.length) {
    const marker = data[offset + 1] ?? 0;
    const isStartOfFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isStartOfFrame) {
      return { height: data.readUInt16BE(offset + 5), width: data.readUInt16BE(offset + 7) };
    }
    offset += 2 + data.readUInt16BE(offset + 2);
  }
  throw new Error("The JPEG file has no start-of-frame segment.");
}

/** Decodes a PNG file with 1 bit for each pixel, gray scale, no interlace. Gives 1 for the page. */
function decodeMask(data: Buffer): { width: number; height: number; pixels: Uint8Array } {
  let offset = 8;
  let width = 0;
  let height = 0;
  const compressed: Buffer[] = [];
  while (offset < data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.toString("latin1", offset + 4, offset + 8);
    const body = data.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 1 || body[9] !== 0 || body[12] !== 0) {
        throw new Error("The mask must be a 1-bit gray scale PNG file without interlace.");
      }
    } else if (type === "IDAT") {
      compressed.push(body);
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(compressed));
  const stride = Math.ceil(width / 8);
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const value = raw[y * (stride + 1) + 1 + i] ?? 0;
      const left = i > 0 ? (rows[y * stride + i - 1] ?? 0) : 0;
      const up = y > 0 ? (rows[(y - 1) * stride + i] ?? 0) : 0;
      const upLeft = i > 0 && y > 0 ? (rows[(y - 1) * stride + i - 1] ?? 0) : 0;
      let predictor = 0;
      if (filter === 1) {
        predictor = left;
      } else if (filter === 2) {
        predictor = up;
      } else if (filter === 3) {
        predictor = (left + up) >> 1;
      } else if (filter === 4) {
        const estimate = left + up - upLeft;
        const toLeft = Math.abs(estimate - left);
        const toUp = Math.abs(estimate - up);
        const toUpLeft = Math.abs(estimate - upLeft);
        predictor = toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
      }
      rows[y * stride + i] = (value + predictor) & 0xff;
    }
  }
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      pixels[y * width + x] = ((rows[y * stride + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
    }
  }
  return { width, height, pixels };
}

/** Puts four corners clockwise on the screen and starts at the corner with the smallest x + y. */
function orderCorners(points: Point[]): Quad {
  const centerX = points.reduce((sum, [x]) => sum + x, 0) / points.length;
  const centerY = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
  const angle = ([x, y]: Point) => Math.atan2(y - centerY, x - centerX);
  const clockwise = [...points].sort((a, b) => angle(a) - angle(b));
  const sums = clockwise.map(([x, y]) => x + y);
  const start = sums.indexOf(Math.min(...sums));
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => clockwise[(start + i) % 4]);
  if (!a || !b || !c || !d) {
    throw new Error("A quadrilateral must have 4 corners.");
  }
  return [a, b, c, d];
}

/** The IoU of the mask and the quadrilateral. A pixel is in the quadrilateral when its center is. */
function maskIou(mask: ReturnType<typeof decodeMask>, quad: Quad): number {
  let both = 0;
  let maskOnly = 0;
  let quadOnly = 0;
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const inQuad = quad.every(([ax, ay], i) => {
        const [bx, by] = quad[(i + 1) % 4] ?? quad[0];
        return (bx - ax) * (py - ay) - (by - ay) * (px - ax) >= 0;
      });
      const inMask = mask.pixels[y * mask.width + x] === 1;
      if (inQuad && inMask) {
        both++;
      } else if (inMask) {
        maskOnly++;
      } else if (inQuad) {
        quadOnly++;
      }
    }
  }
  return both / (both + maskOnly + quadOnly);
}

const dataset = process.argv[2] ?? "";
if (dataset === "") {
  console.error("Usage: bun scripts/import-fairscan.ts <folder of the extracted fairscan-dataset>");
  process.exit(1);
}

const labels = await readLabels(join(packageFolder, "labels.json"));

const names = (await readdir(join(dataset, "val/quads")))
  .filter((file) => file.endsWith(".txt"))
  .map((file) => basename(file, ".txt"))
  .sort();

/** Reads the photo size, the corners and the mask of one photo, and compares the corners with the mask. */
async function measure(name: string): Promise<{ photo: Photo; maskIou: number }> {
  const [jpeg, png, text] = await Promise.all([
    readFile(join(dataset, "val/images", `${name}.jpg`)),
    readFile(join(dataset, "val/masks", `${name}.png`)),
    readFile(join(dataset, "val/quads", `${name}.txt`), "utf8"),
  ]);
  const size = jpegSize(jpeg);
  const mask = decodeMask(png);
  if (mask.width !== size.width || mask.height !== size.height) {
    throw new Error(`${name}: the mask and the photo have different sizes.`);
  }
  const numbers = text.trim().split(/\s+/).map(Number);
  if (numbers.length !== 8 || numbers.some((n) => !Number.isFinite(n))) {
    throw new Error(`${name}: the quadrilateral file must have 8 numbers.`);
  }
  const points = [0, 1, 2, 3].map((i): Point => {
    const x = Math.min(Math.max((numbers[2 * i] ?? 0) * size.width, 0), size.width);
    const y = Math.min(Math.max((numbers[2 * i + 1] ?? 0) * size.height, 0), size.height);
    return [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
  });
  const corners = orderCorners(points);
  const path = `${photoFolder}/${name}.jpg`;
  const categories: Category[] = labels.get(path) ?? ["other"];
  return {
    photo: {
      path,
      categories,
      width: size.width,
      height: size.height,
      corners,
      source,
    },
    maskIou: maskIou(mask, corners),
  };
}

const measured = await Promise.all(names.map(measure));
for (const entry of measured) {
  console.log(`${entry.photo.path}  mask IoU ${entry.maskIou.toFixed(3)}`);
}
const left = measured.filter((entry) => entry.maskIou < minimumMaskIou);
const kept = measured
  .filter((entry) => entry.maskIou >= minimumMaskIou)
  .map((entry) => entry.photo);

const count = Math.min(maximumPhotos, kept.length);
const photos = Array.from(
  { length: count },
  (_, i) => kept[Math.floor((i * kept.length) / count)],
).filter((photo) => photo !== undefined);

const unknownLabel = [...labels.keys()].find(
  (path) => !photos.some((photo) => photo.path === path),
);
if (unknownLabel !== undefined) {
  console.error(`labels.json: "${unknownLabel}" is not a photo of the set.`);
  process.exit(1);
}

await mkdir(join(packageFolder, photoFolder), { recursive: true });
await Promise.all([
  ...photos.map((photo) =>
    copyFile(join(dataset, "val/images", basename(photo.path)), join(packageFolder, photo.path)),
  ),
  copyFile(join(dataset, "LICENSE"), join(packageFolder, photoFolder, "LICENSE")),
]);

const lines = photos.map((photo) => `  ${JSON.stringify(photo)}`);
await writeFile(join(packageFolder, "annotations.json"), `[\n${lines.join(",\n")}\n]\n`);

const sortedIous = measured.map((entry) => entry.maskIou).sort((a, b) => a - b);
const median = sortedIous[Math.floor(sortedIous.length / 2)] ?? 0;
console.log(`Photos with a quadrilateral file in val: ${names.length}`);
console.log(`Mask IoU: lowest ${(sortedIous[0] ?? 0).toFixed(3)}, median ${median.toFixed(3)}`);
console.log(`Photos with a mask IoU below ${minimumMaskIou} (left out): ${left.length}`);
for (const entry of left) {
  console.log(`  ${entry.photo.path}  mask IoU ${entry.maskIou.toFixed(3)}`);
}
console.log(`Photos in the set: ${photos.length}`);
