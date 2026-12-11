import { describe, expect, test } from "bun:test";

import packageJson from "../../../package.json";
import {
  CAPTURE_SETTINGS,
  PHOTO_OUTPUT_OPTIONS,
  chooseMainBackCamera,
  visionPhotoCamera,
} from "./vision-photo-camera";

type Device = Parameters<typeof chooseMainBackCamera>[1][number];

const lens = (type: Device["type"]): Device["physicalDevices"][number] => ({ type });
const device = (
  id: string,
  type: Device["type"],
  physical: Device["type"][] = [],
  position: Device["position"] = "back",
): Device => ({ id, type, position, physicalDevices: physical.map(lens) });

describe("chooseMainBackCamera", () => {
  test("chooses the default back camera of the platform when it exists", () => {
    // Android: the CameraX default back camera is the logical main camera.
    const main = device("0", "triple", ["unknown", "unknown", "unknown"]);
    const devices = [device("2", "ultra-wide-angle"), main, device("3", "wide-angle")];

    expect(chooseMainBackCamera(main, devices)?.id).toBe("0");
  });

  // VisionCamera 5.2.5 on Android gives the type "unknown" to each physical lens of a logical
  // camera (CameraInfo+deviceType.kt), and the logical main camera has the type "dual" or "triple".
  for (const other of ["ultra-wide-angle", "telephoto"] as const) {
    test(`Android with no default camera: chooses the logical main camera, not a separate ${other} camera`, () => {
      const devices = [
        device("2", other),
        device("0", "triple", ["unknown", "unknown", "unknown"]),
        device("1", "wide-angle", [], "front"),
      ];

      expect(chooseMainBackCamera(undefined, devices)?.id).toBe("0");
    });

    test(`Android with no default camera: a ${other} camera that lists itself as its lens does not win`, () => {
      const devices = [
        device("2", other, ["unknown"]),
        device("0", "dual", ["unknown", "unknown"]),
      ];

      expect(chooseMainBackCamera(undefined, devices)?.id).toBe("0");
    });
  }

  test("with no default camera: chooses the back wide-angle lens, not a virtual camera that can change to the ultra-wide lens", () => {
    const devices = [
      device("triple", "triple", ["ultra-wide-angle", "wide-angle", "telephoto"]),
      device("ultra", "ultra-wide-angle"),
      device("front", "wide-angle", [], "front"),
      device("wide", "wide-angle"),
    ];

    expect(chooseMainBackCamera(undefined, devices)?.id).toBe("wide");
  });

  test("with no default camera: accepts a wide-angle lens that lists itself as its physical lens", () => {
    const devices = [device("dual", "dual-wide", ["ultra-wide-angle", "wide-angle"])];
    devices.push(device("wide", "wide-angle", ["wide-angle"]));

    expect(chooseMainBackCamera(undefined, devices)?.id).toBe("wide");
  });

  test("with no default camera: chooses the back camera with the wide-angle lens when no back camera has only that lens", () => {
    const devices = [
      device("ultra", "ultra-wide-angle"),
      device("dual", "dual-wide", ["ultra-wide-angle", "wide-angle"]),
    ];

    expect(chooseMainBackCamera(undefined, devices)?.id).toBe("dual");
  });

  test("with no default camera: chooses a back camera of an unknown type when it is the only back camera", () => {
    expect(chooseMainBackCamera(undefined, [device("other", "unknown")])?.id).toBe("other");
  });

  test("gives no camera when the device has no back camera", () => {
    const front = device("front", "wide-angle", [], "front");
    expect(chooseMainBackCamera(undefined, [front])).toBeUndefined();
    expect(chooseMainBackCamera(undefined, [])).toBeUndefined();
  });
});

describe("photo options", () => {
  test("takes a JPEG photo at 12 megapixels in 4:3, with the priority on quality", () => {
    // The pipeline reads only JPEG and PNG files. iOS gives HEIC with the "native" format.
    expect(PHOTO_OUTPUT_OPTIONS).toEqual({
      targetResolution: { width: 3024, height: 4032 },
      containerFormat: "jpeg",
      quality: 0.95,
      qualityPrioritization: "quality",
    });
  });

  test("captures with no flash and no location", () => {
    expect(CAPTURE_SETTINGS).toEqual({ flashMode: "off" });
    expect("location" in CAPTURE_SETTINGS).toBe(false);
  });

  test("the app has no code scanner and no ML Kit package", () => {
    // The code scanner of VisionCamera 5 is the separate package
    // react-native-vision-camera-barcode-scanner, which uses ML Kit (not free software).
    const names = Object.keys(packageJson.dependencies);
    expect(names.filter((name) => /barcode|mlkit|ml-kit|code-scanner/i.test(name))).toEqual([]);
  });
});

function fakes(options: { captureFails?: boolean } = {}) {
  const calls: unknown[][] = [];
  const camera = visionPhotoCamera({
    photoOutput: {
      capturePhotoToFile: async (settings, callbacks) => {
        calls.push(["capture", settings, callbacks]);
        if (options.captureFails) throw new Error("The capture failed.");
        return { filePath: "/tmp/AB12.jpeg" };
      },
    },
    moveIn: async (path, name) => {
      calls.push(["move", path, name]);
    },
    newId: () => "id1",
  });
  return { camera, calls };
}

describe("visionPhotoCamera", () => {
  test("captures with the capture settings and moves the file into the work folder", async () => {
    const { camera, calls } = fakes();

    expect(await camera.takePhoto()).toBe("id1-photo");
    expect(calls).toEqual([
      ["capture", CAPTURE_SETTINGS, {}],
      ["move", "/tmp/AB12.jpeg", "id1-photo"],
    ]);
  });

  test("gives the error and moves nothing when the capture fails", async () => {
    const { camera, calls } = fakes({ captureFails: true });

    expect(await camera.takePhoto().then(() => "no error", String)).toBe(
      "Error: The capture failed.",
    );
    expect(calls).toHaveLength(1);
  });
});
