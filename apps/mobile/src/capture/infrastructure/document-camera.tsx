import { useEffect, useMemo, useState } from "react";
import { Linking, View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import {
  Camera,
  VisionCamera,
  useCameraPermission,
  useFrameOutput,
  useOrientation,
  usePhotoOutput,
} from "react-native-vision-camera";
import type {
  CameraDevice,
  CameraFrameOutput,
  CameraPhotoOutput,
  Frame,
} from "react-native-vision-camera";
import { createSynchronizable, scheduleOnRN } from "react-native-worklets";
import { withUniwind } from "uniwind";

import { chooseLens, listLenses } from "../application/lenses";
import type { Lens } from "../application/lenses";
import type { OutlineCheckResult } from "../application/outline-rate";
import type { FrameOutlineDetector } from "../application/ports";
import { nextLight, torchModeFor } from "../application/scan-camera";
import type { CameraLookup, CameraPermission, Light } from "../application/scan-camera";
import { rotationOf } from "../domain/frame-outline";
import type { FrameOutline } from "../domain/frame-outline";
import { FRAME_OUTPUT_OPTIONS } from "./frame-outline-detector";
import type { FrameLike } from "./frame-outline-detector";
import {
  PHOTO_OUTPUT_OPTIONS,
  chooseMainBackCamera,
  visionPhotoCamera,
} from "./vision-photo-camera";

// The camera view of react-native-vision-camera with `className`.
const StyledCamera = withUniwind(Camera);

/**
 * The camera permission. The status is read again when the app comes back to the foreground, for
 * example after the person changed it in the system settings.
 */
export function useCameraAccess(): {
  permission: CameraPermission;
  /** Shows the system prompt. Call it only when the permission is `not-determined`. */
  request: () => Promise<boolean>;
  /** Opens the settings of the app in the system settings. */
  openSettings: () => Promise<void>;
} {
  const { status, requestPermission } = useCameraPermission();
  return {
    permission: status,
    request: requestPermission,
    openSettings: () => Linking.openSettings(),
  };
}

type CameraList = {
  lookup: CameraLookup;
  devices: readonly CameraDevice[];
  lenses: Lens[];
};

/** Read the list after permission. On Android it can be empty before that. */
function useBackCamera(readLens: () => Promise<string | null>) {
  const [selectedId, selectLens] = useState<string | null>(null);
  const [result, setResult] = useState<CameraList>({ lookup: "loading", devices: [], lenses: [] });

  useEffect(() => {
    let isCurrent = true;
    let subscription: { remove(): void } | undefined;
    const load = async () => {
      try {
        const [factory, keptId] = await Promise.all([
          VisionCamera.createDeviceFactory(),
          readLens(),
        ]);
        if (!isCurrent) return;
        selectLens(keptId);
        const show = (devices: readonly CameraDevice[]) => {
          if (!isCurrent) return;
          const main = chooseMainBackCamera(factory.getDefaultCamera("back"), devices);
          const lenses = listLenses(devices, main?.id);
          setResult({ lookup: lenses.length ? "found" : "none", devices, lenses });
        };
        show(factory.cameraDevices);
        subscription = factory.addOnCameraDevicesChangedListener(show);
      } catch (error) {
        if (__DEV__) console.warn(`CAMERA devices did not load: ${String(error)}`);
        if (isCurrent) setResult({ lookup: "failed", devices: [], lenses: [] });
      }
    };
    void load();
    return () => {
      isCurrent = false;
      subscription?.remove();
    };
  }, [readLens]);

  const lens = chooseLens(result.lenses, selectedId);
  const device = result.devices.find((camera) => camera.id === lens?.id);
  return { lookup: result.lookup, device, lens, lenses: result.lenses, selectLens };
}

/**
 * The selected back camera and its photo output. `camera` takes a photo and moves it into the work
 * folder with `moveIn`.
 */
export function useDocumentCamera({
  readLens,
  moveIn,
  newId,
}: {
  readLens: () => Promise<string | null>;
  moveIn: (path: string, name: string) => Promise<void>;
  newId: () => string;
}) {
  const back = useBackCamera(readLens);
  const photoOutput = usePhotoOutput(PHOTO_OUTPUT_OPTIONS);
  const camera = useMemo(
    () => visionPhotoCamera({ photoOutput, moveIn, newId }),
    [photoOutput, moveIn, newId],
  );
  return { ...back, photoOutput, camera, hasTorch: back.device?.hasTorch ?? false };
}

// The camera drops the frames that come during a detection (`FRAME_OUTPUT_OPTIONS`). This is
// correct: it is not an error, and nothing goes to the log.
const ignoreDroppedFrame = () => {};

const isDevelopment = __DEV__;

function reportDetectionError(message: string) {
  console.warn(`OUTLINE detection failed: ${message}`);
}

/**
 * The live page outline (F01). While `isEnabled` is true, the frame thread of the camera gives each
 * frame to `detect` and writes the result into `outline`. The detection is synchronous: the frame
 * thread does one detection at a time and the camera drops the frames that come during it. While
 * `isEnabled` is false, the frame thread has no callback, `isDetecting` is false and `outline` is
 * null. A frame that the detector cannot read gives no outline. No frame, image or outline goes to
 * disk or to the log.
 *
 * The library removes the frame callback on the frame thread some time after the stop, thus a
 * detection can complete after it. The worklet reads `isDetecting` immediately before it writes the
 * result, and the outline view shows nothing while `isDetecting` is false.
 *
 * `onResult` is only for the development check: the JS thread gets the time of each detection and
 * the size and the orientation of the frame.
 */
export function useLiveOutline({
  detect,
  isEnabled,
  onResult,
  onAutoLight,
}: {
  detect: FrameOutlineDetector<FrameLike>;
  isEnabled: boolean;
  onResult?: (result: OutlineCheckResult) => void;
  onAutoLight?: ((next: Light) => void) | undefined;
}): {
  frameOutput: CameraFrameOutput;
  outline: SharedValue<FrameOutline | null>;
  isDetecting: SharedValue<boolean>;
} {
  const outline = useSharedValue<FrameOutline | null>(null);
  const isDetecting = useSharedValue(false);
  // The frame thread checks every result. A UI update can show only the last of several frames.
  // Each new Auto choice has its own wait. Only the command to turn on goes to the JS thread.
  const light = useMemo(
    () => (onAutoLight ? createSynchronizable<Light>({ mode: "Auto", isOn: false }) : undefined),
    [onAutoLight],
  );
  const onFrame = useMemo(() => {
    if (!isEnabled) return undefined;
    return (frame: Frame) => {
      "worklet";
      try {
        const result = detect(frame);
        // A result that comes after the stop is not written (see above).
        if (!isDetecting.get()) return;
        outline.set(result);
        if (light && onAutoLight) {
          const current = light.getBlocking();
          if (!current.isOn) {
            const next = nextLight(current, result);
            light.setBlocking(next);
            if (next.isOn) scheduleOnRN(onAutoLight, next);
          }
        }
        if (onResult) {
          scheduleOnRN(onResult, {
            detectMs: result.detectMs,
            found: result.corners !== null,
            frameWidth: frame.width,
            frameHeight: frame.height,
            orientation: frame.orientation,
            rotation: rotationOf(frame.orientation),
            uprightWidth: result.frameWidth,
            uprightHeight: result.frameHeight,
            sharpness: result.sharpness,
          });
        }
      } catch (error) {
        outline.set(null);
        if (isDevelopment) scheduleOnRN(reportDetectionError, String(error));
      } finally {
        frame.dispose();
      }
    };
  }, [isEnabled, detect, outline, isDetecting, onResult, light, onAutoLight]);
  const frameOutput = useFrameOutput({
    ...FRAME_OUTPUT_OPTIONS,
    // With no `onFrame`, the frame thread has no callback.
    ...(onFrame ? { onFrame } : {}),
    onFrameDropped: ignoreDroppedFrame,
  });
  // An outline of an earlier detection does not stay. At the stop, `isDetecting` goes to false
  // before the clear, thus a late result is not written after the clear.
  useEffect(() => {
    if (!isEnabled) return undefined;
    outline.set(null);
    isDetecting.set(true);
    return () => {
      isDetecting.set(false);
      outline.set(null);
    };
  }, [isEnabled, outline, isDetecting]);
  return { frameOutput, outline, isDetecting };
}

/**
 * The camera image. It fills its parent (resize mode "cover": the preview fills the view and its
 * sides can be cut). It sends to the photo output and, when given, to the frame output of the live
 * outline: no video, no audio and no code scanner. The screen reader does not read the image.
 *
 * Orientation: the photo follows the orientation of the device (as before). The frames follow the
 * orientation of the interface, as the preview does: the outline then fits the preview.
 */
export function DocumentCameraView({
  device,
  photoOutput,
  frameOutput,
  isActive,
  isTorchOn,
  onStarted,
  onStopped,
  onError,
}: {
  device: CameraDevice;
  photoOutput: CameraPhotoOutput;
  frameOutput?: CameraFrameOutput;
  /** The camera runs only while this is true. */
  isActive: boolean;
  isTorchOn: boolean;
  onStarted: () => void;
  onStopped: () => void;
  onError: (error: Error) => void;
}) {
  const outputs = useMemo(
    () => (frameOutput ? [photoOutput, frameOutput] : [photoOutput]),
    [photoOutput, frameOutput],
  );
  // The frame output must not make the photo smaller: the camera format follows the photo output.
  const constraints = useMemo(() => [{ resolutionBias: photoOutput }], [photoOutput]);
  const deviceOrientation = useOrientation("device");
  const interfaceOrientation = useOrientation("interface");
  useEffect(() => {
    // oxlint-disable-next-line react/immutability -- The camera output takes its orientation as a property (the VisionCamera API).
    if (deviceOrientation) photoOutput.outputOrientation = deviceOrientation;
  }, [photoOutput, deviceOrientation]);
  useEffect(() => {
    // oxlint-disable-next-line react/immutability -- The camera output takes its orientation as a property (the VisionCamera API).
    if (frameOutput && interfaceOrientation) frameOutput.outputOrientation = interfaceOrientation;
  }, [frameOutput, interfaceOrientation]);
  // With no torch, the view gets no `torchMode` property (see `torchModeFor`).
  const torchMode = torchModeFor({ hasTorch: device.hasTorch, isOn: isTorchOn });
  return (
    <View
      className="absolute inset-0"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <StyledCamera
        className="flex-1"
        device={device}
        outputs={outputs}
        constraints={constraints}
        orientationSource="custom"
        resizeMode="cover"
        isActive={isActive}
        {...(torchMode ? { torchMode } : {})}
        onStarted={onStarted}
        onStopped={onStopped}
        onError={onError}
      />
    </View>
  );
}
