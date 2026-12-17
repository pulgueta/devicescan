import { useLocalSearchParams } from "expo-router";

import { ScanFab } from "@/capture/ui/scan-fab";
import { LibraryScreen } from "@/library/ui/library-screen";

export default function LibraryRoute() {
  const { deleted } = useLocalSearchParams<{ deleted?: string }>();
  return (
    <>
      <LibraryScreen key={deleted} documentDeleted={!!deleted} />
      <ScanFab />
    </>
  );
}
