import { useFocusEffect } from "expo-router";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Typography } from "heroui-native/text";
import { useCallback, useState } from "react";
import { Image, ScrollView, View } from "react-native";
import type { AccessibilityActionEvent } from "react-native";

import { getBatch } from "@/composition-root";
import { formatPageCount } from "@/library/application/format";
import { useThumbnail } from "@/library/ui/document-row";

import type { Batch, BatchPage } from "../application/batch";

/**
 * The open batch. It is read each time the screen gets the focus, because the other scan screen can
 * change it (for example a delete in the review, or a retake). `undefined` while it loads, `null`
 * when no batch is open or the library did not open (a page job then shows its own failure).
 * `reload` reads it again and gives it.
 */
export function useBatch() {
  const [batch, setBatch] = useState<Batch | null>();

  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      const load = async () => {
        const next = await getBatch().catch(() => null);
        if (isCurrent) setBatch(next);
      };
      void load();
      return () => {
        isCurrent = false;
      };
    }, []),
  );

  const reload = useCallback(async () => {
    const next = await getBatch().catch(() => null);
    setBatch(next);
    return next;
  }, []);

  return [batch, setBatch, reload] as const;
}

const tileBox = "h-16 w-12 rounded-sm bg-page";

/** One page of the strip. The thumbnail is decrypted in memory, not on the disk. */
function PageTile({
  page,
  label,
  hint,
  isSelected,
  isDisabled,
  moves,
  onPress,
  onMove,
}: {
  page: BatchPage;
  label: string;
  hint: string | undefined;
  isSelected: boolean;
  isDisabled: boolean;
  /** The screen reader actions that move the page. Empty for none. */
  moves: { name: string; label: string; offset: number }[];
  onPress: () => void;
  onMove: (offset: number) => void;
}) {
  const uri = useThumbnail(page.thumbnailFile);
  const onAction = (event: AccessibilityActionEvent) => {
    const move = moves.find((item) => item.name === event.nativeEvent.actionName);
    if (move) onMove(move.offset);
  };

  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ selected: isSelected, disabled: isDisabled }}
      accessibilityActions={moves.map(({ name, label: actionLabel }) => ({
        name,
        label: actionLabel,
      }))}
      onAccessibilityAction={onAction}
      isDisabled={isDisabled}
      className={`rounded-md border-2 p-0.5 ${isSelected ? "border-marker" : "border-transparent"}`}
      onPress={onPress}
    >
      {uri === undefined ? (
        <View className={tileBox} />
      ) : (
        <Image source={{ uri }} accessible={false} resizeMode="contain" className={tileBox} />
      )}
    </PressableFeedback>
  );
}

const MOVE_LEFT = { name: "moveLeft", label: "Move left", offset: -1 };
const MOVE_RIGHT = { name: "moveRight", label: "Move right", offset: 1 };

/**
 * The pages of the batch in their order, with the page count. Each thumbnail has the label "Page 2
 * of 5". `selectedId` marks the page that the review screen shows. `isDisabled` disables each
 * thumbnail (for example while a page job runs). With `onMove`, each thumbnail has the screen reader
 * actions "Move left" and "Move right" (not at the ends).
 */
export function BatchStrip({
  pages,
  selectedId,
  hint,
  isDisabled = false,
  onSelect,
  onMove,
}: {
  pages: BatchPage[];
  selectedId?: string | undefined;
  /** The screen reader hint of each thumbnail. */
  hint?: string;
  isDisabled?: boolean;
  onSelect: (pageId: string) => void;
  /** Moves the page `offset` places: -1 to the left, 1 to the right. */
  onMove?: (pageId: string, offset: number) => void;
}) {
  return (
    <View className="gap-2">
      <Typography type="body-sm" className="px-4 text-on-camera">
        {formatPageCount(pages.length)}
      </Typography>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2 px-4"
      >
        {pages.map((page, index) => (
          <PageTile
            key={page.id}
            page={page}
            label={`Page ${index + 1} of ${pages.length}`}
            hint={hint}
            isSelected={page.id === selectedId}
            isDisabled={isDisabled}
            moves={
              onMove === undefined || isDisabled
                ? []
                : [
                    ...(index > 0 ? [MOVE_LEFT] : []),
                    ...(index < pages.length - 1 ? [MOVE_RIGHT] : []),
                  ]
            }
            onPress={() => onSelect(page.id)}
            onMove={(offset) => onMove?.(page.id, offset)}
          />
        ))}
      </ScrollView>
    </View>
  );
}
