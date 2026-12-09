import { Stack } from "expo-router";
import { Typography } from "heroui-native/text";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";

import { getDocument } from "@/composition-root";
import { EmptyState } from "@/shared/ui/empty-state";

import type { DocumentDetail } from "../application/document-detail";
import { DocumentToolbar } from "./document-toolbar";
import { RoutingSlip } from "./routing-slip";

// `undefined` while the document loads, `null` when the phone does not have it.
function useDocument(id: string) {
  const [document, setDocument] = useState<DocumentDetail | null>();

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const next = await getDocument(id);
      if (isCurrent) setDocument(next);
    };
    void load();

    return () => {
      isCurrent = false;
    };
  }, [id]);

  return document;
}

export function DocumentScreen({ id }: { id: string }) {
  const document = useDocument(id);

  if (document === undefined) return null;
  if (document === null) return <EmptyState message="This document is not on this phone." />;

  return (
    <>
      <Stack.Screen options={{ title: document.title }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 p-4 android:pb-32"
      >
        <View className="items-center gap-2">
          <View
            accessible
            role="img"
            accessibilityLabel={`Page ${document.pagePosition}`}
            className="aspect-3/4 w-36 rounded-sm border border-border bg-page"
          />
          <Typography type="body-sm">{document.pagePosition}</Typography>
        </View>
        <RoutingSlip steps={document.steps} closingLine={document.closingLine} />
      </ScrollView>
      <DocumentToolbar />
    </>
  );
}
