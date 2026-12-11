import type {
  CameraDevice,
  CapturePhotoCallbacks,
  CapturePhotoSettings,
  PhotoFile,
  PhotoOutputOptions,
} from "react-native-vision-camera";

import type { PhotoCamera } from "../application/ports";

/**
 * The options of the photo output of react-native-vision-camera.
 * - 12 megapixels in 4:3 (portrait). It is the size of the main camera of most phones. A larger
 *   photo costs time and memory, and the pipeline reduces a photo of more than 16 megapixels.
 *   The camera can give a different size; then it keeps the aspect ratio.
 * - JPEG: the pipeline reads only JPEG and PNG files. The default format of iOS is HEIC.
 * - Quality 0.95: the encrypted original keeps almost all details, at a lower file size than 1.
 * - The priority is the quality, not the speed: a page stands still.
 */
export const PHOTO_OUTPUT_OPTIONS = {
  targetResolution: { width: 3024, height: 4032 },
  containerFormat: "jpeg",
  quality: 0.95,
  qualityPrioritization: "quality",
} as const satisfies PhotoOutputOptions;

/**
 * The settings of each capture. The flash does not fire: the torch switch of the screen controls the
 * light. No location goes into the photo.
 */
export const CAPTURE_SETTINGS = { flashMode: "off" } as const satisfies CapturePhotoSettings;

type DeviceLike = Pick<CameraDevice, "id" | "type" | "position"> & {
  readonly physicalDevices: readonly Pick<CameraDevice, "type">[];
};

/**
 * Chooses the main back camera (owner requirement F34: the main lens, not the ultra-wide lens).
 * - First choice: the default back camera of the platform, `getDefaultCamera("back")` of the device
 *   factory. iOS: the back wide-angle camera (`.builtInWideAngleCamera`,
 *   `AVCaptureDevice+defaultFor.swift`). Android: the CameraX default back camera
 *   (`CameraSelector.DEFAULT_BACK_CAMERA`, `ProcessCameraProvider+getDefaultCamera.kt`), which is the
 *   logical main camera on a phone with more than one back camera.
 * - Fallback: on Android, `getDefaultCamera` gives nothing for each error, not only when there is no
 *   back camera. Then the back camera with the most points in `devices` is chosen: one point for
 *   each wide-angle lens, no point for a lens of an unknown type, one point less for each other
 *   lens. On Android, each physical lens of a logical camera has the type `unknown`
 *   (`CameraInfo+deviceType.kt`). Thus the logical main camera does not lose against a separate
 *   ultra-wide or telephoto camera. A virtual camera of iOS (for example "triple") can change to the
 *   ultra-wide lens at a short distance, thus it gets fewer points than the wide-angle camera.
 * Gives `undefined` when the device has no back camera.
 */
export function chooseMainBackCamera<Device extends DeviceLike>(
  defaultBack: Device | undefined,
  devices: readonly Device[],
): Device | undefined {
  if (defaultBack !== undefined) return defaultBack;
  const lensPoints = (type: Device["type"]) => {
    if (type === "wide-angle") return 1;
    return type === "unknown" ? 0 : -1;
  };
  // A single camera can list itself as its only physical lens. Its own type tells more.
  const points = (device: Device) => {
    const lenses = device.physicalDevices.length > 1 ? device.physicalDevices : [device];
    return lenses.reduce((sum, lens) => sum + lensPoints(lens.type), 0);
  };
  let best: Device | undefined;
  for (const device of devices) {
    if (device.position !== "back") continue;
    if (best === undefined || points(device) > points(best)) best = device;
  }
  return best;
}

type Deps = {
  /** The photo output of the camera session (`CameraPhotoOutput`). */
  photoOutput: {
    capturePhotoToFile(
      settings: CapturePhotoSettings,
      callbacks: CapturePhotoCallbacks,
    ): Promise<Pick<PhotoFile, "filePath">>;
  };
  /**
   * Moves the temporary file of the camera (a file system path) into the work folder with the name.
   * When the move fails, it removes the file.
   */
  moveIn: (path: string, name: string) => Promise<void>;
  newId: () => string;
};

/**
 * The camera port on the photo output of react-native-vision-camera. The library writes each photo
 * to a temporary file (iOS: `tmp/<UUID>.jpeg`; Android: `cache/VisionCamera_<number>.jpg`). The
 * adapter moves it into the work folder at once, which the app empties at each start.
 */
export function visionPhotoCamera({ photoOutput, moveIn, newId }: Deps): PhotoCamera {
  return {
    takePhoto: async () => {
      const photo = await photoOutput.capturePhotoToFile(CAPTURE_SETTINGS, {});
      const name = `${newId()}-photo`;
      await moveIn(photo.filePath, name);
      return name;
    },
  };
}
