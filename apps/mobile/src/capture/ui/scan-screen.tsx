import { useIsFocused, useRouter } from "expo-router";
import { Button } from "heroui-native/button";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Typography } from "heroui-native/text";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AppState, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { useSharedValue } from "react-native-reanimated";

import { canTakeAutoPhoto, guidanceText } from "@/capture/application/auto-capture";
import { shouldDetectOutline } from "@/capture/application/live-outline";
import type { Size } from "@/capture/application/live-outline";
import {
  TORCH_AT_START,
  nextTorch,
  scanCameraState,
  shouldAskForCamera,
} from "@/capture/application/scan-camera";
import type { ScanCameraState } from "@/capture/application/scan-camera";
import {
  DocumentCameraView,
  getScanDestination,
  useCameraAccess,
  useScanCamera,
  useScanOutline,
} from "@/composition-root";
import type { DestinationLine } from "@/export/application/destination-line";
import { ThemedSymbol } from "@/shared/ui/themed-symbol";

import { PageOutline } from "./page-outline";
import { ImportStatus, usePhotoImport } from "./photo-import";
import { useAutoCapture, useAutoCaptureSetting } from "./use-auto-capture";

type PageJob = ReturnType<typeof usePhotoImport>;
type CameraAccess = ReturnType<typeof useCameraAccess>;

/** The text in place of the camera image, for each state that has no image. */
const cameraMessage: Record<Exclude<ScanCameraState, "ready" | "starting">, string> = {
  "not-asked": "Allow the camera to scan a page.",
  denied: "The app cannot use the camera. Open Settings and allow the camera.",
  blocked: "A restriction on this phone blocks the camera.",
  "no-camera": "This device has no back camera.",
  failed: "The camera stopped. Close this screen, then open it again.",
};
const IMPORT_HINT = "You can also import a photo.";

function useDestination() {
  const [destination, setDestination] = useState<DestinationLine>();

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const next = await getScanDestination();
      if (isCurrent) setDestination(next);
    };
    void load();

    return () => {
      isCurrent = false;
    };
  }, []);

  return destination;
}

/** True while the app is in the foreground. */
function useIsForeground() {
  const [isForeground, setIsForeground] = useState(AppState.currentState === "active");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      setIsForeground(state === "active");
    });
    return () => subscription.remove();
  }, []);
  return isForeground;
}

/**
 * The scan screen. It asks for the camera permission one time when it opens. The camera image and
 * the shutter show only when the person gave the permission and the device has a back camera. In
 * each state, "Import a photo" stays available.
 */
export function ScanScreen() {
  const access = useCameraAccess();
  const job = usePhotoImport();
  const hasAsked = useRef(false);
  const { permission, request } = access;

  useEffect(() => {
    if (!shouldAskForCamera(permission, hasAsked.current)) return;
    hasAsked.current = true;
    void request();
  }, [permission, request]);

  if (permission === "authorized") return <ScanWithCamera job={job} access={access} />;
  return (
    <ScanLayout
      job={job}
      access={access}
      cameraState={scanCameraState({ permission, camera: "none", failed: false })}
    />
  );
}

