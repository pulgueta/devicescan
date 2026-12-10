/**
 * The system backup of the folders of the app. The library must not go into a system backup: the
 * database key stays on this device, thus a restored library does not open.
 */
export type BackupExclusion = {
  /**
   * Makes the folder when it is not there, then excludes it and all files in it from the system
   * backup. Fails when the system does not accept it.
   */
  exclude(folder: string): Promise<void>;
  /**
   * Reads back the setting of the folder from the system. `"not-applicable"` when the system has
   * no backup setting for each folder (Android: the app config turns off the system backup).
   */
  isExcluded(folder: string): Promise<boolean | "not-applicable">;
};
