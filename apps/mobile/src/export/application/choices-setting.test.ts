import { expect, test } from "bun:test";

import type { SettingStore } from "@/shared/application/settings";

import type { ExportChoices } from "../domain/options";
import { readExportChoices, writeExportChoices } from "./choices-setting";

const defaults = {
  format: "pdf",
  pageSize: "fit",
  size: { kind: "quality", quality: "medium" },
} as const;

function memoryStore(values: Record<string, string> = {}): SettingStore {
  return {
    read: async (key) => values[key] ?? null,
    write: async (key, value) => {
      values[key] = value;
    },
  };
}

for (const raw of [
  "{",
  "null",
  "{}",
  JSON.stringify({ ...defaults, size: null }),
  JSON.stringify({ ...defaults, format: "gif" }),
  JSON.stringify({ ...defaults, pageSize: "a3" }),
  JSON.stringify({ ...defaults, size: { kind: "quality", quality: "smallest" } }),
  JSON.stringify({ ...defaults, size: { kind: "target", megabytes: 0 } }),
]) {
  test("use PDF, Fit and Medium for an invalid setting: " + raw, async () => {
    expect(await readExportChoices(memoryStore({ "export.choices": raw }))).toEqual(defaults);
  });
}

test("a missing setting or a store failure gives PDF, Fit and Medium", async () => {
  expect(await readExportChoices(memoryStore())).toEqual(defaults);
  expect(
    await readExportChoices({
      read: async () => {
        throw new Error("The store did not open.");
      },
    }),
  ).toEqual(defaults);
});

for (const choices of [
  { format: "png", pageSize: "a4", size: { kind: "target", megabytes: 0.1 } },
  { format: "jpeg", pageSize: "letter", size: { kind: "quality", quality: "high" } },
] as const) {
  test("one setting keeps all three choices for " + choices.format, async () => {
    const values: Record<string, string> = {};
    await writeExportChoices(memoryStore(values), choices);
    expect(values).toEqual({ "export.choices": JSON.stringify(choices) });
    expect(await readExportChoices(memoryStore(values))).toEqual(choices);
  });
}

test("invalid choices do not replace the last setting", async () => {
  const values = { "export.choices": "old" };
  const choices: ExportChoices = { ...defaults, size: { kind: "target", megabytes: Infinity } };
  const result = await writeExportChoices(memoryStore(values), choices).then(
    () => "no error",
    String,
  );
  expect(result).toContain("not valid");
  expect(values["export.choices"]).toBe("old");
});
