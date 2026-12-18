import { useIsFocused, useRouter } from "expo-router";
import { Button } from "heroui-native/button";
import { Dialog } from "heroui-native/dialog";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Typography } from "heroui-native/text";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AppState, ScrollView, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { useSharedValue } from "react-native-reanimated";

import { autoCaptureStartsArmed, guidanceText } from "@/capture/application/auto-capture";
import type { Batch } from "@/capture/application/batch";
import { CAPTURE_MODE_AT_START } from "@/capture/application/capture-mode-setting";
import type { CaptureMode } from "@/capture/application/capture-mode-setting";
import { shouldDetectOutline } from "@/capture/application/live-outline";
import type { Size } from "@/capture/application/live-outline";
import { opensCropAtOnce } from "@/capture/application/review-state";
import {
  LIGHT_AT_START,
  nextLight,
  scanCameraState,
  shouldAskForCamera,
} from "@/capture/application/scan-camera";
import type { Light, ScanCameraState } from "@/capture/application/scan-camera";
import { connectCaptureButtons } from "@/capture/application/shutter";
import {
  captureButtons,
  DocumentCameraView,
  getScanDestination,
  setLensSetting,
  useCameraAccess,
  useScanCamera,
  useScanOutline,
} from "@/composition-root";
import type { DestinationLine } from "@/export/application/destination-line";
import { ThemedSymbol } from "@/shared/ui/themed-symbol";

import { BatchStrip, useBatch } from "./batch-strip";
import { LensButton, LightButton, TimerButton } from "./camera-controls";
import { PageOutline } from "./page-outline";
import { ImportStatus, usePhotoImport } from "./photo-import";
import { useAutoCapture, useAutoCaptureSetting } from "./use-auto-capture";
import { useCaptureModeSetting } from "./use-capture-mode";
import { useShutter } from "./use-shutter";

type PageJob = ReturnType<typeof usePhotoImport>;
type CameraAccess = ReturnType<typeof useCameraAccess>;

/** The open batch and the capture mode, for the strip, "Done" and the mode switch. */
type BatchControls = {
  /** `undefined` while the batch is not read, `null` when no batch is open. */
  batch: Batch | null | undefined;
  /** `undefined` until the setting is read. */
  mode: CaptureMode | undefined;
  onToggleMode: () => void;
  /** Opens the review screen at the page. */
  onOpenReview: (pageId: string) => void;
  /**
   * Retake mode: the next page replaces a page of the batch, and the screen shows "Retake page 2 of
   * 5". The strip, "Done" and the mode switch do not show. `undefined` in the normal mode.
   */
  retake: { label: string } | undefined;
};

/** The text in place of the camera image, for each state that has no image. */
const cameraMessage: Record<Exclude<ScanCameraState, "ready" | "starting">, string> = {
  "not-asked": "Allow the camera to scan a page.",
  denied: "The app cannot use the camera. Open Settings and allow the camera.",
  blocked: "A restriction on this phone blocks the camera.",
  "no-camera": "This device has no back camera.",
  failed: "The camera stopped. Close this screen, then open it again.",
};
const IMPORT_HINT = "You can also import photos or files.";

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
function useIsForeground(cancel: () => void) {
  const [isForeground, setIsForeground] = useState(AppState.currentState === "active");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") cancel();
      setIsForeground(state === "active");
    });
    return () => subscription.remove();
  }, [cancel]);
  return isForeground;
}

/**
 * The scan screen. It asks for the camera permission one time when it opens. The camera image and
 * the shutter show only when the person gave the permission and the device has a back camera. In
 * each state, "Import" stays available.
 *
 * Each page goes into the open batch (Q19), also the pages of an earlier, interrupted batch. In
 * batch mode the camera stays open and the strip shows the pages; "Done" opens the review screen.
 * In single mode the review screen opens after each page. Close keeps the batch. When the detector
 * found no page in the photo, the crop editor opens at once on the review in single mode and after
 * a retake (Q20); in batch mode the camera continues and the strip marks the page.
 *
 * With `retakeOf` (the retake route, pushed on the review screen), the next page from the shutter,
 * auto-capture or "Import" replaces that page, and the screen goes back to the review.
 * Auto-capture starts armed. "Back to review" goes back with no change.
 */
