import { useFocusEffect } from "expo-router";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Typography } from "heroui-native/text";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import { Image, ScrollView, View } from "react-native";
import type { AccessibilityActionEvent } from "react-native";
import {
  GestureDetector,
  ScrollView as GestureScrollView,
  usePanGesture,
} from "react-native-gesture-handler";
import Animated, {
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { getBatch } from "@/composition-root";
import { formatPageCount } from "@/library/application/format";
import { useThumbnail } from "@/library/ui/document-row";
import { ThemedSymbol } from "@/shared/ui/themed-symbol";
import { useReduceMotion } from "@/shared/ui/use-reduce-motion";

import type { Batch, BatchPage } from "../application/batch";
import { dropIndex, qualityMessage, slotAfterMove, tileLabel } from "../application/review-state";
import { tilePosition } from "../domain/page-order";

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

/** Use only in a component with the page ID as its key. Keep the image until the new file loads. */
export function useLastPageImage<T extends string | null>(uri: T | undefined) {
  const [last, setLast] = useState(uri);
  if (uri !== undefined && uri !== last) setLast(uri);
  return uri === undefined ? last : uri;
}

/** One page of the strip. The thumbnail is decrypted in memory, not on the disk. */
function PageTile({
  page,
  label,
  hint,
  isSelected,
  isLifted = false,
  isDisabled,
  moves,
  onPress,
  onMove,
}: {
  page: BatchPage;
  label: string;
  hint: string | undefined;
  isSelected: boolean;
  /** The person drags the page. */
  isLifted?: boolean;
  isDisabled: boolean;
  /** The screen reader actions that move the page. Empty for none. */
  moves: { name: string; label: string; offset: number }[];
  onPress: () => void;
  onMove: (offset: number) => void;
}) {
  const uri = useLastPageImage(useThumbnail(page.thumbnailFile));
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
      className={`rounded-md border-2 p-0.5 ${borderOf(isSelected, isLifted)}`}
      onPress={onPress}
    >
      {uri === undefined ? (
        <View className={tileBox} />
      ) : (
        <Image source={{ uri }} accessible={false} resizeMode="contain" className={tileBox} />
      )}
      {page.noOutlineFound || qualityMessage(page) ? <WarningMark /> : null}
    </PressableFeedback>
  );
}

/** One mark for missing edges or a quality warning. The tile label gives the reason. */
function WarningMark() {
  return (
    <View
      className="absolute top-1 right-1 size-5 items-center justify-center rounded-full border-2 border-camera bg-marker"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <ThemedSymbol
        name={{ ios: "exclamationmark", android: "priority_high" }}
        size={12}
        tintColorClassName="accent-on-marker"
      />
    </View>
  );
}

function borderOf(isSelected: boolean, isLifted: boolean) {
  if (isLifted) return "border-on-camera";
  return isSelected ? "border-marker" : "border-transparent";
}

// The size of a tile: `tileBox` (48 x 64) in the frame of `PageTile` (`p-0.5` and `border-2`). The
// strip with drag places each tile with these numbers. Change them with the class names.
const TILE_WIDTH = 56;
const TILE_HEIGHT = 72;
const GAP = 8;
const STEP = TILE_WIDTH + GAP;
// The press time before a tile lifts. A swipe before this time scrolls the strip (a movement of
// more than about 10 points stops the drag), and a short press selects the page.
const LIFT_MS = 300;
const SHIFT_MS = 150;
// A lifted tile is this much larger. The row has space above and below it for that.
const LIFT_SCALE = 1.08;

/** The drag of the strip, on the UI thread. `id` is the page that the person drags, or null. */
type Drag = {
  id: SharedValue<string | null>;
  from: SharedValue<number>;
  distance: SharedValue<number>;
  reduceMotion: SharedValue<boolean>;
};

/**
 * A tile that a long press lifts. The tile then follows the finger, and the other tiles move to
 * show the place where it goes. At the release the place of each tile changes in `places` (on the
 * UI thread, thus with no jump), then `onDrop` gets the move on the JS thread. Without "reduce
 * motion", the tiles move with a short timing and no spring.
 */
