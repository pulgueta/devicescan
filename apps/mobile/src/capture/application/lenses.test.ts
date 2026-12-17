import { expect, test } from "bun:test";

import { chooseLens, listLenses, readLens, writeLens } from "./lenses";

const back = (id: string, type = "unknown") => ({
  id,
  type,
  position: "back",
  isVirtualDevice: false,
});
const cameras = [
  back("a"),
  back("long", "telephoto"),
  back("main", "wide-angle"),
  back("wide", "ultra-wide-angle"),
  back("other", "telephoto"),
  { ...back("front"), position: "front" },
  { ...back("dual"), isVirtualDevice: true },
  back("b", "wide-angle"),
];

test("lists Main first, then one of each known type and the other back cameras in order", () => {
  expect(listLenses(cameras, "main")).toEqual([
    { id: "main", name: "Main" },
    { id: "wide", name: "Ultra wide" },
    { id: "long", name: "Telephoto" },
    { id: "a", name: "Back camera 2" },
    { id: "other", name: "Back camera 3" },
    { id: "b", name: "Back camera 4" },
  ]);
});

test("keeps a virtual back camera as Main even when it is the only back camera", () => {
  const virtual = { ...back("v"), isVirtualDevice: true };
  expect(listLenses([virtual, { ...back("f"), position: "front" }], "v")).toEqual([
    { id: "v", name: "Main" },
  ]);
  expect(listLenses([back("a"), virtual], "v")).toEqual([
    { id: "v", name: "Main" },
    { id: "a", name: "Back camera 2" },
  ]);
});

test("does not list a virtual camera that is not Main", () => {
  const virtual = { ...back("v", "telephoto"), isVirtualDevice: true };
  expect(listLenses([virtual, back("a")], "a")).toEqual([{ id: "a", name: "Main" }]);
});

test("lists no lenses without a matching main back camera", () => {
  expect(listLenses(cameras, "gone")).toEqual([]);
  expect(listLenses(cameras, undefined)).toEqual([]);
  expect(listLenses(cameras, "front")).toEqual([]);
  expect(chooseLens([], null)).toBeUndefined();
});

test("uses the kept id only when the camera is still in the list", () => {
  const lenses = listLenses(cameras, "main");
  expect(chooseLens(lenses, "long")?.id).toBe("long");
  expect(chooseLens(lenses, null)?.id).toBe("main");
  expect(chooseLens(lenses, "gone")?.id).toBe("main");
});

test("uses Main when the setting cannot be read", async () => {
  const id = await readLens({
    read: async () => {
      throw new Error("No library");
    },
  });
  expect(chooseLens(listLenses(cameras, "main"), id)?.id).toBe("main");
});

test("writes and reads the camera id at capture.lastLens", async () => {
  const data = new Map<string, string>();
  const store = {
    read: async (key: string) => data.get(key) ?? null,
    write: async (key: string, value: string) => {
      data.set(key, value);
    },
  };
  await writeLens(store, "long");
  expect(data.get("capture.lastLens")).toBe("long");
  expect(await readLens(store)).toBe("long");
});

test("a second camera of the same type as Main gets a number", () => {
  expect(listLenses([back("a", "telephoto"), back("b", "telephoto")], "a")).toEqual([
    { id: "a", name: "Main" },
    { id: "b", name: "Back camera 2" },
  ]);
});
