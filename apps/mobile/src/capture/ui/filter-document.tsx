import { useFocusEffect, useNavigation, usePreventRemove, useRouter } from "expo-router";
import { Alert } from "heroui-native/alert";
import { Button } from "heroui-native/button";
import { Spinner } from "heroui-native/spinner";
import { useCallback, useRef, useState } from "react";
import { AccessibilityInfo, Image, View } from "react-native";

import { filterDocument, openDocumentFilterPreview } from "@/composition-root";

import { QUEUED_ANNOUNCEMENT } from "../application/guidance-speech";
import { FILTER_FAILED, FILTER_NOT_OPENED, PREVIEW_FAILED, FilterPanel } from "./filter-panel";
import { useFilterPreview } from "./use-filter-preview";

type Failure = { title: string; detail: string };

export function DocumentFilterScreen({
  id,
  pageId,
  position,
}: {
  id: string;
  pageId: string;
  position: string;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const applying = useRef(false);
  const allowRemoval = usePreventRemove(isApplying);
  const clearFailure = useCallback(() => setFailure(null), []);
  const fail = useCallback((message: Failure) => {
    setFailure(message);
    if (process.env.EXPO_OS === "ios") {
      AccessibilityInfo.announceForAccessibility(`${message.title}. ${message.detail} Try again.`);
    }
  }, []);
  const previewFailed = useCallback(() => fail(PREVIEW_FAILED), [fail]);
  const { open, panel, change, apply } = useFilterPreview(
    openDocumentFilterPreview,
    filterDocument,
    clearFailure,
    previewFailed,
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      clearFailure();
      void open(id, pageId).catch(() => {
        if (active) fail(FILTER_NOT_OPENED);
      });
      return () => {
        active = false;
      };
    }, [clearFailure, fail, id, open, pageId]),
  );

  const onApply = async () => {
    // A second press can come before the button is disabled.
    if (applying.current) return;
    applying.current = true;
    setIsApplying(true);
    clearFailure();
    try {
      if (!(await apply())) return;
    } catch {
      fail(FILTER_FAILED);
      return;
    } finally {
      applying.current = false;
      setIsApplying(false);
    }
    if (!navigation.isFocused()) return;
    AccessibilityInfo.announceForAccessibilityWithOptions(
      "Filter applied to all pages.",
      QUEUED_ANNOUNCEMENT,
    );
    allowRemoval();
    router.back();
  };

  return (
    <View className="flex-1 gap-4 bg-camera pt-safe-offset-2 pb-safe-offset-4">
      <View className="flex-1 justify-center px-4">
        {panel?.picture ? (
          <Image
            source={{ uri: panel.picture.uri }}
            accessible
            role="img"
            accessibilityLabel={`Preview of page ${position}`}
            resizeMode="contain"
            className="flex-1"
          />
        ) : !failure ? (
          <Spinner />
        ) : null}
      </View>
      <View accessibilityLiveRegion="polite" className="px-4">
        {failure ? (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{failure.title}</Alert.Title>
              <Alert.Description>{`${failure.detail} Try again.`}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : null}
      </View>
      {panel ? (
        <FilterPanel
          settings={panel.settings}
          picture={panel.picture}
          isApplying={isApplying}
          onChange={change}
          onCancel={() => router.back()}
          onApply={() => void onApply()}
        />
      ) : (
        <Button variant="ghost" className="mx-4 bg-camera-control" onPress={() => router.back()}>
          <Button.Label className="text-on-camera">Cancel</Button.Label>
        </Button>
      )}
    </View>
  );
}
