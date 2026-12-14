import { nextRotation } from "../domain/page-rotation";
import { pageWithOriginal, renderBatchPage } from "./render-page";
import type { RenderPageDeps } from "./render-page";

export type RotatePageDeps = RenderPageDeps;

/** Turns a page of the open batch 90 degrees clockwise. The stored crop stays in its first order. */
export async function rotateBatchPage(
  deps: RotatePageDeps,
  documentId: string,
  pageId: string,
): Promise<void> {
  const page = await pageWithOriginal(deps.drafts, documentId, pageId);
  await renderBatchPage(
    deps,
    documentId,
    { ...page, rotation: nextRotation(page.rotation) },
    "rotate",
  );
}
