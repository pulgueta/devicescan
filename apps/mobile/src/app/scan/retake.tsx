import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";

import { ScanScreen } from "@/capture/ui/scan-screen";

export default function RetakeRoute() {
  const router = useRouter();
  const { pageId } = useLocalSearchParams<{ pageId?: string }>();

  // With no page to retake, the route shows nothing and goes back: a camera in the normal mode must
  // not open on the review.
  useEffect(() => {
    if (pageId) return;
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [pageId, router]);

  return pageId ? <ScanScreen retakeOf={pageId} /> : null;
}
