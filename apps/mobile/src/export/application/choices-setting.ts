import type { SettingStore } from "@/shared/application/settings";

import { DEFAULT_EXPORT_CHOICES, isExportChoices } from "../domain/options";
import type { ExportChoices } from "../domain/options";

const EXPORT_CHOICES_KEY = "export.choices";

export async function readExportChoices(store: Pick<SettingStore, "read">): Promise<ExportChoices> {
  try {
    const raw = await store.read(EXPORT_CHOICES_KEY);
    if (raw !== null) {
      const choices: unknown = JSON.parse(raw);
      if (isExportChoices(choices)) return choices;
    }
  } catch {
    // The store did not open or the value is not JSON.
  }
  return DEFAULT_EXPORT_CHOICES;
}

export async function writeExportChoices(
  store: SettingStore,
  choices: ExportChoices,
): Promise<void> {
  if (!isExportChoices(choices)) throw new Error("The export choices are not valid.");
  await store.write(EXPORT_CHOICES_KEY, JSON.stringify(choices));
}
