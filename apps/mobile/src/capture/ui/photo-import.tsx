import { useRouter } from "expo-router";
import { Alert } from "heroui-native/alert";
import { Spinner } from "heroui-native/spinner";
import { useEffect, useState } from "react";
import { AccessibilityInfo, View } from "react-native";

import { importPhotoFromLibrary, takePhotoWithCamera } from "@/composition-root";
import { LIBRARY_NOT_OPEN } from "@/library/ui/library-messages";

import { QUEUED_ANNOUNCEMENT } from "../application/guidance-speech";
import type { ImportFailure, ImportResult } from "../application/import-photo";
import { pageJobs } from "../application/page-jobs";
import type { PhotoCamera } from "../application/ports";

type ImportState =
  | { step: "idle" }
  /** The photo picker is open. */
  | { step: "picking" }
  /** The camera takes the photo. */
  | { step: "taking" }
  | { step: "working" }
  | { step: "failed"; reason: ImportFailure };

const WORKING = "Making your page…";
const FAILED = "The photo was not added";
const SAVED = "Page saved.";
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

/**
 * Makes a new page from one photo, from the photo library (`importPhoto`) or from the camera
 * (`takePicture`), then opens the new document. One job runs at a time: a second tap while a job
 * runs does nothing. When the person leaves the screen during a job, the job completes and the
 * document is in the Library, but the app does not open it.
 */
export function usePhotoImport() {
  const router = useRouter();
  const [state, setState] = useState<ImportState>({ step: "idle" });
  // The rules "one job at a time" and "open the document only while the screen is mounted".
  const [jobs] = useState(pageJobs);

  useEffect(() => {
    jobs.mount();
    return () => jobs.unmount();
  }, [jobs]);

  const start = (
    first: "picking" | "taking",
    job: (onPhoto: () => void) => Promise<ImportResult>,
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
        if (result.outcome === "imported") {
          announce(SAVED);
          router.replace({ pathname: "/document/[id]", params: { id: result.documentId } });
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

  return {
    state,
    isBusy: state.step === "picking" || state.step === "taking" || state.step === "working",
    importPhoto: () => start("picking", importPhotoFromLibrary),
    takePicture: (camera: PhotoCamera) =>
      start("taking", (onTaken) => takePhotoWithCamera(camera, onTaken)),
  };
}

/** The progress and the result of a job. */
export function ImportStatus({ state }: { state: ImportState }) {
  return (
    <View accessibilityLiveRegion="polite" className="px-4">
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
