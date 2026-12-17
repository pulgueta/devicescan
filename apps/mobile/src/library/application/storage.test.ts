import { expect, test } from "bun:test";

import { deleteDocument, deleteOriginals, originalsSpace } from "./storage";

const failure = (job: Promise<unknown>) => job.then(() => "no error", String);

test("Add the sizes of saved originals only. A missing file adds zero bytes.", async () => {
  const files = new Map([
    ["one", 120],
    ["two", 37],
    ["unused", 300],
  ]);
  const documents = { savedOriginals: async () => ["one", "missing", "two"] };
  const pageFiles = { size: async (name: string) => files.get(name) ?? 0 };
  expect(await originalsSpace({ documents, pageFiles })).toBe(157);
});

test("Clear the names before file removal. Count only the files that the app removes.", async () => {
  const steps: string[] = [];
  const documents = {
    savedOriginals: async () => ["one", "two", "three"],
    clearSavedOriginals: async () => {
      steps.push("commit");
    },
  };
  const pageFiles = {
    size: async (name: string) => {
      steps.push("size " + name);
      return name === "two" ? 37 : 120;
    },
    remove: async (name: string) => {
      steps.push("remove " + name);
      if (name === "two") throw new Error("The file stays.");
    },
  };
  expect(await deleteOriginals({ documents, pageFiles })).toEqual({ bytes: 240 });
  expect(steps).toEqual([
    "size one",
    "size two",
    "size three",
    "commit",
    "remove one",
    "remove two",
    "remove three",
  ]);
});

test("If the transaction fails, keep all the original files.", async () => {
  const removed: string[] = [];
  const documents = {
    savedOriginals: async () => ["one"],
    clearSavedOriginals: async () => {
      throw new Error("No commit.");
    },
  };
  const pageFiles = {
    size: async () => 15,
    remove: async (name: string) => {
      removed.push(name);
    },
  };
  expect(await failure(deleteOriginals({ documents, pageFiles }))).toContain("No commit.");
  expect(removed).toEqual([]);
});

test("Delete the document first. If a file stays, remove the other files.", async () => {
  const steps: string[] = [];
  const documents = {
    deleteDocument: async (id: string) => {
      steps.push("commit " + id);
      return [
        { imageFile: "a", originalFile: "photo" },
        { imageFile: "b", originalFile: null },
      ];
    },
  };
  const pageFiles = {
    remove: (name: string) => {
      steps.push(name);
      if (name === "a") throw new Error("The file stays.");
      return Promise.resolve();
    },
  };
  await deleteDocument({ documents, pageFiles }, "letter");
  expect(steps).toEqual(["commit letter", "a", "photo", "a.thumbnail", "b", "b.thumbnail"]);
});

test("If the document delete fails, keep all its files.", async () => {
  const removed: string[] = [];
  const documents = {
    deleteDocument: async () => {
      throw new Error("No commit.");
    },
  };
  const pageFiles = {
    remove: async (name: string) => {
      removed.push(name);
    },
  };
  expect(await failure(deleteDocument({ documents, pageFiles }, "bill"))).toContain("No commit.");
  expect(removed).toEqual([]);
});
