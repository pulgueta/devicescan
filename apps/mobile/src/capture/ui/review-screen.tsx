import { useLocalSearchParams, useFocusEffect, usePreventRemove, useRouter } from "expo-router";
import { Alert } from "heroui-native/alert";
import { Button } from "heroui-native/button";
import { Spinner } from "heroui-native/spinner";
import { Typography } from "heroui-native/text";
import { Activity, useCallback, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { AccessibilityInfo, Image, View } from "react-native";

import {
  deletePage,
  filterBatch,
  keepPage,
  movePage,
  openFilterPreview,
  rotatePage,
  saveCurrentBatch,
} from "@/composition-root";
import { usePageImage } from "@/library/ui/document-screen";
import { ThemedSymbol } from "@/shared/ui/themed-symbol";

import type { Batch, BatchPage } from "../application/batch";
import { QUEUED_ANNOUNCEMENT } from "../application/guidance-speech";
import { importSummary } from "../application/import-images";
import {
  dropPage,
  hidePage,
  pageLabel,
  pageLabelOf,
  reviewView,
  undoHide,
} from "../application/review-state";
import type { ReviewState } from "../application/review-state";
import { BatchStrip, useBatch, useLastPageImage } from "./batch-strip";
import { ROW_BUTTON } from "./crop-screen";
import { FILTER_FAILED, FILTER_NOT_OPENED, PREVIEW_FAILED, FilterPanel } from "./filter-panel";
import { useFilterPreview } from "./use-filter-preview";

const NOT_SAVED = {
  title: "The pages were not saved",
  detail: "The pages are still in the batch.",
};
const NOT_KEPT = {
  title: "The app could not remove the warning",
  detail: "The page did not change.",
};
const NOT_ROTATED = { title: "The page was not rotated", detail: "The page did not change." };
const NOT_MOVED = { title: "The page was not moved", detail: "The order did not change." };
const NOT_DELETED = {
  title: "The page was not deleted",
  detail: "The page is still in the batch.",
};
const NOT_OPENED = { title: "The camera did not open", detail: "The batch did not change." };
const CROP_NOT_OPENED = { title: "The crop did not open", detail: "The page did not change." };
const NO_OUTLINE = "The app did not find the page edges. Set the crop.";
const TRY_AGAIN = "Try again.";
const SAVED = "Document saved.";
const DELETED = "Page deleted.";
const ROTATED = "Page rotated.";
// The undo message stays this long, or until the person acts while a screen reader is on.
const UNDO_MS = 5000;

type Failure = { title: string; detail: string };
type Icon = ComponentProps<typeof ThemedSymbol>["name"];
/** After a change: read the batch again, leave the screen, or nothing (no stored change). */
type AfterChange = "reload" | "leave" | "none";
/**
 * The delete that waits for the undo message. `pages` are the pages that the delete change got, for
 * the place of the page after an undo. `timer` ends the message; none while a screen reader is on.
 */
type PendingDelete = {
  documentId: string;
  pageId: string;
  pages: readonly BatchPage[];
  timer: ReturnType<typeof setTimeout> | undefined;
};

/** Show the result here when single mode opens the review without a stop on the camera. */
function ImportMessage() {
  const { imported, skipped, stopped } = useLocalSearchParams<{
    imported?: string;
    skipped?: string;
    stopped?: string;
  }>();
  const [closed, setClosed] = useState(false);
  const done = Number(imported);
  const missed = Number(skipped);
  if (
    closed ||
    !Number.isInteger(done) ||
    done < 1 ||
    !Number.isInteger(missed) ||
    missed < 0 ||
    done + missed > 100
  )
    return null;
  return (
    <View className="px-4">
      <Alert className="items-center">
        <Alert.Content>
          <Alert.Title>{importSummary(done, missed, stopped === "1")}</Alert.Title>
        </Alert.Content>
        <Button variant="ghost" onPress={() => setClosed(true)}>
          <Button.Label>Close</Button.Label>
        </Button>
      </Alert>
    </View>
  );
}

/** The selected page, large. The image is decrypted in memory, not on the disk. */
function ReviewPage({
  name,
  label,
  preview,
}: {
  name: string;
  label: string;
  preview: string | undefined;
}) {
  const image = usePageImage(name);
  const uri = useLastPageImage(preview ?? image);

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

/** A round icon button of the top row. */
function IconButton({
  label,
  hint,
  icon,
  isDisabled,
  onPress,
}: {
  label: string;
  hint?: string;
  icon: Icon;
  isDisabled: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      isIconOnly
      variant="ghost"
      accessibilityLabel={label}
      accessibilityHint={hint}
      className="rounded-full bg-camera-control"
      isDisabled={isDisabled}
      onPress={onPress}
    >
      <ThemedSymbol name={icon} size={22} tintColorClassName="accent-on-camera" />
    </Button>
  );
}

/** A button of the action row: an icon and a label. */
function ActionButton({
  label,
  hint,
  icon,
  isDisabled,
  isWorking = false,
  onPress,
}: {
  label: string;
  hint: string;
  icon: Icon;
  isDisabled: boolean;
  isWorking?: boolean;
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
      {isWorking ? (
        <Spinner size="sm" />
      ) : (
        <ThemedSymbol
          name={icon}
          size={20}
          tintColorClassName="accent-on-camera"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      )}
      <Button.Label className="text-on-camera">{label}</Button.Label>
    </Button>
  );
}

// Android reads the live region around the message. iOS needs an announcement.
function announceFailure(failure: Failure) {
  if (process.env.EXPO_OS === "ios") {
    AccessibilityInfo.announceForAccessibility(`${failure.title}. ${failure.detail} ${TRY_AGAIN}`);
  }
}

function announce(text: string) {
  AccessibilityInfo.announceForAccessibilityWithOptions(text, QUEUED_ANNOUNCEMENT);
}

/**
 * The review screen of the open batch: the selected page, its actions (Retake, Rotate, Crop,
 * Filter, Delete, Move left and Move right), the strip and Save. For a page with no outline that the
 * detector found, a message asks for a crop (Q20); Save stays available. It opens at `pageId`, or at the first page. Back
 * goes to the camera, to add pages. Save makes the batch a document, and the document screen
 * replaces the scan screens.
 *
 * One change runs at a time: while it runs, the controls that change the batch are disabled. A
 * deleted page is hidden at once, with the message "Page deleted." and "Undo" in a row of the
 * screen, below the page (a message on top of the screen would cover the controls). The delete is
 * committed when the message goes, before the next change, or when the screen closes. When the app
 * stops before that, the page is in the batch at the next start. After the last delete, the
 * review stays open with the message "There are no pages to review." and "Back to camera".
 */
export function ReviewScreen({ pageId }: { pageId: string | undefined }) {
  const router = useRouter();
  const [batch, , reload] = useBatch();
  const [state, setState] = useState<ReviewState>({ selectedId: pageId, hiddenId: null });
  const [isBusy, setIsBusy] = useState(false);
  const [working, setWorking] = useState<"rotate" | "filter" | "save" | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const clearFailure = useCallback(() => setFailure(null), []);
  const preview = useFilterPreview(openFilterPreview, filterBatch, clearFailure, () => {
    setFailure(PREVIEW_FAILED);
    announceFailure(PREVIEW_FAILED);
  });
  const { panel } = preview;
  usePreventRemove(panel !== null, preview.cancel);
  // The page of the undo message, or null when the message does not show.
  const [undoId, setUndoId] = useState<string | null>(null);
  // Two presses in one frame come before the render that disables the controls. The ref stops the
  // second.
  const busy = useRef(false);
  const pending = useRef<PendingDelete | null>(null);
  // The order of a drag while its change runs: the screen shows it at once. The screen then shows
  // the stored order again (the new order, or the old order after a failure).
  const [dropped, setDropped] = useState<{ pageId: string; to: number } | null>(null);

  let pages = batch?.pages ?? [];
  if (dropped !== null) pages = dropPage(pages, state, dropped.pageId, dropped.to);
  const view = reviewView(pages, state);
  const { page } = view;
  const warning = view.needsCrop ? NO_OUTLINE : view.qualityWarning;

  /**
   * Commits the delete that waits, then reads the batch again. Gives the new pages, `undefined`
   * when no delete waits, or `null` when the delete failed (the page then shows again).
   */
  const commitDelete = async (): Promise<readonly BatchPage[] | undefined | null> => {
    const waiting = pending.current;
    if (waiting === null) return undefined;
    pending.current = null;
    clearTimeout(waiting.timer);
    setUndoId(null);
    try {
      await deletePage(waiting.documentId, waiting.pageId);
    } catch (error) {
      if (__DEV__) console.warn(`DELETE_PAGE failed: ${String(error)}`);
      setState((current) => (current.hiddenId === waiting.pageId ? undoHide(current) : current));
      setFailure(NOT_DELETED);
      announceFailure(NOT_DELETED);
      return null;
    }
    return (await reload())?.pages ?? [];
  };

  /**
   * Runs one change of the batch after the delete that waits. `change` gets the pages after that
   * delete. Gives the batch that the screen read after the change, or `undefined`.
   */
  const runChange = async (
    change: (current: readonly BatchPage[]) => Promise<AfterChange>,
    failed: Failure,
  ): Promise<Batch | null | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    setIsBusy(true);
    setFailure(null);
    let after: AfterChange = "reload";
    try {
      const committed = await commitDelete();
      if (committed === null) {
        after = "none";
        return undefined;
      }
      after = await change(committed ?? pages);
    } catch (error) {
      if (__DEV__) console.warn(`REVIEW_CHANGE failed: ${String(error)}`);
      setFailure(failed);
      announceFailure(failed);
    } finally {
      busy.current = false;
      setIsBusy(false);
      setWorking(null);
    }
    return after === "reload" ? reload() : undefined;
  };

  // The person leaves the screen with a system back (the gesture or the Android back button): the
  // delete that waits is committed when the screen loses the focus. The router sends the blur of
  // this screen before the focus of the camera, thus the delete is in the queue before the camera
  // reads the batch again (`getBatch` waits for it).
  useFocusEffect(
    useCallback(
      () => () => {
        const waiting = pending.current;
        if (waiting === null) return;
        pending.current = null;
        clearTimeout(waiting.timer);
        setUndoId(null);
        deletePage(waiting.documentId, waiting.pageId).catch((error: unknown) => {
          // The page stays in the batch.
          if (__DEV__) console.warn(`DELETE_PAGE failed: ${String(error)}`);
        });
      },
      [],
    ),
  );

  const onUndo = (deletedId: string) => {
    const waiting = pending.current;
    if (waiting?.pageId !== deletedId) return;
    pending.current = null;
    clearTimeout(waiting.timer);
    setUndoId(null);
    setState(undoHide);
    // The pages of the delete change: an earlier delete can be committed after this render.
    const label = pageLabelOf(waiting.pages, deletedId);
    if (label !== undefined) announce(`${label}.`);
  };

  // The time for Undo ended. commitDelete reads the batch again. Stay here even if it is empty.
  const onUndoTimeEnded = async () => {
    if (pending.current === null) return;
    await runChange(async () => "none", NOT_DELETED);
  };

  const onDelete = (documentId: string, deletedId: string) =>
    runChange(async (current) => {
      setState((before) => hidePage(current, before, deletedId));
      const hasScreenReader = await AccessibilityInfo.isScreenReaderEnabled().catch(() => false);
      pending.current = {
        documentId,
        pageId: deletedId,
        pages: current,
        // With a screen reader the message stays: the person needs time to find "Undo".
        timer: hasScreenReader ? undefined : setTimeout(() => void onUndoTimeEnded(), UNDO_MS),
      };
      setUndoId(deletedId);
      announce(DELETED);
      return "none";
    }, NOT_DELETED);

  const onRotate = (documentId: string, rotatedId: string) =>
    runChange(async () => {
      setWorking("rotate");
      await rotatePage(documentId, rotatedId);
      announce(ROTATED);
      return "reload";
    }, NOT_ROTATED);

  const onMove = (documentId: string, movedId: string, offset: number) =>
    runChange(async (current) => {
      const visible = current.filter((item) => item.id !== state.hiddenId);
      const index = visible.findIndex((item) => item.id === movedId);
      await movePage(documentId, movedId, offset);
      announce(`${pageLabel(index + offset, visible.length)}.`);
      return "reload";
    }, NOT_MOVED);

  // A drag in the strip ended at a new place. It is the same change as a move with the buttons:
  // the open delete is committed first, then the order is stored, and the screen reader hears the
  // new place.
  const onDrop = (documentId: string, droppedId: string, offset: number) => {
    if (busy.current) return;
    const from = view.visible.findIndex((item) => item.id === droppedId);
    setDropped({ pageId: droppedId, to: from + offset });
    void onMove(documentId, droppedId, offset).finally(() => setDropped(null));
  };

  const onKeep = (documentId: string, selected: BatchPage) =>
    runChange(async () => {
      await keepPage(documentId, selected);
      return "reload";
    }, NOT_KEPT);

  const onRetake = (retakenId: string) =>
    runChange(async () => {
      router.push({ pathname: "/scan/retake", params: { pageId: retakenId } });
      return "none";
    }, NOT_OPENED);

  // The crop editor is a change: the delete that waits is committed first.
  const onCrop = (croppedId: string) =>
    runChange(async () => {
      router.push({ pathname: "/scan/crop", params: { pageId: croppedId } });
      return "none";
    }, CROP_NOT_OPENED);

  const onFilter = (documentId: string, selectedId: string) =>
    runChange(async () => {
      setWorking("filter");
      await preview.open(documentId, selectedId);
      return "none";
    }, FILTER_NOT_OPENED);

  const onApply = () =>
    runChange(async () => {
      if (await preview.apply(reload)) announce("Filter applied to all pages.");
      return "none";
    }, FILTER_FAILED);

  const onSave = (documentId: string) =>
    runChange(async () => {
      setWorking("save");
      await saveCurrentBatch(documentId);
      announce(SAVED);
      // The root stack replaces the scan route (the camera and this screen) with the document.
      router.replace({ pathname: "/document/[id]", params: { id: documentId } });
      return "leave";
    }, NOT_SAVED);

  const onBack = () =>
    runChange(async () => {
      router.back();
      return "leave";
    }, NOT_OPENED);

  let pageArea: ReactNode = null;
  if (page) {
    pageArea = (
      <ReviewPage
        key={page.id}
        name={page.imageFile}
        label={
          panel?.picture
            ? `Preview of page ${view.index + 1} of ${view.visible.length}`
            : view.label
        }
        preview={panel?.picture?.uri}
      />
    );
  } else if (batch !== undefined) {
    pageArea = (
      <Typography className="text-center text-on-camera">There are no pages to review.</Typography>
    );
  }

  return (
    <View className="flex-1 gap-4 bg-camera pt-safe-offset-2 pb-safe-offset-4">
      <View className="flex-row items-center gap-3 px-4">
        <IconButton
          label="Back to camera"
          hint="Add more pages."
          icon={{ ios: "chevron.left", android: "arrow_back" }}
          isDisabled={isBusy || panel !== null}
          onPress={() => void onBack()}
        />
        <Typography weight="bold" accessibilityRole="header" className="flex-1 text-on-camera">
          {page ? view.label : ""}
        </Typography>
      </View>

      <ImportMessage />
      <View className="flex-1 justify-center px-4">{pageArea}</View>

      {!panel && warning ? (
        <View className="px-4">
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{warning}</Alert.Title>
            </Alert.Content>
          </Alert>
        </View>
      ) : null}

      {undoId === null ? null : (
        <View className="mx-4 flex-row items-center gap-2 rounded-md bg-page py-1 ps-4 pe-1">
          <Typography className="flex-1 text-camera">{DELETED}</Typography>
          <Button variant="ghost" onPress={() => onUndo(undoId)}>
            <Button.Label className="font-semibold text-page-action">Undo</Button.Label>
          </Button>
        </View>
      )}

      {!panel && batch && page ? (
        <View className="flex-row flex-wrap gap-2 px-4">
          <ActionButton
            label="Retake"
            hint="Opens the camera to take this page again."
            icon={{ ios: "camera", android: "photo_camera" }}
            isDisabled={isBusy}
            onPress={() => void onRetake(page.id)}
          />
          {view.qualityWarning ? (
            <ActionButton
              label="Keep page"
              hint="Removes the quality warning for this page."
              icon={{ ios: "checkmark", android: "check" }}
              isDisabled={isBusy}
              onPress={() => void onKeep(batch.documentId, page)}
            />
          ) : null}
          <ActionButton
            label="Rotate"
            hint={
              view.canRotate
                ? "Turns the page clockwise."
                : "Not available. The original photo of this page is deleted."
            }
            icon={{ ios: "rotate.right", android: "rotate_right" }}
            isDisabled={isBusy || !view.canRotate}
            isWorking={working === "rotate"}
            onPress={() => void onRotate(batch.documentId, page.id)}
          />
          <ActionButton
            label="Crop"
            hint={
              view.canCrop
                ? "Opens the editor to set the page edges."
                : "Not available. The original photo of this page is deleted."
            }
            icon={{ ios: "crop", android: "crop" }}
            isDisabled={isBusy || !view.canCrop}
            onPress={() => void onCrop(page.id)}
          />
          <ActionButton
            label="Filter"
            hint={
              view.canCrop
                ? "Opens the filters for all pages."
                : "Not available. The original photo of this page is deleted."
            }
            icon={{ ios: "camera.filters", android: "filter" }}
            isDisabled={isBusy || !view.canCrop}
            isWorking={working === "filter"}
            onPress={() => void onFilter(batch.documentId, page.id)}
          />
          <ActionButton
            label="Delete"
            hint="Removes this page. You can undo it."
            icon={{ ios: "trash", android: "delete" }}
            isDisabled={isBusy}
            onPress={() => void onDelete(batch.documentId, page.id)}
          />
          <ActionButton
            label="Move left"
            hint="Moves this page one place to the left."
            icon={{ ios: "arrow.left", android: "arrow_back" }}
            isDisabled={isBusy || !view.canMoveLeft}
            onPress={() => void onMove(batch.documentId, page.id, -1)}
          />
          <ActionButton
            label="Move right"
            hint="Moves this page one place to the right."
            icon={{ ios: "arrow.right", android: "arrow_forward" }}
            isDisabled={isBusy || !view.canMoveRight}
            onPress={() => void onMove(batch.documentId, page.id, 1)}
          />
        </View>
      ) : null}

      {/* Keep each tile and its image while the filter panel hides the strip. */}
      {batch && view.visible.length > 0 ? (
        <Activity mode={panel ? "hidden" : "visible"}>
          <BatchStrip
            pages={view.visible}
            selectedId={page?.id}
            hint="Shows this page."
            isDisabled={isBusy}
            onSelect={(selectedId) => setState((current) => ({ ...current, selectedId }))}
            onMove={(movedId, offset) => void onMove(batch.documentId, movedId, offset)}
            onDrop={(droppedId, offset) => onDrop(batch.documentId, droppedId, offset)}
          />
        </Activity>
      ) : null}

      <View accessibilityLiveRegion="polite" className="px-4">
        {failure ? (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{failure.title}</Alert.Title>
              <Alert.Description>{`${failure.detail} ${TRY_AGAIN}`}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : null}
      </View>

      {panel ? (
        <FilterPanel
          panel={panel}
          isApplying={isBusy}
          onChange={preview.change}
          onCancel={preview.cancel}
          onApply={() => void onApply()}
        />
      ) : batch ? (
        <View className="px-4">
          <Button
            variant="ghost"
            className="bg-on-camera"
            isDisabled={isBusy || !view.canSave}
            onPress={() => void onSave(batch.documentId)}
          >
            {working === "save" ? <Spinner size="sm" /> : null}
            <Button.Label className="text-camera">Save</Button.Label>
          </Button>
        </View>
      ) : null}
    </View>
  );
}
