import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Typography } from "heroui-native/text";
import { useEffect, useState } from "react";
import { Image, ScrollView, View } from "react-native";

import { getBatch } from "@/composition-root";
import { formatPageCount } from "@/library/application/format";
import { useThumbnail } from "@/library/ui/document-row";

import type { Batch, BatchPage } from "../application/batch";

/**
 * The open batch, read one time when the screen mounts. `undefined` while it loads, `null` when no
 * batch is open or the library did not open (a page job then shows its own failure).
 */
export function useBatch() {
  const [batch, setBatch] = useState<Batch | null>();

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const next = await getBatch().catch(() => null);
      if (isCurrent) setBatch(next);
    };
    void load();
    return () => {
      isCurrent = false;
    };
  }, []);

  return [batch, setBatch] as const;
}

const tileBox = "h-16 w-12 rounded-sm bg-page";

/** One page of the strip. The thumbnail is decrypted in memory, not on the disk. */
function PageTile({
  page,
  label,
  hint,
  isSelected,
  isDisabled,
  onPress,
}: {
  page: BatchPage;
  label: string;
  hint: string | undefined;
  isSelected: boolean;
  isDisabled: boolean;
  onPress: () => void;
}) {
  const uri = useThumbnail(page.thumbnailFile);

  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ selected: isSelected, disabled: isDisabled }}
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

/**
 * The pages of the batch in their order, with the page count. Each thumbnail has the label "Page 2
 * of 5". `selectedId` marks the page that the review screen shows. `isDisabled` disables each
 * thumbnail (for example while a page job runs).
 */
export function BatchStrip({
  pages,
  selectedId,
  hint,
  isDisabled = false,
  onSelect,
}: {
  pages: BatchPage[];
  selectedId?: string | undefined;
  /** The screen reader hint of each thumbnail. */
  hint?: string;
  isDisabled?: boolean;
  onSelect: (pageId: string) => void;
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
            onPress={() => onSelect(page.id)}
          />
        ))}
      </ScrollView>
    </View>
  );
}
