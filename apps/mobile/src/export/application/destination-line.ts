import type { RouteRepository } from "./ports";

/** The line that shows before capture. The UI shows `emphasis` in bold after `lead`. */
export type DestinationLine = {
  lead: string;
  emphasis: string;
};

export async function getScanDestinationLine(
  routes: Pick<RouteRepository, "findDefault">,
): Promise<DestinationLine | undefined> {
  // If the library did not open, do not make a statement about the destination.
  const route = await routes.findDefault().catch(() => undefined);
  if (route === undefined) return undefined;

  return route === null
    ? { lead: "Stays on", emphasis: "this phone" }
    : { lead: "Goes to", emphasis: `your ${route.fullName}` };
}