export function ScanScreen({ retakeOf }: { retakeOf?: string }) {
  const router = useRouter();
  const access = useCameraAccess();
  const [batch, setBatch] = useBatch();
  const captureMode = useCaptureModeSetting();
  const openReview = (pageId: string) =>
    router.push({ pathname: "/scan/review", params: { pageId } });
  // On the review: Cancel of the crop editor goes back to the review.
  const openCrop = (pageId: string) => router.push({ pathname: "/scan/crop", params: { pageId } });
  const pages = batch?.pages ?? [];
  const job = usePhotoImport(
    pages.length > 0,
    (next) => {
      // The review reads the batch again when it gets the focus.
      if (retakeOf !== undefined) {
        router.back();
        const retaken = next.pages.find((page) => page.id === retakeOf);
        if (opensCropAtOnce("retake", retaken)) openCrop(retakeOf);
        return;
      }
      setBatch(next);
      const added = next.pages[next.pages.length - 1];
      const mode = captureMode.mode ?? CAPTURE_MODE_AT_START;
      if (mode !== "single" || !added) return;
      openReview(added.id);
      if (opensCropAtOnce(mode, added)) openCrop(added.id);
    },
    setBatch,
    (review) => {
      if (captureMode.mode !== "single") return false;
      router.push({ pathname: "/scan/review", params: review });
      return true;
    },
    retakeOf,
  );
  const retakeIndex = pages.findIndex((page) => page.id === retakeOf);
  const hasAsked = useRef(false);
  const { permission, request } = access;
  const controls: BatchControls = {
    batch,
    mode: captureMode.mode,
    onToggleMode: captureMode.toggle,
    onOpenReview: openReview,
    retake:
      retakeOf === undefined
        ? undefined
        : {
            label:
              retakeIndex === -1
                ? "Retake page"
                : `Retake page ${retakeIndex + 1} of ${pages.length}`,
          },
  };

  useEffect(() => {
    if (!shouldAskForCamera(permission, hasAsked.current)) return;
    hasAsked.current = true;
    void request();
  }, [permission, request]);

  if (permission === "authorized") {
    return <ScanWithCamera job={job} access={access} controls={controls} />;
  }
  return (
    <ScanLayout
      job={job}
      access={access}
      controls={controls}
      cameraState={scanCameraState({ permission, camera: "none", failed: false })}
    />
  );
}

