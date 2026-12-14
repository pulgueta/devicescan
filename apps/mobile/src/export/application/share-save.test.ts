import { expect, test } from "bun:test";

import type { ExportResult } from "./document-files";
import { freeFileName, saveDocument, shareDocument } from "./share-save";

const pdf = { format: "pdf", pageSize: "fit", size: { kind: "quality", quality: "high" } } as const;
const png = { ...pdf, format: "png" } as const;
const tooLarge = { kind: "too-large", targetBytes: 1, smallestBytes: 2 } as const;

function done(...names: string[]): ExportResult {
  return {
    kind: "done",
    files: names.map((name) => ({ name, path: "/cache/" + name, bytes: 1 })),
    step: "high",
    totalBytes: names.length,
  };
}

function setup(result: ExportResult = done("a.pdf")) {
  const calls: string[] = [];
  const deps = {
    exportDocument: async (id: string) => {
      calls.push("export " + id);
      return result;
    },
    isOpen: () => true,
    exportFolder: {
      clear: async () => {
        calls.push("clear");
      },
    },
    shareSheet: {
      share: async (path: string, type: string) => {
        calls.push(`share ${path} ${type}`);
      },
    },
    recordShare: async (id: string) => {
      calls.push("shared " + id);
    },
    recordSave: async (id: string) => {
      calls.push("saved " + id);
    },
    settings: {
      read: async (key: string) => {
        calls.push("read " + key);
        return "old";
      },
      write: async (key: string, value: string) => {
        calls.push(`write ${key} ${value}`);
      },
    },
    folderPicker: {
      pick: async (initial: string | null): Promise<string | null> => {
        calls.push("pick " + initial);
        return "new";
      },
    },
    folderFiles: {
      save: async (uri: string, path: string, name: string, type: string) => {
        calls.push(`copy ${uri} ${path} ${name} ${type}`);
        return "new " + name;
      },
      remove: async (uri: string, name: string) => {
        calls.push(`remove ${uri} ${name}`);
      },
    },
  };
  return { calls, deps };
}

test("record the share only after the sheet closes, then clear the folder", async () => {
  const { calls, deps } = setup();
  await shareDocument(deps, "scan", pdf);
  expect(calls).toEqual([
    "export scan",
    "share /cache/a.pdf application/pdf",
    "shared scan",
    "clear",
  ]);
});

for (const run of [shareDocument, saveDocument]) {
  test(run.name + " stops before the system sheet if the file is too large", async () => {
    const { calls, deps } = setup(tooLarge);
    expect(await run(deps, "scan", pdf)).toEqual(tooLarge);
    expect(calls).toEqual(["export scan"]);
  });

  test(run.name + " clears the files if the screen closed during the export", async () => {
    const { calls, deps } = setup();
    deps.isOpen = () => false;
    expect(await run(deps, "scan", pdf)).toEqual({ kind: "cancelled" });
    expect(calls).toEqual(["export scan", "clear"]);
  });
}

test("a share sheet failure clears the folder without an event", async () => {
  const { calls, deps } = setup();
  deps.shareSheet.share = async () => {
    throw new Error("No sheet");
  };
  expect(await shareDocument(deps, "scan", pdf).catch(String)).toContain("No sheet");
  expect(calls).toEqual(["export scan", "clear"]);
});

test("do not give two files to the share sheet", async () => {
  const { calls, deps } = setup(done("a.png", "b.png"));
  expect(await shareDocument(deps, "scan", png).catch(String)).toContain("one file");
  expect(calls).toEqual(["export scan", "clear"]);
});

test("a cancelled picker does not change the last folder or write an event", async () => {
  const { calls, deps } = setup();
  deps.folderPicker.pick = async (initial) => {
    calls.push("pick " + initial);
    return null;
  };
  expect(await saveDocument(deps, "scan", pdf)).toEqual({ kind: "cancelled" });
  expect(calls).toEqual(["export scan", "read export.lastFolder", "pick old", "clear"]);
});

test("save each file in order, keep the new folder and write one event", async () => {
  const { calls, deps } = setup(done("a.png", "b.png"));
  expect(await saveDocument(deps, "scan", png)).toEqual({ kind: "saved", count: 2 });
  expect(calls).toEqual([
    "export scan",
    "read export.lastFolder",
    "pick old",
    "copy new /cache/a.png a.png image/png",
    "copy new /cache/b.png b.png image/png",
    "write export.lastFolder new",
    "saved scan",
    "clear",
  ]);
});

test("a failed copy removes only the files of this save by their final names", async () => {
  const { calls, deps } = setup(done("a.png", "b.png", "c.png", "d.png"));
  const copy = deps.folderFiles.save;
  deps.folderFiles.save = async (...args) => {
    if (args[2] === "c.png") throw new Error("Full");
    return copy(...args);
  };
  deps.folderFiles.remove = async (uri, name) => {
    calls.push(`remove ${uri} ${name}`);
    if (name === "new a.png") throw new Error("Cannot remove");
  };
  expect(await saveDocument(deps, "scan", png).catch(String)).toContain("Full");
  expect(calls).toEqual([
    "export scan",
    "read export.lastFolder",
    "pick old",
    "copy new /cache/a.png a.png image/png",
    "copy new /cache/b.png b.png image/png",
    "remove new new a.png",
    "remove new new b.png",
    "clear",
  ]);
});

test("check the screen again after the setting read", async () => {
  const { calls, deps } = setup();
  deps.settings.read = async () => {
    deps.isOpen = () => false;
    return "old";
  };
  expect(await saveDocument(deps, "scan", pdf)).toEqual({ kind: "cancelled" });
  expect(calls).toEqual(["export scan", "clear"]);
});

test("put the first free number before the last extension", () => {
  const taken = new Set<string>();
  const exists = (name: string) => taken.has(name);
  expect(freeFileName("a.pdf", exists)).toBe("a.pdf");
  taken.add("a.pdf");
  expect(freeFileName("a.pdf", exists)).toBe("a (2).pdf");
  taken.add("a (2).pdf");
  expect(freeFileName("a.pdf", exists)).toBe("a (3).pdf");
  taken.add("Scan");
  expect(freeFileName("Scan", exists)).toBe("Scan (2)");
  taken.add("Scan 9.12.pdf");
  expect(freeFileName("Scan 9.12.pdf", exists)).toBe("Scan 9.12 (2).pdf");
});
