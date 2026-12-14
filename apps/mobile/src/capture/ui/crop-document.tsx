import { useCallback } from "react";

import { cropDocumentPage, openDocumentCrop } from "@/composition-root";

import type { CropCorners, Size } from "../application/crop-page";
import { CropScreen } from "./crop-screen";

export function DocumentCropScreen({ id, pageId }: { id: string; pageId: string }) {
  const open = useCallback(() => openDocumentCrop(id, pageId), [id, pageId]);
  const apply = useCallback(
    (quad: CropCorners, source: Size) => cropDocumentPage(id, pageId, quad, source),
    [id, pageId],
  );

  return <CropScreen open={open} apply={apply} />;
}
