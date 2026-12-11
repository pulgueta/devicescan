import { useEffect, useMemo, useState } from "react";
import { Linking, View } from "react-native";
import {
  Camera,
  VisionCamera,
  useCameraPermission,
  usePhotoOutput,
} from "react-native-vision-camera";
import type { CameraDevice, CameraPhotoOutput } from "react-native-vision-camera";
import { withUniwind } from "uniwind";

import { torchModeFor } from "../application/scan-camera";
import type { CameraLookup, CameraPermission } from "../application/scan-camera";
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

/**
 * Finds the main back camera (`chooseMainBackCamera`). Call it only after the person gave the camera
 * permission: on Android, the list of cameras can be empty before that. The lookup is `failed` when
 * the list does not load.
 */
function useMainBackCamera(): { lookup: CameraLookup; device: CameraDevice | undefined } {
  const [result, setResult] = useState<{ lookup: CameraLookup; device?: CameraDevice }>({
    lookup: "loading",
  });

  useEffect(() => {
    let isCurrent = true;
    let subscription: { remove(): void } | undefined;
    const load = async () => {
      try {
        const factory = await VisionCamera.createDeviceFactory();
        if (!isCurrent) return;
        const show = (devices: readonly CameraDevice[]) => {
          if (!isCurrent) return;
          const device = chooseMainBackCamera(factory.getDefaultCamera("back"), devices);
          setResult(device ? { lookup: "found", device } : { lookup: "none" });
        };
        show(factory.cameraDevices);
        subscription = factory.addOnCameraDevicesChangedListener(show);
      } catch (error) {
        if (__DEV__) console.warn(`CAMERA devices did not load: ${String(error)}`);
        if (isCurrent) setResult({ lookup: "failed" });
      }
    };
    void load();
    return () => {
      isCurrent = false;
      subscription?.remove();
    };
  }, []);

  return { lookup: result.lookup, device: result.device };
}

/**
 * The main back camera and its photo output. `camera` takes a photo and moves it into the work
 * folder with `moveIn`.
 */
export function useDocumentCamera({
  moveIn,
  newId,
}: {
  moveIn: (path: string, name: string) => Promise<void>;
  newId: () => string;
}) {
  const { lookup, device } = useMainBackCamera();
  const photoOutput = usePhotoOutput(PHOTO_OUTPUT_OPTIONS);
  const camera = useMemo(
    () => visionPhotoCamera({ photoOutput, moveIn, newId }),
    [photoOutput, moveIn, newId],
  );
  return { lookup, device, photoOutput, camera, hasTorch: device?.hasTorch ?? false };
}

/**
 * The camera image. It fills its parent. It sends only to the photo output: no video, no audio, no
 * frame output and no code scanner. The screen reader does not read the image.
 */
export function DocumentCameraView({
  device,
  photoOutput,
  isActive,
  isTorchOn,
  onStarted,
  onStopped,
  onError,
}: {
  device: CameraDevice;
  photoOutput: CameraPhotoOutput;
  /** The camera runs only while this is true. */
  isActive: boolean;
  isTorchOn: boolean;
  onStarted: () => void;
  onStopped: () => void;
  onError: (error: Error) => void;
}) {
  const outputs = useMemo(() => [photoOutput], [photoOutput]);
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
        isActive={isActive}
        {...(torchMode ? { torchMode } : {})}
        onStarted={onStarted}
        onStopped={onStopped}
        onError={onError}
      />
    </View>
  );
}
