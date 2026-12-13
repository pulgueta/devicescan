/**
 * The settings of the person (the table `settings` of the app database): one text value for each
 * key. A feature owns its keys and the meaning of their values.
 */
export type SettingStore = {
  /** Gives the value of `key`, or `null` when it has no value. */
  read(key: string): Promise<string | null>;
  /** Keeps `value` for `key`. It replaces an earlier value. */
  write(key: string, value: string): Promise<void>;
};
