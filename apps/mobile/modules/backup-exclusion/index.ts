import { requireNativeModule } from "expo";

type BackupExclusionModule = {
  /** Makes the folder when it is not there, then sets `isExcludedFromBackup` on it. */
  excludeFolder(path: string): Promise<void>;
  /** Reads `isExcludedFromBackup` of the folder. Fails when the folder is not there. */
  isFolderExcluded(path: string): Promise<boolean>;
};

/**
 * The native module. It exists only on Apple platforms, thus call this function only on iOS. A
 * path is a plain path or a `file://` URI.
 */
export function backupExclusionModule(): BackupExclusionModule {
  return requireNativeModule<BackupExclusionModule>("BackupExclusion");
}
