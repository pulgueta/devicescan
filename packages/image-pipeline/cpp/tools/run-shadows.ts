import { basename, resolve } from "node:path";

import { readAnnotations } from "../../../test-set/src/annotations";

// The parent marked the paper background by eye on 2026-12-16.
const real = new Map([
  ["PXL_20250802_180249681", "paper"],
  ["PXL_20251016_111255927", "paper"],
  ["PXL_20251018_141300711", "paper"],
  ["PXL_20251019_082254399", "paper"],
  ["PXL_20251014_125938388", "no-paper"],
]);

const photos = await readAnnotations("../test-set/annotations.json");
if (photos.length !== 100 || photos.filter((p) => p.categories.includes("shadow")).length !== 5) {
  throw new Error("The shadow check needs 100 photos and 5 shadow labels.");
}

const command = [resolve("build/shadows")];
for (const { path, corners, categories } of photos) {
  const name = basename(path).replace(/\..*$/, "");
  const mark = real.get(name);
  if (categories.includes("shadow") !== (mark !== undefined)) {
    throw new Error(`Check the paper mark for ${path}.`);
  }
  command.push(
    resolve("../test-set", path),
    ...corners.flat().map(String),
    categories.join(","),
    mark ?? "-",
  );
}

const child = Bun.spawn(command, { stdout: "inherit", stderr: "inherit" });
process.exitCode = await child.exited;
