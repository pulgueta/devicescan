import { useLocalSearchParams } from "expo-router";

import { DocumentCropScreen } from "@/capture/ui/crop-document";

export default function CropRoute() {
  const { id, pageId } = useLocalSearchParams<{ id: string; pageId: string }>();

  return <DocumentCropScreen id={id} pageId={pageId} />;
}
