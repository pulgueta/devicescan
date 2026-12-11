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

/** The torch is off when the scan screen opens. */
export const TORCH_AT_START = false;

/**
 * What changes the torch: `toggle` is the torch switch. `camera-stopped`: the camera stopped.
 * `screen-hidden`: the scan screen lost the focus or the app went to the background.
 */
export type TorchEvent = "toggle" | "camera-stopped" | "screen-hidden";

/**
 * Gives the next torch state. The torch goes off when the camera stops or the screen is hidden. Thus
 * the torch does not come on again by itself when the person comes back to the screen.
 */
export function nextTorch(isOn: boolean, event: TorchEvent): boolean {
  return event === "toggle" ? !isOn : false;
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
