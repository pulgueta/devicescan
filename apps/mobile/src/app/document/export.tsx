import { useLocalSearchParams } from "expo-router";

import { ExportSheet } from "@/export/ui/export-sheet";

export default function ExportRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();

  return <ExportSheet id={id} />;
}
