import { Alert } from "heroui-native/alert";
import { Button } from "heroui-native/button";
import { Spinner } from "heroui-native/spinner";
import { useEffect, useState } from "react";
import { AccessibilityInfo, View } from "react-native";

import { importSelectedImages, takePhotoWithCamera } from "@/composition-root";
import { LIBRARY_NOT_OPEN } from "@/library/ui/library-messages";

import type { Batch } from "../application/batch";
import { QUEUED_ANNOUNCEMENT } from "../application/guidance-speech";
import type { ImageImportResult, ImportReview, ImportSource } from "../application/import-images";
import type { ImportFailure } from "../application/import-photo";
import { pageJobs } from "../application/page-jobs";
import type { PhotoCamera } from "../application/ports";
import { speakWithScreenReader } from "./use-auto-capture";

type ImportState =
  | { step: "idle" }
  /** The photo picker is open. */
  | { step: "picking" }
  /** The camera takes the photo. */
  | { step: "taking" }
  | { step: "working" }
  | { step: "importing"; page: number; total: number; stop: () => void }
  | { step: "summary"; text: string }
  | { step: "failed"; reason: ImportFailure };

const WORKING = "Making your page…";
const FAILED = "The photo was not added";
const CAPTURED = "Page captured.";
const failureText: Record<ImportFailure, string> = {
  unsupported: "The app cannot open this type of photo. Choose a different photo.",
  "too-large": "This photo is too large to open. Choose a smaller photo.",
  library: LIBRARY_NOT_OPEN,
  camera: "The camera did not take the photo. Try again.",
  other: "The app could not make a page from it. Try again.",
};

// Android reads the live region around the status. iOS needs an announcement.
function announce(text: string) {
  if (process.env.EXPO_OS === "ios") AccessibilityInfo.announceForAccessibility(text);
}

// The camera took the photo (with the shutter or auto-capture). The live region of Android reads
// only the status after it, thus the two systems get the announcement. On iOS a second announcement
// stops the first, thus iOS gets the two lines in one announcement. The announcement waits until the
// screen reader stops what it speaks (`QUEUED_ANNOUNCEMENT`), thus it does not interrupt VoiceOver.
function announceCaptured() {
  AccessibilityInfo.announceForAccessibilityWithOptions(
    process.env.EXPO_OS === "ios" ? `${CAPTURED} ${WORKING}` : CAPTURED,
    QUEUED_ANNOUNCEMENT,
  );
}

/** The announcement after a page job: the new page, or the place of the retaken page. */
function addedText(batch: Batch, retakeOf: string | undefined) {
  if (retakeOf === undefined) return `Page ${batch.pages.length} added.`;
  const index = batch.pages.findIndex((page) => page.id === retakeOf);
  return `Page ${index + 1} replaced.`;
}

/** A capture, a retake or a selection of images is one job. */
export function usePhotoImport(
  hasPages: boolean,
  onAdded: (batch: Batch) => void,
  showBatch: (batch: Batch) => void,
  reviewImport: (review: ImportReview) => boolean,
  retakeOf?: string,
) {
  const [choosing, setChoosing] = useState(false);
  const [state, setState] = useState<ImportState>({ step: "idle" });
  const [hadPages, setHadPages] = useState(hasPages);
  // Clear the summary only when the last page goes. An import can fail with no pages.
  if (hadPages !== hasPages) {
    setHadPages(hasPages);
    if (!hasPages && state.step === "summary") setState({ step: "idle" });
  }

  // The rules "one job at a time" and "open the document only while the screen is mounted".
  const [jobs] = useState(pageJobs);

  useEffect(() => {
    jobs.mount();
    return () => jobs.unmount();
  }, [jobs]);

  const start = (
    first: "picking" | "taking",
    job: (onPhoto: () => void) => Promise<ImageImportResult>,
  ) =>
    jobs.start(
      () => {
        setState({ step: first });
        return job(() => {
          if (!jobs.isMounted()) return;
          setState({ step: "working" });
          if (first === "taking") announceCaptured();
          else announce(WORKING);
        });
      },
      (result) => {
        if (result.outcome === "summary") {
          const opened = result.review && reviewImport(result.review);
          setState(opened ? { step: "idle" } : { step: "summary", text: result.text });
          void speakWithScreenReader(result.text, QUEUED_ANNOUNCEMENT, jobs.isMounted);
        } else if (result.outcome === "added") {
          setState({ step: "idle" });
          // The two systems get it: the status after a page is empty, thus Android has no live
          // region text to read.
          AccessibilityInfo.announceForAccessibilityWithOptions(
            addedText(result.batch, retakeOf),
            QUEUED_ANNOUNCEMENT,
          );
          onAdded(result.batch);
        } else if (result.outcome === "cancelled") {
          // The person closed the picker. No message.
          setState({ step: "idle" });
        } else {
          if (__DEV__) console.warn(`PAGE_JOB ${first} failed: ${result.message}`);
          setState({ step: "failed", reason: result.reason });
          announce(`${FAILED}. ${failureText[result.reason]}`);
        }
      },
    );

  const importPhotos = (source: ImportSource) => {
    setChoosing(false);
    return start("picking", (onPicked) => {
      let stopped = false;
      return importSelectedImages(
        source,
        {
          progress: (page, total, singlePhoto) => {
            if (!jobs.isMounted()) return;
            if (singlePhoto) onPicked();
            else
              setState({
                step: "importing",
                page,
                total,
                stop: () => {
                  stopped = true;
                },
              });
          },
          stopped: () => stopped || !jobs.isMounted(),
          added: (batch) => {
            if (jobs.isMounted()) showBatch(batch);
          },
        },
        retakeOf,
      );
    });
  };

  return {
    state,
    choosing,
    setChoosing,
    isRunning: jobs.isRunning,
    isBusy:
      state.step === "picking" ||
      state.step === "taking" ||
      state.step === "working" ||
      state.step === "importing",
    importPhotos,
    takePicture: (camera: PhotoCamera) =>
      start("taking", (onTaken) => takePhotoWithCamera(camera, onTaken, retakeOf)),
  };
}

/** The progress and the result of a job. */
export function ImportStatus({ state }: { state: ImportState }) {
  return (
    <View accessibilityLiveRegion={state.step === "summary" ? "none" : "polite"} className="px-4">
      {state.step === "summary" ? (
        <Alert>
          <Alert.Content>
            <Alert.Title>{state.text}</Alert.Title>
          </Alert.Content>
        </Alert>
      ) : null}
      {state.step === "importing" ? (
        <Alert className="items-center">
          <Alert.Content>
            <Alert.Title>{`Importing page ${state.page} of ${state.total}`}</Alert.Title>
          </Alert.Content>
          <Button variant="secondary" onPress={state.stop}>
            <Button.Label>Stop import</Button.Label>
          </Button>
        </Alert>
      ) : null}
      {state.step === "working" ? (
        <Alert className="items-center">
          <Alert.Indicator className="pt-0">
            <Spinner size="sm" />
          </Alert.Indicator>
          <Alert.Content>
            <Alert.Title>{WORKING}</Alert.Title>
          </Alert.Content>
        </Alert>
      ) : null}
      {state.step === "failed" ? (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{FAILED}</Alert.Title>
            <Alert.Description>{failureText[state.reason]}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
    </View>
  );
}
