import { describe, expect, test } from "bun:test";

import {
  LIGHT_AT_START,
  nextLight,
  scanCameraState,
  shouldAskForCamera,
  torchModeFor,
} from "./scan-camera";
import type { CameraLookup, CameraPermission } from "./scan-camera";

const state = (permission: CameraPermission, camera: CameraLookup = "found", failed = false) =>
  scanCameraState({ permission, camera, failed });

describe("scanCameraState", () => {
  test("shows the camera when the permission is given and the back camera is found", () => {
    expect(state("authorized")).toBe("ready");
  });

  test("waits for the list of cameras before it says that there is no camera", () => {
    expect(state("authorized", "loading")).toBe("starting");
  });

  test("tells the person that the device has no back camera", () => {
    expect(state("authorized", "none")).toBe("no-camera");
  });

  test("asks for the permission before it looks at the cameras", () => {
    // On Android, the list of cameras can be empty before the permission is given.
    expect(state("not-determined", "none")).toBe("not-asked");
    expect(state("not-determined", "loading")).toBe("not-asked");
  });

  test("tells the person to open the settings when the permission is refused", () => {
    expect(state("denied", "none")).toBe("denied");
  });

  test("tells the person that a restriction blocks the camera", () => {
    expect(state("restricted")).toBe("blocked");
  });

  test("shows the failure when the camera stops with an error", () => {
    expect(state("authorized", "found", true)).toBe("failed");
  });

  test("shows the failure, not the missing camera, when the list of cameras does not load", () => {
    expect(state("authorized", "failed")).toBe("failed");
  });

  test("does not show a failure of the list of cameras when the permission is refused", () => {
    expect(state("denied", "failed")).toBe("denied");
  });

  test("does not show a failure of an earlier camera when the permission is now refused", () => {
    expect(state("denied", "found", true)).toBe("denied");
  });
});

describe("shouldAskForCamera", () => {
  test("asks one time when the scan screen opens and the permission was not asked", () => {
    expect(shouldAskForCamera("not-determined", false)).toBe(true);
  });

  test("does not ask again on the same screen", () => {
    // On Android, the status stays "not-determined" after one refusal.
    expect(shouldAskForCamera("not-determined", true)).toBe(false);
  });

  test("does not ask when the person gave, refused or cannot give the permission", () => {
    for (const permission of ["authorized", "denied", "restricted"] as const) {
      expect(shouldAskForCamera(permission, false)).toBe(false);
    }
  });
});

const dark = (timeMs: number) => ({ timeMs, lightLevel: 0.19 });

describe("Light", () => {
  const on = nextLight(LIGHT_AT_START, "cycle");
  const auto = nextLight(on, "cycle");
  const run = (...times: number[]) => times.map(dark).reduce(nextLight, auto);

  test("starts off and cycles through On, Auto and Off", () => {
    expect(LIGHT_AT_START).toEqual({ mode: "Off", isOn: false });
    expect(on).toEqual({ mode: "On", isOn: true });
    expect(auto).toEqual({ mode: "Auto", isOn: false });
    expect(nextLight(auto, "cycle")).toEqual(LIGHT_AT_START);
    expect(nextLight(on, { timeMs: 0, lightLevel: 1 })).toEqual(on);
    expect(nextLight(LIGHT_AT_START, dark(5000))).toEqual(LIGHT_AT_START);
  });

  test("Auto needs one second of dark frames, with at most 500 ms between frames", () => {
    expect(run(10, 510, 1009).isOn).toBe(false);
    expect(run(10, 510, 1010).isOn).toBe(true);
    expect(run(10, 510, 1011).isOn).toBe(false);
    expect(run(10, 510, 1011, 1511, 2011).isOn).toBe(true);
  });

  test("a frame at or above the limit starts the wait again", () => {
    for (const lightLevel of [0.2, 1, null]) {
      const reset = nextLight(run(0, 500), { timeMs: 750, lightLevel });
      const later = nextLight(nextLight(reset, dark(800)), dark(1300));
      expect(later.isOn).toBe(false);
      expect(nextLight(later, dark(1800)).isOn).toBe(true);
    }
  });

  test("a camera clock that goes back starts the wait again", () => {
    expect(run(0, 500, 250, 750, 1000).isOn).toBe(false);
  });

  test("Auto stays on after a bright frame or a gap, until a change or a stop", () => {
    const lit = run(0, 500, 1000);
    expect(nextLight(lit, { timeMs: 5000, lightLevel: 1 }).isOn).toBe(true);
    expect(nextLight(lit, "cycle")).toEqual(LIGHT_AT_START);
    expect(nextLight(lit, "camera-stopped")).toEqual(auto);
    expect(nextLight(run(0, 500), "camera-stopped")).toEqual(auto);
  });

  test("a lens change keeps the choice but a hidden screen resets it", () => {
    for (const light of [LIGHT_AT_START, on, auto, run(0, 500, 1000)]) {
      expect(nextLight(light, "camera-stopped").mode).toBe(light.mode);
      expect(nextLight(light, "screen-hidden")).toEqual(LIGHT_AT_START);
    }
  });

  test("gives the camera no torch command when the device has no torch", () => {
    expect(torchModeFor({ hasTorch: false, isOn: false })).toBeUndefined();
    expect(torchModeFor({ hasTorch: false, isOn: true })).toBeUndefined();
  });

  test("gives the camera the light state when the device has a torch", () => {
    expect(torchModeFor({ hasTorch: true, isOn: false })).toBe("off");
    expect(torchModeFor({ hasTorch: true, isOn: true })).toBe("on");
  });
});
