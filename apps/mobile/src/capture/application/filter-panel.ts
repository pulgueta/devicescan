import type { PageFilter } from "@/library/domain/page";

export const FILTERS = [
  { id: "auto", label: "Auto" },
  { id: "colour", label: "Colour" },
  { id: "greyscale", label: "Greyscale" },
  { id: "black-and-white", label: "Black and white" },
  { id: "original", label: "Original" },
  { id: "whiteboard", label: "Whiteboard" },
  { id: "faded-text", label: "Faded text" },
] as const satisfies readonly { id: PageFilter; label: string }[];

export type FilterSettings = { filter: PageFilter; intensity: number; removeShadows: boolean };

export function startIntensity(filter: PageFilter) {
  return filter === "black-and-white" ? 0.5 : 1;
}

export function hasSlider(filter: PageFilter) {
  return filter !== "original";
}

export function shadowSwitch(filter: PageFilter) {
  return {
    visible: filter !== "original",
    label: "Remove shadows",
    description: "Changes only this page.",
  };
}

export function sliderLabel(filter: PageFilter) {
  return filter === "black-and-white" ? "Threshold" : "Intensity";
}

export function valueText(intensity: number) {
  return `${Math.round(intensity * 100)} %`;
}

export function stepIntensity(intensity: number, action: "increment" | "decrement") {
  const percent = Math.round(intensity * 100) + (action === "increment" ? 10 : -10);
  return Math.max(0, Math.min(100, percent)) / 100;
}

export function autoNote(filter: PageFilter, choice: string | undefined) {
  if (filter !== "auto") return null;
  if (choice === "colour") return "Auto uses Colour for this page.";
  if (choice === "greyscale") return "Auto uses Greyscale for this page.";
  return null;
}

export function previewQueue<T>(
  render: (settings: FilterSettings) => Promise<T>,
  show: (result: T) => void,
  fail: () => void,
) {
  let next: FilterSettings | null = null;
  let active: Promise<void> | undefined;
  let closed = false;
  const isCurrent = () => !closed && next === null;

  async function run() {
    while (next) {
      const settings = next;
      next = null;
      try {
        // oxlint-disable-next-line no-await-in-loop -- Only one render can read the base at a time.
        const result = await render(settings);
        if (isCurrent()) show(result);
      } catch {
        if (isCurrent()) fail();
      }
    }
    active = undefined;
  }

  return {
    request(settings: FilterSettings) {
      if (closed) return undefined;
      // Replace the request that waits. A new request also makes the active result obsolete.
      next = settings;
      active ??= run();
      return active;
    },
    close() {
      closed = true;
      next = null;
      return active;
    },
  };
}
