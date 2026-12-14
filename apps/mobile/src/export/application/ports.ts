import type { Route } from "../domain/route";

export type RouteRepository = {
  list(): Promise<Route[]>;
  /** The route that a new scan goes to. `null` when a new scan stays on the phone. */
  findDefault(): Promise<Route | null>;
};

/** Plain output files in one temporary folder. A name has no path. */
export type ExportFolder = {
  /** Remove all output files and prepare the folder for a new export. */
  clear(): Promise<void>;
  /** Give the file path for the native writer. */
  path(name: string): string;
  /** Move a plain JPEG from the work folder without a new encode. */
  moveIn(path: string, name: string): Promise<void>;
};
