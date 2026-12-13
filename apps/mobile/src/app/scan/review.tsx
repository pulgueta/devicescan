import { useLocalSearchParams } from "expo-router";

import { ReviewScreen } from "@/capture/ui/review-screen";

export default function ReviewRoute() {
  const { pageId } = useLocalSearchParams<{ pageId?: string }>();

  return <ReviewScreen pageId={pageId} />;
}