/** The scan screen with the camera. It shows only when the person gave the camera permission. */
function ScanWithCamera({ job, access }: { job: PageJob; access: CameraAccess }) {
  const { lookup, device, photoOutput, camera, hasTorch } = useScanCamera();
  const isFocused = useIsFocused();
  const isForeground = useIsForeground();
  const [isStarted, setIsStarted] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [isTorchOn, setIsTorchOn] = useState(TORCH_AT_START);
  // The camera runs only while the scan screen is on the screen and the app is in the foreground.
  const isActive = isFocused && isForeground;
  const cameraState = scanCameraState({
    permission: "authorized",
    camera: lookup,
    failed: hasFailed,
  });
  const isReady = cameraState === "ready";
  // The live outline: only while the camera shows its image, and not while a photo is in work. After
  // a failed photo, the detection starts again.
  const { frameOutput, outline, isDetecting } = useScanOutline({
    isEnabled: shouldDetectOutline({ isReady, isActive, isStarted, isBusy: job.isBusy }),
  });
  // Auto-capture (F01) uses the function of the shutter. The one-job rule of the page jobs stays the
  // only guard: a second start while a job runs does nothing.
  const autoCapture = useAutoCaptureSetting();
  const view = useSharedValue<Size>({ width: 0, height: 0 });
  const takePicture = () => void job.takePicture(camera);
  // The automatic capture comes some time after the decision on the UI thread: it checks the gate
  // again, with the app state of this time. The shutter path does not need this check.
  const takeAutoPicture = () => {
    const gate = { isReady, isFocused, isStarted, isBusy: job.isBusy };
    if (canTakeAutoPhoto({ ...gate, appState: AppState.currentState })) takePicture();
  };
  const { guidance, isHolding } = useAutoCapture({
    outline,
    isDetecting,
    view,
    isOn: autoCapture.isOn === true,
    isBusy: job.isBusy,
    onCapture: takeAutoPicture,
  });
  const onCameraLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    view.set({ width, height });
  };

  // The torch goes off when the screen is hidden. The state changes during the render (not in an
  // effect), when `isActive` changes.
  const [wasActive, setWasActive] = useState(isActive);
  if (wasActive !== isActive) {
    setWasActive(isActive);
    if (!isActive) setIsTorchOn((isOn) => nextTorch(isOn, "screen-hidden"));
  }

  return (
    <ScanLayout
      job={job}
      access={access}
      cameraState={cameraState}
      cameraView={
        device !== undefined && !hasFailed ? (
          <View className="absolute inset-0" onLayout={onCameraLayout}>
            <DocumentCameraView
              device={device}
              photoOutput={photoOutput}
              frameOutput={frameOutput}
              isActive={isActive}
              isTorchOn={isTorchOn}
              onStarted={() => setIsStarted(true)}
              onStopped={() => {
                setIsStarted(false);
                setIsTorchOn((isOn) => nextTorch(isOn, "camera-stopped"));
              }}
              onError={(error) => {
                if (__DEV__) console.warn(`CAMERA failed: ${error.message}`);
                setHasFailed(true);
              }}
            />
            {isReady ? (
              <PageOutline outline={outline} isDetecting={isDetecting} isHolding={isHolding} />
            ) : null}
          </View>
        ) : null
      }
      autoCapture={
        isReady && autoCapture.isOn !== undefined
          ? { isOn: autoCapture.isOn, onToggle: autoCapture.toggle }
          : undefined
      }
      hint={isReady && guidance !== null ? guidanceText[guidance] : undefined}
      torch={
        isReady && hasTorch
          ? { isOn: isTorchOn, onToggle: () => setIsTorchOn((isOn) => nextTorch(isOn, "toggle")) }
          : undefined
      }
      shutter={isReady ? { isEnabled: isStarted && !job.isBusy, onPress: takePicture } : undefined}
    />
  );
}

