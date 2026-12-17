import { expect, test } from "bun:test";

import { sizeText } from "@/shared/application/size-text";

import type { ExportChoices } from "./document-files";
import {
  choicesFrom,
  choicesForFiles,
  fieldsFrom,
  pageSizesFor,
  resultLines,
  shareHint,
  savedMessage,
} from "./sheet-text";

const saved: ExportChoices = {
  format: "pdf",
  pageSize: "letter",
  size: { kind: "quality", quality: "medium" },
};

test("open the sheet with the saved quality or target", () => {
  expect(fieldsFrom(saved)).toEqual({
    format: "pdf",
    pageSize: "letter",
    size: "medium",
    target: "",
  });
  const target = { ...saved, size: { kind: "target", megabytes: 2.5 } } as const;
  expect(fieldsFrom(target).target).toBe("2.5");
  expect(choicesFrom(fieldsFrom(target))).toEqual(target);
});

test("accept a point or a comma and include both limits", () => {
  for (const [target, megabytes] of [
    ["1.5", 1.5],
    ["1,5", 1.5],
    ["0.1", 0.1],
    ["100", 100],
  ] as const) {
    expect(choicesFrom({ ...fieldsFrom(saved), size: "target", target })).toEqual({
      ...saved,
      size: { kind: "target", megabytes },
    });
  }
});

test("an invalid target stops an export only when the target field is visible", () => {
  for (const target of ["0.09", "100.1", "", "abc", "1.2.3", "1,2.3", "1e1", "0x10"]) {
    const fields = { ...fieldsFrom(saved), target };
    expect(choicesFrom({ ...fields, size: "target" })).toBeNull();
    expect(choicesFrom(fields)).toEqual(saved);
  }
});

test("show the page sizes only for PDF and keep the PDF setting for the next export", () => {
  expect(pageSizesFor("pdf")?.map(({ label }) => label)).toEqual(["Fit to image", "A4", "Letter"]);
  expect(choicesForFiles(saved)).toEqual(saved);
  for (const format of ["jpeg", "png"] as const) {
    const image = { ...saved, format };
    expect(pageSizesFor(format)).toBeNull();
    expect(choicesForFiles(image).pageSize).toBe("fit");
    expect(choicesFrom(fieldsFrom(image))?.pageSize).toBe("letter");
  }
});

test("show decimal MB to the nearest tenth, except below 0.1 MB", () => {
  expect(sizeText(0)).toBe("Less than 0.1 MB");
  expect(sizeText(99_999)).toBe("Less than 0.1 MB");
  expect(sizeText(100_000)).toBe("0.1 MB");
  expect(sizeText(1_250_000)).toBe("1.3 MB");
  expect(sizeText(1_240_000)).toBe("1.2 MB");
  expect(sizeText(1_150_000)).toBe("1.2 MB");
});

test("keep the typed target with a point and round the smallest size up", () => {
  expect(
    resultLines({ kind: "too-large", targetBytes: 1_200_000, smallestBytes: 1_210_000 }, "1,20"),
  ).toEqual({
    title: "The file is too large",
    detail: "The file cannot be 1.20 MB or less. The smallest file is 1.3 MB.",
  });
});

test("show the file name for one file and the total size for more files", () => {
  const file = { name: "Scan - 1.jpg", bytes: 500_000, path: "/cache/1" };
  const result = { kind: "done", step: "high" } as const;
  expect(resultLines({ ...result, files: [file], totalBytes: file.bytes }, "")).toEqual({
    title: "The file is ready.",
    detail: "Scan - 1.jpg, 0.5 MB",
  });
  expect(
    resultLines(
      {
        ...result,
        files: [file, { ...file, name: "Scan - 2.jpg", path: "/cache/2" }],
        totalBytes: 1_000_000,
      },
      "",
    ),
  ).toEqual({
    title: "The 2 files are ready.",
    detail: "1.0 MB in total",
  });
});

test("only more than one image prevents a share", () => {
  expect(shareHint("pdf", 1)).toBeNull();
  expect(shareHint("pdf", 10)).toBeNull();
  for (const format of ["jpeg", "png"] as const) {
    expect(shareHint(format, 1)).toBeNull();
    expect(shareHint(format, 2)).toBe("To share more than one image, save them to a folder.");
  }
});

test("announce the number of saved files in the correct form", () => {
  expect(savedMessage(1)).toBe("The file is saved.");
  expect(savedMessage(2)).toBe("The files are saved.");
});