function DraggableTile({
  pageId,
  index,
  count,
  drag,
  places,
  isDisabled,
  onLift,
  onDrop,
  children,
}: {
  pageId: string;
  index: number;
  count: number;
  drag: Drag;
  /** The place of each page in the strip, by its id. */
  places: SharedValue<Record<string, number>>;
  isDisabled: boolean;
  onLift: (pageId: string | null) => void;
  onDrop: (pageId: string, offset: number) => void;
  children: ReactNode;
}) {
  const x = useSharedValue(index * STEP);

  useAnimatedReaction(
    () => {
      const slot = places.get()[pageId] ?? index;
      const draggedId = drag.id.get();
      if (draggedId === pageId) return { x: slot * STEP + drag.distance.get(), immediate: true };
      const immediate = drag.reduceMotion.get();
      if (draggedId === null) return { x: slot * STEP, immediate };
      const from = drag.from.get();
      const to = dropIndex(from, drag.distance.get(), STEP, count);
      return { x: slotAfterMove(slot, from, to) * STEP, immediate };
    },
    (next, previous) => {
      if (next.immediate) x.set(next.x);
      else if (next.x !== previous?.x) {
        // The live setting above replaces the setting that Reanimated read at start.
        x.set(withTiming(next.x, { duration: SHIFT_MS, reduceMotion: ReduceMotion.Never }));
      }
    },
  );

  const style = useAnimatedStyle(() => {
    const isLifted = drag.id.get() === pageId;
    // Change both values together so that a new list index does not move the tile twice.
    const { left, translateX } = tilePosition(index, STEP, x.get());
    return {
      left,
      zIndex: isLifted ? 1 : 0,
      transform: [{ translateX }, { scale: isLifted ? LIFT_SCALE : 1 }],
    };
  });

  // The lift renders the row again during the drag. A config that stays the same object does not
  // change the gesture handler then.
  const config = useMemo(
    () => ({
      activateAfterLongPress: LIFT_MS,
      enabled: !isDisabled,
      onActivate: () => {
        "worklet";
        drag.from.set(places.get()[pageId] ?? index);
        drag.distance.set(0);
        drag.id.set(pageId);
        scheduleOnRN(onLift, pageId);
      },
      onUpdate: (event: { translationX: number }) => {
        "worklet";
        drag.distance.set(event.translationX);
      },
      onDeactivate: (event: { canceled: boolean }) => {
        "worklet";
        const from = drag.from.get();
        const to = event.canceled ? from : dropIndex(from, drag.distance.get(), STEP, count);
        if (to !== from) {
          const before = places.get();
          const after: Record<string, number> = {};
          for (const placedId of Object.keys(before)) {
            after[placedId] = slotAfterMove(before[placedId] ?? 0, from, to);
          }
          places.set(after);
        }
        drag.id.set(null);
        scheduleOnRN(onLift, null);
        if (to !== from) scheduleOnRN(onDrop, pageId, to - from);
      },
    }),
    [count, drag, index, isDisabled, onDrop, onLift, pageId, places],
  );
  const pan = usePanGesture(config);

  return (
    // oxlint-disable-next-line react/forbid-component-props -- TalkBack needs the layout position. The drag changes the shift.
    <Animated.View className="absolute top-1" style={style}>
      <GestureDetector gesture={pan}>
        <View>{children}</View>
      </GestureDetector>
    </Animated.View>
  );
}

/**
 * The row of tiles with drag. Each tile gets its screen position from `places`, not from the order of
 * the list: thus the order on the screen can change on the UI thread at the release, before the
 * new order of the pages comes back as props. `places` follows the order of `pages` each time it
 * changes while no change of the batch runs, and when a change ends (also back to the stored order
 * after a failure, or after a drop that the screen did not take).
 */
