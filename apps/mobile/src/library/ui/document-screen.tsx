import { Stack } from "expo-router";
import { Typography } from "heroui-native/text";
import { useEffect, useState } from "react";
import { Image, ScrollView, View } from "react-native";

import { getDocument, getPageImage } from "@/composition-root";
import { EmptyState } from "@/shared/ui/empty-state";

import type { DocumentDetail } from "../application/document-detail";
import { DocumentToolbar } from "./document-toolbar";
import { LIBRARY_NOT_OPEN } from "./library-messages";
import { RoutingSlip } from "./routing-slip";

// `undefined` while the document loads, `null` when the phone does not have it, "failed" when the
// library does not open.
function useDocument(id: string) {
  const [document, setDocument] = useState<DocumentDetail | null | "failed">();

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const next = await getDocument(id).catch(() => "failed" as const);
      if (isCurrent) setDocument(next);
    };
    void load();

    return () => {
      isCurrent = false;
    };
  }, [id]);

  return document;
}

// The data URI of the page image, `null` when the page file does not read, or `undefined` while it
// loads or when the document has no page. The URI is kept with its name.
export function usePageImage(name: string | null) {
  const [loaded, setLoaded] = useState<{ name: string; uri: string | null }>();

  useEffect(() => {
    if (name === null) return undefined;
    let isCurrent = true;
    const load = async () => {
      const uri = await getPageImage(name).catch(() => null);
      if (isCurrent) setLoaded({ name, uri });
    };
    void load();

    return () => {
      isCurrent = false;
    };
  }, [name]);

  return loaded !== undefined && loaded.name === name ? loaded.uri : undefined;
}

const pageBox = "aspect-3/4 w-2/3 rounded-sm border border-border bg-page";

/** The first page. The image is decrypted in memory and never written to the disk as a plain file. */
function PageImage({ name, label }: { name: string | null; label: string }) {
  const uri = usePageImage(name);

  if (uri === null) {
    return (
      <View className={`${pageBox} items-center justify-center p-4`}>
        <Typography className="text-center">The app cannot show this page.</Typography>
      </View>
    );
  }
  return uri === undefined ? (
    <View accessible role="img" accessibilityLabel={label} className={pageBox} />
  ) : (
    <Image
      source={{ uri }}
      accessible
      role="img"
      accessibilityLabel={label}
      resizeMode="contain"
      className={pageBox}
    />
  );
}

export function DocumentScreen({ id }: { id: string }) {
  const document = useDocument(id);

  if (document === undefined) return null;
  if (document === null) return <EmptyState message="This document is not on this phone." />;
  if (document === "failed") return <EmptyState message={LIBRARY_NOT_OPEN} />;

  return (
    <>
      <Stack.Screen options={{ title: document.title }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 p-4 android:pb-32"
      >
        <View className="items-center gap-2">
          <PageImage name={document.pageFile} label={`Page ${document.pagePosition}`} />
          <Typography type="body-sm">{document.pagePosition}</Typography>
        </View>
        <RoutingSlip steps={document.steps} closingLine={document.closingLine} />
      </ScrollView>
      <DocumentToolbar />
    </>
  );
}
