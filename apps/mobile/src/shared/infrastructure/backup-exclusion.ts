import { backupExclusionModule } from "../../../modules/backup-exclusion";
import type { BackupExclusion } from "../application/backup-exclusion";

const isIos = () => process.env.EXPO_OS === "ios";

/**
 * iOS: sets and reads `isExcludedFromBackup` of a folder (local module `modules/backup-exclusion`).
 * Android has no setting for each folder: `android.allowBackup` is `false` in the app config. Thus
 * the exclusion does nothing on Android and the read gives "not-applicable".
 */
export const systemBackupExclusion: BackupExclusion = {
  exclude: async (folder) => {
    if (isIos()) await backupExclusionModule().excludeFolder(folder);
  },
  isExcluded: async (folder) =>
    isIos() ? backupExclusionModule().isFolderExcluded(folder) : "not-applicable",
};
