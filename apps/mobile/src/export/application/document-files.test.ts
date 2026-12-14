import { describe, expect, test } from "bun:test";

import type { ImagePipeline } from "@/imaging/application/ports";

import type { ExportChoices } from "../domain/options";
import { exportDocument } from "./document-files";
import type { ExportDeps } from "./document-files";

const high: ExportChoices = {
  format: "pdf",
  pageSize: "letter",
  size: { kind: "quality", quality: "high" },
};
const medium: ExportChoices = { ...high, size: { kind: "quality", quality: "medium" } };
const target: ExportChoices = { ...high, size: { kind: "target", megabytes: 0.1 } };
const pages = [
  { imageFile: "z", originalFile: "photo-z", width: 3000, height: 4000 },
  { imageFile: "a", originalFile: "photo-a", width: 4000, height: 3000 },
];

function fakes() {
  const calls: string[] = [];
  const work = new Set<string>();
  const output = new Set(["export/old.pdf"]);
  const encodes: Parameters<ImagePipeline["exportPage"]>[] = [];
  const pdfs: Parameters<ImagePipeline["writePdf"]>[] = [];
  const deps: ExportDeps = {
    documents: {
      findById: async (id) => (id === "doc" ? { title: "Scan: A" } : null),
      pagesOf: async (id) => (id === "doc" ? pages : []),
    },
    newId: () => "job",
    pageFiles: {
      read: async (name) => {
        if (name !== "z" && name !== "a") throw new Error("Not a saved page: " + name);
        calls.push("read " + name);
        return new Uint8Array(name === "z" ? 60000 : 70000);
      },
    },
    workFiles: {
      path: (name) => "work/" + name,
      write: async (name, bytes) => {
        calls.push("write " + bytes.length);
        work.add("work/" + name);
      },
      remove: async (name) => {
        work.delete("work/" + name);
      },
    },
    exportFolder: {
      path: (name) => "export/" + name,
      clear: async () => {
        calls.push("clear");
        output.clear();
      },
      moveIn: async (path, name) => {
        expect(work.delete(path)).toBe(true);
        output.add("export/" + name);
      },
    },
    pipeline: {
      exportPage: async (...args) => {
        const [input, path, width, height, , quality] = args;
        expect(work.has(input)).toBe(true);
        calls.push("encode");
        encodes.push(args);
        if (path.startsWith("work/")) work.add(path);
        else output.add(path);
        return { width, height, bytes: quality === 75 ? 50000 : 40000 };
      },
      writePdf: async (...args) => {
        const [inputs, , path] = args;
        for (const { jpegPath } of inputs) expect(work.has(jpegPath)).toBe(true);
        calls.push("pdf");
        pdfs.push(args);
        output.add(path);
        return 120000;
      },
    },
  };
  return { deps, calls, work, output, encodes, pdfs };
}

const failure = (promise: Promise<unknown>) => promise.then(() => "no error", String);

