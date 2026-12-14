import type { SettingStore } from "@/shared/application/settings";

import type { ExportChoices, ExportFile, ExportResult } from "./document-files";
import type { ExportFolder, ExportMimeType, FolderFiles, FolderPicker, ShareSheet } from "./ports";

const LAST_FOLDER = "export.lastFolder";
const MIME = { pdf: "application/pdf", jpeg: "image/jpeg", png: "image/png" } as const;

export function freeFileName(name: string, exists: (name: string) => boolean): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  let candidate = name;
  for (let number = 2; exists(candidate); number++) {
    candidate = `${base} (${number})${extension}`;
  }
  return candidate;
}

type ExportJob = {
  exportDocument(id: string, choices: ExportChoices): Promise<ExportResult>;
  exportFolder: Pick<ExportFolder, "clear">;
  isOpen(): boolean;
};

type ShareDeps = ExportJob & {
  shareSheet: ShareSheet;
  recordShare(id: string): Promise<void>;
};

type SaveDeps = ExportJob & {
  settings: SettingStore;
  folderPicker: FolderPicker;
  folderFiles: FolderFiles;
  recordSave(id: string): Promise<void>;
};

const cancelled = { kind: "cancelled" } as const;

export async function shareDocument(deps: ShareDeps, id: string, choices: ExportChoices) {
  const result = await deps.exportDocument(id, choices);
  if (result.kind === "too-large") return result;

  try {
    if (!deps.isOpen()) return cancelled;
    const [file] = result.files;
    if (!file || result.files.length !== 1) throw new Error("Share needs one file.");
    await deps.shareSheet.share(file.path, MIME[choices.format]);
    await deps.recordShare(id);
    return { kind: "shared" } as const;
  } finally {
    await deps.exportFolder.clear();
  }
}

async function copyFiles(
  folder: FolderFiles,
  uri: string,
  files: ExportFile[],
  type: ExportMimeType,
) {
  const saved: string[] = [];
  try {
    for (const file of files) {
      // oxlint-disable-next-line no-await-in-loop -- Stop at the first failed copy.
      saved.push(await folder.save(uri, file.path, file.name, type));
    }
  } catch (error) {
    await Promise.allSettled(saved.map((name) => folder.remove(uri, name)));
    throw error;
  }
}

export async function saveDocument(deps: SaveDeps, id: string, choices: ExportChoices) {
  const result = await deps.exportDocument(id, choices);
  if (result.kind === "too-large") return result;

  try {
    if (!deps.isOpen()) return cancelled;
    const initial = await deps.settings.read(LAST_FOLDER);
    if (!deps.isOpen()) return cancelled;
    const uri = await deps.folderPicker.pick(initial);
    if (uri === null) return cancelled;

    await copyFiles(deps.folderFiles, uri, result.files, MIME[choices.format]);
    await deps.settings.write(LAST_FOLDER, uri);
    await deps.recordSave(id);
    return { kind: "saved", count: result.files.length } as const;
  } finally {
    await deps.exportFolder.clear();
  }
}
