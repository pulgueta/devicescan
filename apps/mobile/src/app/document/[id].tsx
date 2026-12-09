import { useLocalSearchParams } from "expo-router";

import { DocumentScreen } from "@/library/ui/document-screen";

export default function DocumentRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();

  return <DocumentScreen id={id} />;
}
