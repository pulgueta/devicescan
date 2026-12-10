import type { BackupExclusion } from "@/shared/application/backup-exclusion";

type Deps<Library> = {
  /** Removes the files that a crash can leave. It must end before the first write. */
  cleanUp: () => Promise<void>;
  /** The folders that hold the library: the database folder and the page folder. */
  folders: readonly string[];
  backup: Pick<BackupExclusion, "exclude">;
  /** Opens the library database. */
  open: () => Promise<Library>;
};

/**
 * Opens the library in this order: the clean-up, the backup exclusion of each library folder, then
 * the database. A failure of a step stops the open. Thus the library never opens with files that
 * can go into a system backup.
 */
export async function openLibrary<Library>({
  cleanUp,
  folders,
  backup,
  open,
}: Deps<Library>): Promise<Library> {
  await cleanUp();
  for (const folder of folders) {
    // oxlint-disable-next-line no-await-in-loop -- One folder at a time: a failure stops the next step.
    await backup.exclude(folder);
  }
  return open();
}
