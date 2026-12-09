import type { Route } from "../domain/route";

export type RouteRepository = {
  list(): Promise<Route[]>;
  /** The route that a new scan goes to. `null` when a new scan stays on the phone. */
  findDefault(): Promise<Route | null>;
};
