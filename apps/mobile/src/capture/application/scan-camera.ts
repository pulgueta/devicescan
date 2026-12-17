/**
 * The camera permission of the app. `not-determined`: the app can ask now (on Android also after one
 * refusal). `restricted`: a rule of the phone (for example a parental control) blocks the camera.
 */
export type CameraPermission = "not-determined" | "authorized" | "denied" | "restricted";

/**
 * The result of the search for the back camera. `none`: the device has no back camera. `failed`: the
 * list of cameras did not load.
 */
export type CameraLookup = "loading" | "none" | "found" | "failed";

/**
 * What the scan screen shows in place of the camera image:
 * - `not-asked`: the app has no permission yet and can ask for it.
 * - `denied`: the person refused the permission. Only the system settings can give it now.
 * - `blocked`: a restriction of the phone blocks the camera.
 * - `starting`: the app looks for the back camera.
 * - `no-camera`: the device has no back camera (for example the iOS Simulator).
 * - `failed`: the camera stopped with an error, or the list of cameras did not load.
 * - `ready`: the camera image.
 */
export type ScanCameraState =
  | "not-asked"
  | "denied"
  | "blocked"
  | "starting"
  | "no-camera"
  | "failed"
  | "ready";

/**
 * Gives the state of the camera area of the scan screen. The permission comes first: on Android, the
 * list of cameras can be empty before the person gives the permission.
 */
export function scanCameraState({
  permission,
  camera,
  failed,
}: {
  permission: CameraPermission;
  camera: CameraLookup;
  /** The camera stopped with an error. */
  failed: boolean;
}): ScanCameraState {
  if (permission === "not-determined") return "not-asked";
  if (permission === "denied") return "denied";
  if (permission === "restricted") return "blocked";
  if (failed || camera === "failed") return "failed";
  if (camera === "loading") return "starting";
  return camera === "none" ? "no-camera" : "ready";
}

/**
 * Tells if the scan screen asks for the camera permission now: one time when the screen opens, only
 * when the app can ask. After that, the person asks with a button.
 */
export function shouldAskForCamera(permission: CameraPermission, askedOnThisScreen: boolean) {
  return permission === "not-determined" && !askedOnThisScreen;
}

export type Light = {
  mode: "Off" | "On" | "Auto";
  isOn: boolean;
  dark?: { startMs: number; lastMs: number };
};

export const LIGHT_AT_START: Light = { mode: "Off", isOn: false };

type LightEvent =
  | "cycle"
  | "camera-stopped"
  | "screen-hidden"
  | { timeMs: number; lightLevel: number | null };

// 0.2 is about 51 of 255. Automatic exposure makes a dim scene brighter.
// Check this limit on a physical phone at T18.
const DARK_LIMIT = 0.2;

/** Keep the choice across a camera stop, but start Auto again on the new camera. */
export function nextLight(light: Light, event: LightEvent): Light {
  "worklet";
  if (event === "screen-hidden") return LIGHT_AT_START;
  if (event === "cycle") {
    if (light.mode === "Off") return { mode: "On", isOn: true };
    if (light.mode === "On") return { mode: "Auto", isOn: false };
    return LIGHT_AT_START;
  }
  if (light.mode !== "Auto") return light;
  if (event === "camera-stopped") return { mode: "Auto", isOn: false };
  if (light.isOn) return light;

  const { timeMs, lightLevel } = event;
  if (lightLevel === null || !(lightLevel < DARK_LIMIT)) return { mode: "Auto", isOn: false };
  const { dark } = light;
  const startMs =
    !dark || timeMs < dark.lastMs || timeMs - dark.lastMs > 500 ? timeMs : dark.startMs;
  if (timeMs - startMs >= 1000) return { mode: "Auto", isOn: true };
  return { mode: "Auto", isOn: false, dark: { startMs, lastMs: timeMs } };
}

/**
 * The torch command for the camera. With no torch, the camera gets no command: on Android, a torch
 * command to a camera that has no flash unit is an error, and the camera view then reports a failure.
 */
export function torchModeFor({
  hasTorch,
  isOn,
}: {
  hasTorch: boolean;
  isOn: boolean;
}): "on" | "off" | undefined {
  if (!hasTorch) return undefined;
  return isOn ? "on" : "off";
}
