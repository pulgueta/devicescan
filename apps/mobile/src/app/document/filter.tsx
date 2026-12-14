import { useLocalSearchParams } from "expo-router";

import { DocumentFilterScreen } from "@/capture/ui/filter-document";

export default function FilterRoute() {
  const { id, pageId, position } = useLocalSearchParams<{
    id: string;
    pageId: string;
    position: string;
  }>();

  return <DocumentFilterScreen id={id} pageId={pageId} position={position} />;
}
