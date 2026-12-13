import { useRouter } from "expo-router";
import { Alert } from "heroui-native/alert";
import { Button } from "heroui-native/button";
import { Spinner } from "heroui-native/spinner";
import { Typography } from "heroui-native/text";
import { useRef, useState } from "react";
import { AccessibilityInfo, Image, View } from "react-native";

import { saveCurrentBatch } from "@/composition-root";
import { usePageImage } from "@/library/ui/document-screen";
import { ThemedSymbol } from "@/shared/ui/themed-symbol";

import { QUEUED_ANNOUNCEMENT } from "../application/guidance-speech";
import { BatchStrip, useBatch } from "./batch-strip";

const NOT_SAVED = "The pages were not saved";
const NOT_SAVED_DETAIL = "The pages are still in the batch. Try again.";
const SAVED = "Document saved.";

/** The selected page, large. The image is decrypted in memory, not on the disk. */
function ReviewPage({ name, label }: { name: string; label: string }) {
  const uri = usePageImage(name);

  if (uri === null) {
    return (
      <View className="flex-1 items-center justify-center">
        <Typography className="text-center text-on-camera">
          The app cannot show this page.
        </Typography>
      </View>
    );
  }
  return uri === undefined ? (
    <View accessible role="img" accessibilityLabel={label} className="flex-1" />
  ) : (
    <Image
      source={{ uri }}
      accessible
      role="img"
      accessibilityLabel={label}
      resizeMode="contain"
      className="flex-1"
    />
  );
}

/**
 * The review screen of the open batch (T8a: the pages and Save). It opens at `pageId`, or at the
 * first page. Back goes to the camera, to add pages. Save makes the batch a document, and the
 * document screen replaces the scan screens.
 */
export function ReviewScreen({ pageId }: { pageId: string | undefined }) {
  const router = useRouter();
  const [batch] = useBatch();
  const [selectedId, setSelectedId] = useState(pageId);
  const [save, setSave] = useState<"idle" | "saving" | "failed">("idle");
  // Two presses in one frame come before the render that disables Save. The ref stops the second.
  const isSaving = useRef(false);

  const pages = batch?.pages ?? [];
  const index = Math.max(
    0,
    pages.findIndex((page) => page.id === selectedId),
  );
  const page = pages[index];
  const label = `Page ${index + 1} of ${pages.length}`;

  const onSave = async (documentId: string) => {
    if (isSaving.current) return;
    isSaving.current = true;
    setSave("saving");
    try {
      await saveCurrentBatch(documentId);
      AccessibilityInfo.announceForAccessibilityWithOptions(SAVED, QUEUED_ANNOUNCEMENT);
      // The root stack replaces the scan route (the camera and this screen) with the document.
      router.replace({ pathname: "/document/[id]", params: { id: documentId } });
    } catch (error) {
      if (__DEV__) console.warn(`SAVE_BATCH failed: ${String(error)}`);
      isSaving.current = false;
      setSave("failed");
      // Android reads the live region around the message.
      if (process.env.EXPO_OS === "ios") {
        AccessibilityInfo.announceForAccessibility(`${NOT_SAVED}. ${NOT_SAVED_DETAIL}`);
      }
    }
  };

  return (
    <View className="flex-1 gap-4 bg-camera pt-safe-offset-2 pb-safe-offset-4">
      <View className="flex-row items-center gap-3 px-4">
        <Button
          isIconOnly
          variant="ghost"
          accessibilityLabel="Back to camera"
          accessibilityHint="Add more pages."
          className="rounded-full bg-camera-control"
          isDisabled={save === "saving"}
          onPress={() => router.back()}
        >
          <ThemedSymbol
            name={{ ios: "chevron.left", android: "arrow_back" }}
            size={22}
            tintColorClassName="accent-on-camera"
          />
        </Button>
        {page ? (
          <Typography weight="bold" accessibilityRole="header" className="flex-1 text-on-camera">
            {label}
          </Typography>
        ) : null}
      </View>

      <View className="flex-1 justify-center px-4">
        {page ? (
          <ReviewPage name={page.imageFile} label={label} />
        ) : batch === null ? (
          <Typography className="text-center text-on-camera">
            There are no pages to review.
          </Typography>
        ) : null}
      </View>

      {pages.length > 0 ? (
        <BatchStrip
          pages={pages}
          selectedId={page?.id}
          hint="Shows this page."
          onSelect={setSelectedId}
        />
      ) : null}

      <View accessibilityLiveRegion="polite" className="px-4">
        {save === "failed" ? (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{NOT_SAVED}</Alert.Title>
              <Alert.Description>{NOT_SAVED_DETAIL}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : null}
      </View>

      {batch && pages.length > 0 ? (
        <View className="px-4">
          <Button
            variant="ghost"
            className="bg-on-camera"
            isDisabled={save === "saving"}
            onPress={() => void onSave(batch.documentId)}
          >
            {save === "saving" ? <Spinner size="sm" /> : null}
            <Button.Label className="text-camera">Save</Button.Label>
          </Button>
        </View>
      ) : null}
    </View>
  );
}
