import { useRouter } from "expo-router";
import { Alert } from "heroui-native/alert";
import { Spinner } from "heroui-native/spinner";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";

import { importPhotoFromLibrary } from "@/composition-root";
import { LIBRARY_NOT_OPEN } from "@/library/ui/library-messages";

import type { ImportFailure } from "../application/import-photo";

type ImportState =
  | { step: "idle" }
  /** The photo picker is open. */
  | { step: "picking" }
  | { step: "working" }
  | { step: "failed"; reason: ImportFailure };

const WORKING = "Making your page…";
const FAILED = "The photo was not added";
const SAVED = "Page saved.";
const failureText: Record<ImportFailure, string> = {
  unsupported: "The app cannot open this type of photo. Choose a different photo.",
  "too-large": "This photo is too large to open. Choose a smaller photo.",
  library: LIBRARY_NOT_OPEN,
  other: "The app could not make a page from it. Try again.",
};

// Android reads the live region around the status. iOS needs an announcement.
function announce(text: string) {
  if (process.env.EXPO_OS === "ios") AccessibilityInfo.announceForAccessibility(text);
}

/**
 * Imports one photo from the photo library, then opens the new document. When the person leaves the
 * screen during an import, the import completes and the document is in the Library, but the app
 * does not open it.
 */
export function usePhotoImport() {
  const router = useRouter();
  const [state, setState] = useState<ImportState>({ step: "idle" });
  // A second tap while an import runs does nothing. A ref, because the state changes only after
  // the next render.
  const isRunning = useRef(false);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const start = async () => {
    if (isRunning.current) return;
    isRunning.current = true;
    try {
      await run();
    } finally {
      isRunning.current = false;
    }
  };

  const run = async () => {
    setState({ step: "picking" });
    const result = await importPhotoFromLibrary(() => {
      if (!isMounted.current) return;
      setState({ step: "working" });
      announce(WORKING);
    });
    if (!isMounted.current) return;

    if (result.outcome === "imported") {
      announce(SAVED);
      router.replace({ pathname: "/document/[id]", params: { id: result.documentId } });
    } else if (result.outcome === "cancelled") {
      // The person closed the picker. No message.
      setState({ step: "idle" });
    } else {
      if (__DEV__) console.warn(`IMPORT_PHOTO failed: ${result.message}`);
      setState({ step: "failed", reason: result.reason });
      announce(`${FAILED}. ${failureText[result.reason]}`);
    }
  };

  return { state, isBusy: state.step === "picking" || state.step === "working", start };
}

/** The progress and the result of an import. */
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
