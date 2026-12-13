import { useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect } from "react";

import { cropPage, openPageCrop } from "@/composition-root";

import type { CropCorners, Size } from "../application/crop-page";
import { useBatch } from "./batch-strip";
import { CropScreen } from "./crop-screen";

/**
 * The crop editor for a page of the open batch, on the review screen. With no page, or a page that
 * is not in the batch, it shows nothing and goes back.
 */
export function BatchCropScreen({ pageId }: { pageId: string | undefined }) {
  const router = useRouter();
  const navigation = useNavigation();
  const [batch] = useBatch();
  const documentId = batch?.documentId;
  const isInBatch = pageId !== undefined && batch?.pages.some((page) => page.id === pageId);

  useEffect(() => {
    // Wait for the batch, except when no page was given.
    if (isInBatch || (pageId !== undefined && batch === undefined)) return;
    // The batch comes after a read: a screen that is not focused must not go back, because the
    // back would close the screen below.
    if (!navigation.isFocused()) return;
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [batch, isInBatch, navigation, pageId, router]);

  // The editor opens again when these functions change: they change only with the page.
  const open = useCallback(
    () => openPageCrop(documentId ?? "", pageId ?? ""),
    [documentId, pageId],
  );
  const apply = useCallback(
    (quad: CropCorners, source: Size) => cropPage(documentId ?? "", pageId ?? "", quad, source),
    [documentId, pageId],
  );

  return isInBatch && documentId ? <CropScreen open={open} apply={apply} /> : null;
}