function DraggableRow({
  pages,
  reduceMotion,
  isDisabled,
  onDrop,
  renderTile,
}: {
  pages: BatchPage[];
  reduceMotion: boolean;
  isDisabled: boolean;
  onDrop: (pageId: string, offset: number) => void;
  renderTile: (page: BatchPage, index: number, isLifted: boolean) => ReactNode;
}) {
  const [liftedId, setLiftedId] = useState<string | null>(null);
  const id = useSharedValue<string | null>(null);
  const from = useSharedValue(0);
  const distance = useSharedValue(0);
  const motionSetting = useSharedValue(reduceMotion);
  useLayoutEffect(() => {
    motionSetting.set(reduceMotion);
  }, [motionSetting, reduceMotion]);
  const drag = useMemo<Drag>(
    () => ({ id, from, distance, reduceMotion: motionSetting }),
    [id, from, distance, motionSetting],
  );
  const places = useSharedValue<Record<string, number>>({});
  const order = pages.map((page) => page.id).join(" ");
  // The parent gives a new function at each render. The tiles get one that does not change.
  const latestDrop = useRef(onDrop);
  useEffect(() => {
    latestDrop.current = onDrop;
  }, [onDrop]);
  const drop = useCallback(
    (pageId: string, offset: number) => latestDrop.current(pageId, offset),
    [],
  );

  useEffect(() => {
    // While a change runs, the places stay as the drop put them.
    if (isDisabled) return;
    places.set(Object.fromEntries(order.split(" ").map((pageId, index) => [pageId, index])));
  }, [isDisabled, order, places]);

  return (
    <GestureScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
    >
      <View
        className="mx-4"
        // oxlint-disable-next-line react/forbid-component-props -- The tiles have absolute places: the row size comes from the page count.
        style={{ width: pages.length * STEP - GAP, height: TILE_HEIGHT + 8 }}
      >
        {pages.map((page, index) => (
          <DraggableTile
            key={page.id}
            pageId={page.id}
            index={index}
            count={pages.length}
            drag={drag}
            places={places}
            isDisabled={isDisabled}
            onLift={setLiftedId}
            onDrop={drop}
          >
            {renderTile(page, index, page.id === liftedId)}
          </DraggableTile>
        ))}
      </View>
    </GestureScrollView>
  );
}

const MOVE_LEFT = { name: "moveLeft", label: "Move left", offset: -1 };
const MOVE_RIGHT = { name: "moveRight", label: "Move right", offset: 1 };

/**
 * The pages of the batch in their order, with the page count. Each thumbnail has the label "Page 2
 * of 5", and a mark for a page with no outline that the detector found. `selectedId` marks the page that the review screen shows. `isDisabled` disables each
 * thumbnail (for example while a page job runs). With `onMove`, each thumbnail has the screen reader
 * actions "Move left" and "Move right" (not at the ends). With `onDrop`, a long press lifts a
 * thumbnail and a drag moves it along the strip (an extra for touch: the actions stay the way for
 * screen reader users).
 */
export function BatchStrip({
  pages,
  selectedId,
  hint,
  isDisabled = false,
  onSelect,
  onMove,
  onDrop,
}: {
  pages: BatchPage[];
  selectedId?: string | undefined;
  /** The screen reader hint of each thumbnail. */
  hint?: string;
  isDisabled?: boolean;
  onSelect: (pageId: string) => void;
  /** Moves the page `offset` places: -1 to the left, 1 to the right. */
  onMove?: (pageId: string, offset: number) => void;
  /** A drag put the page `offset` places from its place: negative to the left. */
  onDrop?: (pageId: string, offset: number) => void;
}) {
  const reduceMotion = useReduceMotion();
  const cameraStrip = useRef<ComponentRef<typeof ScrollView>>(null);
  const previousCount = useRef(pages.length);
  const showNewest = () => {
    // Wait for the new width before we scroll. A change of layout alone must not scroll the strip.
    if (pages.length > previousCount.current) {
      cameraStrip.current?.scrollToEnd({ animated: !reduceMotion });
    }
    previousCount.current = pages.length;
  };

  const tile = (page: BatchPage, index: number, isLifted = false) => (
    <PageTile
      key={page.id}
      page={page}
      label={tileLabel(page, index, pages.length)}
      hint={hint}
      isSelected={page.id === selectedId}
      isLifted={isLifted}
      isDisabled={isDisabled}
      moves={
        onMove === undefined || isDisabled
          ? []
          : [...(index > 0 ? [MOVE_LEFT] : []), ...(index < pages.length - 1 ? [MOVE_RIGHT] : [])]
      }
      onPress={() => onSelect(page.id)}
      onMove={(offset) => onMove?.(page.id, offset)}
    />
  );

  return (
    <View className="gap-2">
      <Typography type="body-sm" className="px-4 text-on-camera">
        {formatPageCount(pages.length)}
      </Typography>
      {onDrop === undefined ? (
        <ScrollView
          ref={cameraStrip}
          horizontal
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={showNewest}
          contentContainerClassName="gap-2 px-4"
        >
          {pages.map((page, index) => tile(page, index))}
        </ScrollView>
      ) : (
        <DraggableRow
          pages={pages}
          reduceMotion={reduceMotion}
          isDisabled={isDisabled}
          onDrop={onDrop}
          renderTile={tile}
        />
      )}
    </View>
  );
}