function ScanLayout({
  job,
  access,
  cameraState,
  cameraView,
  torch,
  autoCapture,
  hint,
  shutter,
}: {
  job: PageJob;
  access: CameraAccess;
  cameraState: ScanCameraState;
  cameraView?: ReactNode;
  /** The auto-capture switch. Absent when the camera does not show or the setting is not read. */
  autoCapture?: { isOn: boolean; onToggle: () => void } | undefined;
  /** The guidance for the person ("Hold still"), or absent for no hint. */
  hint?: string | undefined;
  /** Absent when the device has no torch or the camera does not show. */
  torch?: { isOn: boolean; onToggle: () => void } | undefined;
  /** Absent when the camera does not show. */
  shutter?: { isEnabled: boolean; onPress: () => void } | undefined;
}) {
  const router = useRouter();
  const destination = useDestination();

  return (
    <View className="flex-1 bg-camera">
      {cameraView}
      <View className="flex-1 gap-4 pt-safe-offset-2 pb-safe-offset-4">
        <View className="flex-row justify-between px-4">
          <Button
            isIconOnly
            variant="ghost"
            accessibilityLabel="Close"
            className="rounded-full bg-camera-control"
            isDisabled={job.isBusy}
            onPress={() => router.back()}
          >
            <ThemedSymbol
              name={{ ios: "xmark", android: "close" }}
              size={22}
              tintColorClassName="accent-on-camera"
            />
          </Button>
          <View className="flex-row gap-2">
            {autoCapture ? (
              <Button
                isIconOnly
                variant="ghost"
                accessibilityRole="switch"
                accessibilityLabel="Auto-capture"
                accessibilityHint="Takes the picture when the page does not move."
                accessibilityState={{ checked: autoCapture.isOn }}
                className={`rounded-full ${autoCapture.isOn ? "bg-on-camera" : "bg-camera-control"}`}
                onPress={autoCapture.onToggle}
              >
                <ThemedSymbol
                  name={
                    autoCapture.isOn
                      ? { ios: "a.circle.fill", android: "motion_photos_auto" }
                      : { ios: "a.circle", android: "motion_photos_off" }
                  }
                  size={22}
                  tintColorClassName={autoCapture.isOn ? "accent-camera" : "accent-on-camera"}
                />
              </Button>
            ) : null}
            {torch ? (
              <Button
                isIconOnly
                variant="ghost"
                accessibilityRole="switch"
                accessibilityLabel="Torch"
                accessibilityState={{ checked: torch.isOn }}
                className={`rounded-full ${torch.isOn ? "bg-on-camera" : "bg-camera-control"}`}
                onPress={torch.onToggle}
              >
                <ThemedSymbol
                  name={
                    torch.isOn
                      ? { ios: "flashlight.on.fill", android: "flashlight_on" }
                      : { ios: "flashlight.off.fill", android: "flashlight_off" }
                  }
                  size={22}
                  tintColorClassName={torch.isOn ? "accent-camera" : "accent-on-camera"}
                />
              </Button>
            ) : null}
          </View>
        </View>

        {/* The camera image is the background in each scheme, thus the strip is light paper in each. */}
        {destination ? (
          <View className="mx-4 flex-row items-center gap-2 rounded-md bg-page py-1 ps-4 pe-1">
            <Typography className="flex-1 text-camera">
              {destination.lead}{" "}
              <Typography weight="bold" className="text-camera">
                {destination.emphasis}
              </Typography>
            </Typography>
            <Button variant="ghost">
              <Button.Label className="text-camera">Change</Button.Label>
            </Button>
          </View>
        ) : null}

        <View className="flex-1 justify-center gap-4 px-6">
          <CameraMessage state={cameraState} access={access} />
        </View>

        {/* DESIGN.md, Scan: the hint pill in the marker colour. A screen reader speaks the same
            guidance (`useAutoCapture`), thus the pill is not a live region. */}
        {hint ? (
          <View className="items-center px-4">
            <View className="rounded-full bg-marker px-4 py-2">
              <Typography weight="bold" className="text-center text-on-marker">
                {hint}
              </Typography>
            </View>
          </View>
        ) : null}

        <ImportStatus state={job.state} />

        {/* Owner answer Q14: no mode selector in M1. The camera shows only Document capture. */}
        <View className="items-center px-4">
          <Button
            variant="ghost"
            accessibilityLabel="Import a photo"
            className="bg-camera-control"
            isDisabled={job.isBusy}
            onPress={() => void job.importPhoto()}
          >
            <ThemedSymbol
              name={{ ios: "photo.on.rectangle", android: "photo_library" }}
              size={20}
              tintColorClassName="accent-on-camera"
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Button.Label className="text-on-camera">Import a photo</Button.Label>
          </Button>
        </View>

        {shutter ? (
          <View className="items-center">
            <PressableFeedback
              accessibilityRole="button"
              accessibilityLabel="Take picture"
              accessibilityState={{ disabled: !shutter.isEnabled }}
              isDisabled={!shutter.isEnabled}
              className="size-20 items-center justify-center rounded-full border-4 border-on-camera"
              onPress={shutter.onPress}
            >
              <View className="size-16 rounded-full bg-on-camera" />
            </PressableFeedback>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** The text and the action in place of the camera image. Nothing when the camera shows. */
function CameraMessage({ state, access }: { state: ScanCameraState; access: CameraAccess }) {
  if (state === "ready" || state === "starting") return null;

  let action: { label: string; onPress: () => void } | undefined;
  if (state === "not-asked")
    action = { label: "Allow the camera", onPress: () => void access.request() };
  if (state === "denied")
    action = { label: "Open Settings", onPress: () => void access.openSettings() };

  return (
    <>
      <View accessible className="gap-1">
        <Typography weight="bold" className="text-center text-on-camera">
          {cameraMessage[state]}
        </Typography>
        <Typography className="text-center text-on-camera">{IMPORT_HINT}</Typography>
      </View>
      {action ? (
        <Button variant="ghost" className="self-center bg-camera-control" onPress={action.onPress}>
          <Button.Label className="text-on-camera">{action.label}</Button.Label>
        </Button>
      ) : null}
    </>
  );
}