describe("exportDocument", () => {
  test("High puts the saved JPEG files in the PDF in page order with no new encode", async () => {
    const { deps, calls, work, output, pdfs } = fakes();
    expect(await exportDocument(deps, "doc", high)).toEqual({
      kind: "done",
      step: "high",
      totalBytes: 120000,
      files: [{ name: "Scan- A.pdf", path: "export/Scan- A.pdf", bytes: 120000 }],
    });
    expect(calls).toEqual(["clear", "read z", "write 60000", "read a", "write 70000", "pdf"]);
    expect(pdfs).toEqual([
      [
        [
          { jpegPath: "work/job-1.jpg", widthPt: 612, heightPt: 792 },
          { jpegPath: "work/job-2.jpg", widthPt: 792, heightPt: 612 },
        ],
        "Scan: A",
        "export/Scan- A.pdf",
      ],
    ]);
    expect([...output]).toEqual(["export/Scan- A.pdf"]);
    expect(work.size).toBe(0);
  });

  test("Medium fits each page at 200 dpi and writes one PDF with the title", async () => {
    const { deps, work, encodes, pdfs } = fakes();
    await exportDocument(deps, "doc", medium);
    expect(encodes).toEqual([
      ["work/job-1.jpg", "work/job-1-pdf.jpg", 1650, 2200, "jpeg", 75],
      ["work/job-2.jpg", "work/job-2-pdf.jpg", 2200, 1650, "jpeg", 75],
    ]);
    expect(pdfs).toEqual([
      [
        [
          { jpegPath: "work/job-1-pdf.jpg", widthPt: 612, heightPt: 792 },
          { jpegPath: "work/job-2-pdf.jpg", widthPt: 792, heightPt: 612 },
        ],
        "Scan: A",
        "export/Scan- A.pdf",
      ],
    ]);
    expect(work.size).toBe(0);
  });

  test("High JPEG moves one plain copy for each page", async () => {
    const { deps, work, output, encodes } = fakes();
    expect(await exportDocument(deps, "doc", { ...high, format: "jpeg" })).toEqual({
      kind: "done",
      step: "high",
      totalBytes: 130000,
      files: [
        { name: "Scan- A - 1.jpg", path: "export/Scan- A - 1.jpg", bytes: 60000 },
        { name: "Scan- A - 2.jpg", path: "export/Scan- A - 2.jpg", bytes: 70000 },
      ],
    });
    expect([...output]).toEqual(["export/Scan- A - 1.jpg", "export/Scan- A - 2.jpg"]);
    expect(encodes).toHaveLength(0);
    expect(work.size).toBe(0);
  });

  test("High PNG converts each page at the saved size", async () => {
    const { deps, work, encodes, output } = fakes();
    const result = await exportDocument(deps, "doc", { ...high, format: "png" });
    expect(result).toMatchObject({
      kind: "done",
      files: [
        { name: "Scan- A - 1.png", path: "export/Scan- A - 1.png" },
        { name: "Scan- A - 2.png", path: "export/Scan- A - 2.png" },
      ],
    });
    expect(encodes.map((args) => args.slice(1, 5))).toEqual([
      ["export/Scan- A - 1.png", 3000, 4000, "png"],
      ["export/Scan- A - 2.png", 4000, 3000, "png"],
    ]);
    expect(output.size).toBe(2);
    expect(work.size).toBe(0);
  });

  for (const format of ["pdf", "jpeg", "png"] as const) {
    test("a failure on page two removes work files and output files for " + format, async () => {
      const { deps, work, output, encodes } = fakes();
      const encode = deps.pipeline.exportPage;
      deps.pipeline.exportPage = async (...args) => {
        const result = await encode(...args);
        if (encodes.length === 2) throw new Error("No space.");
        return result;
      };
      expect(await failure(exportDocument(deps, "doc", { ...medium, format }))).toContain(
        "No space.",
      );
      expect(work.size).toBe(0);
      expect(output.size).toBe(0);
    });
  }

  test("a PDF write failure removes the PDF and its inputs", async () => {
    const { deps, work, output } = fakes();
    deps.pipeline.writePdf = async (_, __, path) => {
      output.add(path);
      throw new Error("No space.");
    };
    expect(await failure(exportDocument(deps, "doc", high))).toContain("No space.");
    expect(work.size).toBe(0);
    expect(output.size).toBe(0);
  });

  test("the target applies to the sum and stops at the first step that fits exactly", async () => {
    const { deps, work, calls, output, encodes } = fakes();
    const result = await exportDocument(deps, "doc", { ...target, format: "jpeg" });
    expect(result).toMatchObject({ kind: "done", step: "medium", totalBytes: 100000 });
    expect(calls.filter((call) => call === "clear")).toHaveLength(2);
    expect(encodes.map((args) => args[5])).toEqual([75, 75]);
    expect(output.size).toBe(2);
    expect(work.size).toBe(0);
  });

  test("when no PDF fits, the last step uses 100 dpi and leaves no files", async () => {
    const { deps, work, output, encodes, pdfs } = fakes();
    expect(await exportDocument(deps, "doc", target)).toEqual({
      kind: "too-large",
      targetBytes: 100000,
      smallestBytes: 120000,
    });
    expect(pdfs).toHaveLength(4);
    expect(encodes.map((args) => args[5])).toEqual([75, 75, 60, 60, 40, 40]);
    expect(encodes.at(-1)?.slice(2, 4)).toEqual([1100, 825]);
    expect(work.size).toBe(0);
    expect(output.size).toBe(0);
  });

  test("a target below the file size does not round up to the next byte", async () => {
    const { deps } = fakes();
    expect(
      await exportDocument(deps, "doc", {
        ...target,
        size: { kind: "target", megabytes: 0.1199999 },
      }),
    ).toEqual({ kind: "too-large", targetBytes: 119999, smallestBytes: 120000 });
  });

  test("a missing document or a document with no saved pages cannot be exported", async () => {
    const { deps, calls } = fakes();
    expect(await failure(exportDocument(deps, "draft", high))).toContain("not saved");
    deps.documents.pagesOf = async () => [];
    expect(await failure(exportDocument(deps, "doc", high))).toContain("no saved pages");
    expect(calls.some((call) => call.startsWith("read"))).toBe(false);
  });
});
