import { useNavigation, usePreventRemove, useRouter } from "expo-router";
import { Alert } from "heroui-native/alert";
import { Button } from "heroui-native/button";
import { Spinner } from "heroui-native/spinner";
import { Typography } from "heroui-native/text";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComponentProps } from "react";
import { AccessibilityInfo, Image, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { ThemedSymbol } from "@/shared/ui/themed-symbol";

import {
  TOUCH_RADIUS,
  applyHasWork,
  dragHandle,
  fullQuad,
  nearestHandle,
  quadToSource,
  quadToView,
  sameQuad,
  segmentsToView,
  shownRect,
} from "../application/crop-page";
import type {
  CropCorners,
  CropStart,
  Rect,
  Rotation,
  Segment,
  Size,
} from "../application/crop-page";
import { QUEUED_ANNOUNCEMENT } from "../application/guidance-speech";
import { CropOverlay } from "./crop-overlay";

const NO_OUTLINE = "The app did not find the page edges. Set the crop.";
const NOT_APPLIED = { title: "The crop was not applied.", detail: "Try again." };
const APPLIED = "Crop applied.";
// The space around the photo in the picture area: the handles at the edges of the photo stay away
// from the edges of the screen, and the touch area of a handle stays in the picture area.
const PHOTO_MARGIN = 24;

type Icon = ComponentProps<typeof ThemedSymbol>["name"];

// A row of buttons with equal widths: two in a row. A label is never cut in a word.
export const ROW_BUTTON = "grow basis-[40%]";

/** The place of the shown photo in the picture area: fitted (contain) in the area less the margin. */
function photoRect(start: CropStart, box: Size): Rect {
  const inner = {
    width: Math.max(box.width - 2 * PHOTO_MARGIN, 1),
    height: Math.max(box.height - 2 * PHOTO_MARGIN, 1),
  };
  const rect = shownRect(start.source, start.rotation, inner);
  return { ...rect, x: rect.x + PHOTO_MARGIN, y: rect.y + PHOTO_MARGIN };
}

/**
 * The display copy, turned clockwise by the page rotation, on the shown photo. Only this view is
 * turned: the gesture and the crop lines use points of the screen.
 */
function TurnedPicture({ uri, rect, rotation }: { uri: string; rect: Rect; rotation: Rotation }) {
  const isSideways = rotation === 90 || rotation === 270;
  const width = isSideways ? rect.height : rect.width;
  const height = isSideways ? rect.width : rect.height;
  return (
    <Image
      source={{ uri }}
      accessible={false}
      // The view has the aspect ratio of the photo: the mapping of the crop needs the full photo.
      resizeMode="stretch"
      className="absolute"
      // oxlint-disable-next-line react/forbid-component-props -- The place and the turn come from the layout and the page.
      style={{
        left: rect.x + (rect.width - width) / 2,
        top: rect.y + (rect.height - height) / 2,
        width,
        height,
        transform: [{ rotate: `${rotation}deg` }],
      }}
    />
  );
}

/** A button of the control row: an icon and a label. */
function ControlButton({
  label,
  hint,
  icon,
  isDisabled,
  onPress,
}: {
  label: string;
  hint: string;
  icon: Icon;
  isDisabled: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      variant="ghost"
      accessibilityHint={hint}
      className={`${ROW_BUTTON} bg-camera-control`}
      isDisabled={isDisabled}
      onPress={onPress}
    >
      <ThemedSymbol
        name={icon}
        size={20}
        tintColorClassName="accent-on-camera"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <Button.Label className="text-on-camera">{label}</Button.Label>
    </Button>
  );
}

/**
 * The editor of the crop: the photo, its crop with 4 corner and 4 edge handles, and the controls.
 * The pan gesture on the picture selects the nearest handle within 32 points at the touch, and the
 * handle follows the finger from the first movement; a corner or an edge
 * snaps to the detected straight edges, and a drag that breaks a crop rule keeps the last correct
 * position (`dragHandle`). The quad is a shared value in points relative to the shown photo; Apply
 * maps it to pixels of the source photo.
 *
 * `open` gives what the editor needs; `apply` makes the page again with the new crop (pixels of the
 * source photo of `source` size). While Apply runs, nothing can remove the screen (for example the
 * system back button): a back after the job would then close the screen below. After a success the
 * screen goes back. The screen does not know where the page is stored.
 */
export function CropScreen({
  open,
  apply,
}: {
  open: () => Promise<CropStart>;
  apply: (quad: CropCorners, source: Size) => Promise<void>;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  // `undefined` while it opens, `null` when it did not open.
  const [start, setStart] = useState<CropStart | null>();
  const [box, setBox] = useState<Size | null>(null);
  const [isChanged, setIsChanged] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  // Two presses in one frame come before the render that disables Apply. The ref stops the second.
  const applying = useRef(false);
  // The shown photo that `quad` is relative to (origin at 0), after the first layout.
  const shown = useRef<Rect | null>(null);

  const quad = useSharedValue<CropCorners>(fullQuad({ width: 0, height: 0 }));
  const segments = useSharedValue<Segment[]>([]);
  const allowRemoval = usePreventRemove(isApplying);
  // The handle that the person drags, or -1; its quad at the start of the gesture; and true while
  // it is on a detected edge.
  const active = useSharedValue(-1);
  const dragStart = useSharedValue<CropCorners>(fullQuad({ width: 0, height: 0 }));
  const snapped = useSharedValue(false);

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      try {
        const next = await open();
        if (isCurrent) setStart(next);
      } catch (error) {
        if (__DEV__) console.warn(`OPEN_CROP failed: ${String(error)}`);
        if (isCurrent) setStart(null);
      }
    };
    void load();
    return () => {
      isCurrent = false;
    };
  }, [open]);

  const rect = start && box ? photoRect(start, box) : null;
  const width = rect?.width ?? 0;
  const height = rect?.height ?? 0;

  // Before the first paint of a size: the crop in points of the shown photo. When the size changes
  // (for example a message shows), the crop keeps its place on the photo.
  useLayoutEffect(() => {
    if (!start || width === 0 || height === 0) return;
    const photo = { x: 0, y: 0, width, height };
    const before = shown.current;
    const corners =
      before === null ? start.quad : quadToSource(quad.get(), start.source, start.rotation, before);
    quad.set(quadToView(corners, start.source, start.rotation, photo));
    segments.set(segmentsToView(start.segments, start.source, start.rotation, photo));
    shown.current = photo;
  }, [start, width, height, quad, segments]);

  const config = useMemo(() => {
    const left = rect?.x ?? 0;
    const top = rect?.y ?? 0;
    const size = { width, height };
    return {
      enabled: width > 0 && !isApplying,
      // The handle follows the finger from the first movement: a crop needs small moves.
      minDistance: 0,
      onBegin: (event: { x: number; y: number }) => {
        "worklet";
        const touch = { x: event.x - left, y: event.y - top };
        active.set(nearestHandle(quad.get(), touch, TOUCH_RADIUS));
        dragStart.set(quad.get());
      },
      onUpdate: (event: { translationX: number; translationY: number }) => {
        "worklet";
        const handle = active.get();
        // No handle near the touch: the gesture does nothing.
        if (handle < 0) return;
        // No movement (the gesture can start at the touch): the quad does not change, also by a snap.
        if (event.translationX === 0 && event.translationY === 0) {
          quad.set(dragStart.get());
          snapped.set(false);
          return;
        }
        const translation = { x: event.translationX, y: event.translationY };
        const next = dragHandle(quad.get(), dragStart.get(), handle, translation, {
          size,
          segments: segments.get(),
        });
        quad.set(next.quad);
        snapped.set(next.snapped);
      },
      onFinalize: () => {
        "worklet";
        const handle = active.get();
        active.set(-1);
        snapped.set(false);
        if (handle >= 0 && !sameQuad(quad.get(), dragStart.get())) scheduleOnRN(setIsChanged, true);
      },
    };
  }, [rect?.x, rect?.y, width, height, isApplying, active, dragStart, quad, segments, snapped]);
  const pan = usePanGesture(config);

  const onLayout = (event: LayoutChangeEvent) => {
    const layout = event.nativeEvent.layout;
    setBox({ width: layout.width, height: layout.height });
  };

  const onReset = () => {
    quad.set(fullQuad({ width, height }));
    setIsChanged(true);
  };

  const onUseOutline = (outline: CropCorners, page: CropStart) => {
    quad.set(quadToView(outline, page.source, page.rotation, { x: 0, y: 0, width, height }));
    setIsChanged(true);
  };

  const onApply = async (page: CropStart) => {
    const photo = shown.current;
    if (applying.current || photo === null) return;
    if (!applyHasWork({ isChanged, noOutlineFound: page.noOutlineFound })) {
      router.back();
      return;
    }
    applying.current = true;
    setIsApplying(true);
    setHasFailed(false);
    try {
      await apply(quadToSource(quad.get(), page.source, page.rotation, photo), page.source);
    } catch (error) {
      if (__DEV__) console.warn(`CROP_PAGE failed: ${String(error)}`);
      setHasFailed(true);
      // Android reads the live region around the message. iOS needs an announcement.
      if (process.env.EXPO_OS === "ios") {
        AccessibilityInfo.announceForAccessibility(`${NOT_APPLIED.title} ${NOT_APPLIED.detail}`);
      }
      return;
    } finally {
      applying.current = false;
      setIsApplying(false);
    }
    AccessibilityInfo.announceForAccessibilityWithOptions(APPLIED, QUEUED_ANNOUNCEMENT);
    // The block stops in the same update as the back, not after the next render of this screen,
    // thus the back is not blocked. A screen that is not focused does not go back: the back would
    // close the screen below.
    allowRemoval();
    if (navigation.isFocused()) router.back();
  };

  if (start === undefined || start === null) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-camera px-4">
        {start === undefined ? (
          <Spinner accessibilityLabel="Opening the photo" />
        ) : (
          <>
            <Typography className="text-center text-on-camera">
              The app cannot open this photo.
            </Typography>
            <Button variant="ghost" className="bg-on-camera" onPress={() => router.back()}>
              <Button.Label className="text-camera">Back</Button.Label>
            </Button>
          </>
        )}
      </View>
    );
  }

  const { outline } = start;
  return (
    <View className="flex-1 gap-4 bg-camera pt-safe-offset-2 pb-safe-offset-4">
      <View className="flex-row items-center gap-3 px-4">
        <Button
          variant="ghost"
          accessibilityHint="Goes back. The crop does not change."
          className="bg-camera-control"
          isDisabled={isApplying}
          onPress={() => router.back()}
        >
          <Button.Label className="text-on-camera">Cancel</Button.Label>
        </Button>
        <Typography weight="bold" accessibilityRole="header" className="flex-1 text-on-camera">
          Crop
        </Typography>
      </View>

      {start.noOutlineFound ? (
        <Typography className="px-4 text-on-camera">{NO_OUTLINE}</Typography>
      ) : null}

      <GestureDetector gesture={pan}>
        <View
          accessible
          role="img"
          accessibilityLabel="The photo of the page with the crop lines."
          className="flex-1"
          onLayout={onLayout}
        >
          {rect ? (
            <>
              <TurnedPicture uri={start.pictureUri} rect={rect} rotation={start.rotation} />
              <CropOverlay quad={quad} active={active} snapped={snapped} rect={rect} />
            </>
          ) : null}
        </View>
      </GestureDetector>

      <View className="flex-row flex-wrap gap-2 px-4">
        <ControlButton
          label="Reset"
          hint="Sets the crop to the full photo."
          icon={{ ios: "arrow.counterclockwise", android: "restart_alt" }}
          isDisabled={isApplying || rect === null}
          onPress={onReset}
        />
        {outline ? (
          <ControlButton
            label="Use page edges"
            hint="Sets the crop to the page edges that the app found."
            icon={{ ios: "viewfinder", android: "crop_free" }}
            isDisabled={isApplying || rect === null}
            onPress={() => onUseOutline(outline, start)}
          />
        ) : null}
      </View>

      <View accessibilityLiveRegion="polite" className="px-4">
        {hasFailed ? (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{NOT_APPLIED.title}</Alert.Title>
              <Alert.Description>{NOT_APPLIED.detail}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : null}
      </View>

      <View className="px-4">
        <Button
          variant="ghost"
          accessibilityHint="Makes the page again with this crop."
          className="bg-on-camera"
          isDisabled={isApplying || rect === null}
          onPress={() => void onApply(start)}
        >
          {isApplying ? <Spinner size="sm" /> : null}
          <Button.Label className="text-camera">Apply</Button.Label>
        </Button>
      </View>
    </View>
  );
}