/** The scan screen with the camera. It shows only when the person gave the camera permission. */
function ScanWithCamera({
  job,
  access,
  controls,
}: {
  job: PageJob;
  access: CameraAccess;
  controls: BatchControls;
}) {
  const { lookup, device, photoOutput, camera, hasTorch, lens, lenses, selectLens } =
    useScanCamera();
  const [isChoosing, setIsChoosing] = useState(false);
  const lensOpen = isChoosing && lenses.length > 1;
  const dialogOpen = lensOpen || job.choosing;
  const isFocused = useIsFocused();
  const [isStarted, setIsStarted] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [light, setLight] = useState(LIGHT_AT_START);
  // Ignore a late result from a previous camera or Light choice.
  const onAutoLight = useCallback(
    (next: Light) => {
      setLight((current) => (current === light ? next : current));
    },
    [light],
  );
  // `hasLeft` is true after the screen had the focus and lost it (the review was on it). The state
  // changes during the render, as `wasActive` below.
  const [focus, setFocus] = useState({ hasHadFocus: isFocused, hasLeft: false });
  if (isFocused ? !focus.hasHadFocus : focus.hasHadFocus && !focus.hasLeft) {
    setFocus({ hasHadFocus: true, hasLeft: !isFocused });
  }
  const cameraState = scanCameraState({
    permission: "authorized",
    camera: lookup,
    failed: hasFailed,
  });
  const isReady = cameraState === "ready";
  const shutter = useShutter({
    isReady: isReady && !dialogOpen,
    isFocused,
    isStarted,
    isRunning: job.isRunning,
    takePicture: () => void job.takePicture(camera),
  });
  const isForeground = useIsForeground(shutter.cancel);
  const isActive = isFocused && isForeground;
  const counting = shutter.remaining > 0;
  const { request } = shutter;
  useLayoutEffect(
    () =>
      connectCaptureButtons(
        captureButtons,
        { isFocused, isForeground, isReady, isStarted, lensOpen: dialogOpen },
        request,
      ),
    [isFocused, isForeground, isReady, isStarted, dialogOpen, request],
  );
  const changeLens = (id: string) => {
    if (id === lens?.id) return;
    selectLens(id);
    setLight((current) => nextLight(current, "camera-stopped"));
    setLensSetting(id).catch((error: unknown) => {
      // The camera still uses this lens until the screen closes.
      if (__DEV__) console.warn(`LENS setting not kept: ${String(error)}`);
    });
  };
  // The live outline: only while the camera shows its image, and not while a photo is in work. After
  // a failed photo, the detection starts again.
  const { frameOutput, outline, isDetecting } = useScanOutline({
    onAutoLight: hasTorch && light.mode === "Auto" && !light.isOn ? onAutoLight : undefined,
    isEnabled: shouldDetectOutline({ isReady, isActive, isStarted, isBusy: job.isBusy }),
  });
  const autoCapture = useAutoCaptureSetting();
  const view = useSharedValue<Size>({ width: 0, height: 0 });
  const { guidance, isHolding } = useAutoCapture({
    outline,
    isDetecting,
    view,
    isOn: autoCapture.isOn === true,
    isBusy: job.isBusy,
    isFocused,
    startsArmed: autoCaptureStartsArmed({
      isRetake: controls.retake !== undefined,
      pageCount: controls.batch === undefined ? undefined : (controls.batch?.pages.length ?? 0),
      hasReturned: focus.hasLeft,
    }),
    isPaused: counting || dialogOpen,
    canSpeak: shutter.canSpeak,
    onCapture: shutter.autoCapture,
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
    if (!isActive) setLight((current) => nextLight(current, "screen-hidden"));
  }

  return (
    <ScanLayout
      job={job}
      access={access}
      controls={controls}
      cameraState={cameraState}
      cameraView={
        device !== undefined && !hasFailed ? (
          <View className="absolute inset-0" onLayout={onCameraLayout}>
            <DocumentCameraView
              device={device}
              photoOutput={photoOutput}
              frameOutput={frameOutput}
              isActive={isActive}
              isTorchOn={isActive && isStarted && hasTorch && light.isOn}
              onStarted={() => setIsStarted(true)}
              onStopped={() => {
                shutter.cancel();
                setIsStarted(false);
                setLight((current) => nextLight(current, "camera-stopped"));
              }}
              onError={(error) => {
                shutter.cancel();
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
      hint={
        isReady && !counting && !dialogOpen && guidance !== null
          ? guidanceText[guidance]
          : undefined
      }
      cameraControls={
        isReady ? (
          <>
            {hasTorch ? (
              <LightButton
                light={light}
                cycle={() => setLight((current) => nextLight(current, "cycle"))}
              />
            ) : null}
            {lens && lenses.length > 1 ? (
              <LensButton
                lenses={lenses}
                lens={lens}
                open={lensOpen}
                setOpen={setIsChoosing}
                select={changeLens}
                disabled={job.isBusy || counting}
              />
            ) : null}
            <TimerButton
              seconds={shutter.seconds}
              cycle={shutter.cycle}
              disabled={job.isBusy || counting}
            />
          </>
        ) : null
      }
      shutter={
        isReady
          ? {
              isEnabled: isStarted && !job.isBusy,
              onPress: request,
              remaining: shutter.remaining,
            }
          : undefined
      }
    />
  );
}

function ScanLayout({
  job,
  access,
  controls,
  cameraState,
  cameraView,
  cameraControls,
  autoCapture,
  hint,
  shutter,
}: {
  job: PageJob;
  access: CameraAccess;
  controls: BatchControls;
  cameraState: ScanCameraState;
  cameraView?: ReactNode;
  cameraControls?: ReactNode;
  /** The auto-capture switch. Absent when the camera does not show or the setting is not read. */
  autoCapture?: { isOn: boolean; onToggle: () => void } | undefined;
  /** The guidance for the person ("Hold still"), or absent for no hint. */
  hint?: string | undefined;
  /** Absent when the camera does not show. */
  shutter?: { remaining: number; isEnabled: boolean; onPress: () => void } | undefined;
}) {
  const router = useRouter();
  const destination = useDestination();
  const counting = (shutter?.remaining ?? 0) > 0;
  const { retake } = controls;
  // In retake mode, no strip and no "Done": the review is under this screen.
  const pages = retake ? [] : (controls.batch?.pages ?? []);
  const firstPage = pages[0];

  return (
    <View className="flex-1 bg-camera">
      {cameraView}
      <View className="flex-1 gap-4 pt-safe-offset-2 pb-safe-offset-4">
        <View className="flex-row items-center justify-between gap-3 px-4">
          <Button
            isIconOnly
            variant="ghost"
            accessibilityLabel={retake ? "Back to review" : "Close"}
            accessibilityHint={retake ? "Keeps the page." : undefined}
            className="rounded-full bg-camera-control"
            isDisabled={job.isBusy}
            onPress={() => router.back()}
          >
            <ThemedSymbol
              name={
                retake
                  ? { ios: "chevron.left", android: "arrow_back" }
                  : { ios: "xmark", android: "close" }
              }
              size={22}
              tintColorClassName="accent-on-camera"
            />
          </Button>
          {retake ? (
            <View className="flex-1 items-start">
              <View className="rounded-full bg-camera-control px-4 py-2">
                <Typography weight="bold" accessibilityRole="header" className="text-on-camera">
                  {retake.label}
                </Typography>
              </View>
            </View>
          ) : null}
          <ScrollView
            horizontal
            showsVerticalScrollIndicator={false}
            className="flex-1"
            contentContainerClassName="grow items-center justify-end gap-2"
          >
            {controls.mode !== undefined && !retake ? (
              <Button
                isIconOnly
                variant="ghost"
                accessibilityRole="switch"
                accessibilityLabel="Batch mode"
                accessibilityHint="Keeps the camera open after each page. When off, the review opens after each page."
                accessibilityState={{ checked: controls.mode === "batch", disabled: job.isBusy }}
                className={`rounded-full ${controls.mode === "batch" ? "bg-on-camera" : "bg-camera-control"}`}
                // The result of a page job uses the mode of its start. Thus the mode cannot change
                // while a job runs.
                isDisabled={job.isBusy}
                onPress={controls.onToggleMode}
              >
                <ThemedSymbol
                  name={
                    controls.mode === "batch"
                      ? { ios: "square.stack.fill", android: "stacks" }
                      : { ios: "square.stack", android: "filter_none" }
                  }
                  size={22}
                  tintColorClassName={
                    controls.mode === "batch" ? "accent-camera" : "accent-on-camera"
                  }
                />
              </Button>
            ) : null}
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
            {cameraControls}
          </ScrollView>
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
          {/* The countdown is over the page in the preview, thus a dark scrim: white text on the
              light `camera-control` is not readable over a white page. It says "Cancel timer", thus a
              tap on it cancels, as the shutter does. The screen reader has only the shutter. */}
          {counting && shutter ? (
            <PressableFeedback
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              isDisabled={!shutter.isEnabled}
              className="items-center self-center rounded-xl bg-camera-scrim px-4 py-2"
              onPress={shutter.onPress}
            >
              <Typography weight="bold" className="text-6xl text-on-camera">
                {shutter.remaining}
              </Typography>
              <Typography className="text-center text-on-camera">Cancel timer</Typography>
            </PressableFeedback>
          ) : null}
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

        {/* Owner answer Q14: no mode selector in M1. The camera shows only Document capture.
            The button can lie on the camera image (with the strip): the solid camera colour keeps
            its label clear on a white page, and the border shows its shape on the dark background. */}
        <View className="items-center px-4">
          <Dialog isOpen={job.choosing} onOpenChange={job.setChoosing}>
            <Dialog.Trigger asChild disabled={job.isBusy || counting}>
              <Button
                variant="ghost"
                accessibilityLabel="Import"
                className="border border-camera-control bg-camera"
                isDisabled={job.isBusy || counting}
                accessibilityHint="Choose photos or files to import."
              >
                <ThemedSymbol
                  name={{ ios: "photo.on.rectangle", android: "photo_library" }}
                  size={20}
                  tintColorClassName="accent-on-camera"
                  accessible={false}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
                <Button.Label className="text-on-camera">Import</Button.Label>
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay />
              <Dialog.Content className="gap-3">
                <Dialog.Close accessibilityLabel="Close" />
                <Dialog.Title>Import</Dialog.Title>
                <Button
                  accessibilityHint="Opens the photo library."
                  onPress={() => void job.importPhotos("photos")}
                >
                  <Button.Label>Photos</Button.Label>
                </Button>
                <Button
                  variant="secondary"
                  accessibilityHint="Opens your files."
                  onPress={() => void job.importPhotos("files")}
                >
                  <Button.Label>Files</Button.Label>
                </Button>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog>
        </View>

        {pages.length > 0 ? (
          <BatchStrip
            pages={pages}
            hint="Opens the review at this page."
            // As "Done": the review and its Save are not available while a page job runs.
            isDisabled={job.isBusy}
            onSelect={controls.onOpenReview}
          />
        ) : null}

        {/* The shutter in the centre, "Done" at the right. */}
        {shutter || firstPage ? (
          <View className="flex-row items-center px-4">
            <View className="flex-1" />
            {shutter ? (
              <PressableFeedback
                accessibilityRole="button"
                accessibilityLabel={counting ? "Cancel timer" : "Take picture"}
                accessibilityState={{ disabled: !shutter.isEnabled }}
                isDisabled={!shutter.isEnabled}
                className="size-20 items-center justify-center rounded-full border-4 border-on-camera"
                onPress={shutter.onPress}
              >
                <View
                  className={
                    counting
                      ? "size-8 rounded-sm bg-on-camera"
                      : "size-16 rounded-full bg-on-camera"
                  }
                />
              </PressableFeedback>
            ) : null}
            <View className="flex-1 items-end">
              {firstPage ? (
                <Button
                  variant="ghost"
                  accessibilityHint="Opens the review of the pages."
                  className="bg-on-camera"
                  isDisabled={job.isBusy}
                  onPress={() => controls.onOpenReview(firstPage.id)}
                >
                  <Button.Label className="text-camera">Done</Button.Label>
                </Button>
              ) : null}
            </View>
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
