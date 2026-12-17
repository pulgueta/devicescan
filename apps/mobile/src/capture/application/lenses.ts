import type { SettingStore } from "@/shared/application/settings";

type Camera = { id: string; position: string; type: string; isVirtualDevice: boolean };
export type Lens = { id: string; name: string };

/** Give each special name to only one camera. Keep the device order for all other cameras. */
export function listLenses(cameras: readonly Camera[], mainId: string | undefined): Lens[] {
  const main = cameras.find((camera) => camera.id === mainId && camera.position === "back");
  if (!main) return [];
  const lenses = [{ id: main.id, name: "Main" }];
  const rest = cameras.filter(
    (camera) => camera.position === "back" && camera.id !== main.id && !camera.isVirtualDevice,
  );
  for (const [type, name] of [
    ["ultra-wide-angle", "Ultra wide"],
    ["telephoto", "Telephoto"],
  ] as const) {
    if (main.type === type) continue;
    const camera = rest.find((item) => item.type === type);
    if (!camera) continue;
    lenses.push({ id: camera.id, name });
    rest.splice(rest.indexOf(camera), 1);
  }
  return lenses.concat(rest.map(({ id }, index) => ({ id, name: `Back camera ${index + 2}` })));
}

export function chooseLens(lenses: readonly Lens[], keptId: string | null): Lens | undefined {
  return lenses.find(({ id }) => id === keptId) ?? lenses[0];
}

const LENS_KEY = "capture.lastLens";

export async function readLens(store: Pick<SettingStore, "read">): Promise<string | null> {
  try {
    return await store.read(LENS_KEY);
  } catch {
    return null;
  }
}

export function writeLens(store: SettingStore, id: string): Promise<void> {
  return store.write(LENS_KEY, id);
}
