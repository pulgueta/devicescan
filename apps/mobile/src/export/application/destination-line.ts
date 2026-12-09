import type { RouteRepository } from "./ports";

/** The line that shows before capture. The UI shows `emphasis` in bold after `lead`. */
export type DestinationLine = {
  lead: string;
  emphasis: string;
};

export async function getScanDestinationLine(routes: RouteRepository): Promise<DestinationLine> {
  const route = await routes.findDefault();

  return route === null
    ? { lead: "Stays on", emphasis: "this phone" }
    : { lead: "Goes to", emphasis: `your ${route.fullName}` };
}
