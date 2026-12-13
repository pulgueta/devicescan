import { useLocalSearchParams } from "expo-router";

import { BatchCropScreen } from "@/capture/ui/crop-batch";

export default function CropRoute() {
  const { pageId } = useLocalSearchParams<{ pageId?: string }>();

  return <BatchCropScreen pageId={pageId} />;
}
