import { Link } from "expo-router";
import { Button } from "heroui-native/button";

import { EmptyState } from "@/shared/ui/empty-state";

export function LibraryScreen() {
  return (
    <EmptyState message="No documents yet. Tap Scan to make your first PDF.">
      <Link href="/document/sample" asChild>
        <Button variant="secondary">
          <Button.Label>Open sample</Button.Label>
        </Button>
      </Link>
    </EmptyState>
  );
}
