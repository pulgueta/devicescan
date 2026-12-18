import { Stack, useFocusEffect, useRouter } from "expo-router";
import { Button } from "heroui-native/button";
import { Typography } from "heroui-native/text";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Image, ScrollView, View } from "react-native";

import { deleteDocument, getDocument, getPageImage } from "@/composition-root";
import { EmptyState } from "@/shared/ui/empty-state";
import { ThemedSymbol } from "@/shared/ui/themed-symbol";

import type { DocumentDetail, DocumentPage } from "../application/document-detail";
import { pageLabel, pageSelection } from "../application/page-selection";
import { deleteDocumentText } from "../application/storage-text";
import { DeleteDialog } from "./delete-dialog";
import { DocumentToolbar } from "./document-toolbar";
import { LIBRARY_NOT_OPEN } from "./library-messages";
import { RoutingSlip } from "./routing-slip";

// `undefined` while the document loads, `null` when the phone does not have it, "failed" when the
// library does not open.
function useDocument(id: string) {
  const [document, setDocument] = useState<DocumentDetail | null | "failed">();

  const [selectedId, select] = useState<string>();
  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      const load = async () => {
        const next = await getDocument(id).catch(() => "failed" as const);
        if (!isCurrent) return;
        setDocument(next);
        if (next && next !== "failed") {
          select((current) => pageSelection(next.pages, current).pageId);
        }
      };
      void load();

      return () => {
        isCurrent = false;
      };
    }, [id]),
  );

  return { document, selectedId, select };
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

/** The image is decrypted in memory and never written to the disk as a plain file. */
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

function PagePager({
  pages,
  selection,
  select,
}: {
  pages: DocumentPage[];
  selection: ReturnType<typeof pageSelection>;
  select: (id: string) => void;
}) {
  const list = useRef<FlatList<DocumentPage>>(null);
  const [width, setWidth] = useState(0);
  const { index, previous, next, position } = selection;

  // A change of the page order or the width can move the selected page.
  useEffect(() => {
    if (width > 0) list.current?.scrollToIndex({ index, animated: false });
  }, [index, width]);

  const show = (target: number | null) => {
    const page = target === null ? undefined : pages[target];
    if (page) select(page.id);
  };

  return (
    <View className="gap-2" onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      {width > 0 ? (
        <FlatList
          ref={list}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          data={pages}
          keyExtractor={(page) => page.id}
          initialScrollIndex={index}
          initialNumToRender={1}
          windowSize={3}
          getItemLayout={(_, i) => ({ index: i, length: width, offset: width * i })}
          onMomentumScrollEnd={({ nativeEvent }) =>
            show(Math.round(nativeEvent.contentOffset.x / width))
          }
          renderItem={({ item, index: i }) => (
            // oxlint-disable-next-line react/forbid-component-props -- Each page must fit the measured width of the pager.
            <View className="items-center" style={{ width }}>
              <PageImage name={item.imageFile} label={pageLabel(i, pages.length)} />
            </View>
          )}
        />
      ) : null}
      <View className="flex-row items-center justify-center gap-2">
        <Button
          isIconOnly
          variant="ghost"
          accessibilityLabel="Previous page"
          isDisabled={previous === null}
          onPress={() => show(previous)}
        >
          <ThemedSymbol
            name={{ ios: "chevron.left", android: "chevron_left" }}
            size={22}
            tintColorClassName="accent-foreground"
          />
        </Button>
        <Typography type="body-sm">{position}</Typography>
        <Button
          isIconOnly
          variant="ghost"
          accessibilityLabel="Next page"
          isDisabled={next === null}
          onPress={() => show(next)}
        >
          <ThemedSymbol
            name={{ ios: "chevron.right", android: "chevron_right" }}
            size={22}
            tintColorClassName="accent-foreground"
          />
        </Button>
      </View>
    </View>
  );
}

export function DocumentScreen({ id }: { id: string }) {
  const router = useRouter();
  const { document, selectedId, select } = useDocument(id);

  const [isAsking, setIsAsking] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  async function remove() {
    setHasFailed(false);
    try {
      await deleteDocument(id);
    } catch {
      setHasFailed(true);
      return;
    }
    setIsAsking(false);
    router.dismissTo({ pathname: "/", params: { deleted: id } });
  }

  if (document === undefined) return null;
  if (document === null) return <EmptyState message="This document is not on this phone." />;
  if (document === "failed") return <EmptyState message={LIBRARY_NOT_OPEN} />;

  const selection = pageSelection(document.pages, selectedId);
  const { pageId, position, canCrop, canFilter } = selection;

  return (
    <>
      <Stack.Screen options={{ title: document.title }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 p-4 android:pb-32"
      >
        {pageId ? <PagePager pages={document.pages} selection={selection} select={select} /> : null}
        <RoutingSlip steps={document.steps} closingLine={document.closingLine} />
      </ScrollView>
      <DeleteDialog
        isOpen={isAsking}
        title="Delete this document?"
        description={deleteDocumentText(document.pages.length)}
        keepLabel="Keep document"
        deleteLabel="Delete document"
        busyLabel="Deleting document."
        error={hasFailed ? "The document was not deleted. Try again." : undefined}
        onClose={() => setIsAsking(false)}
        onDelete={remove}
      />
      <DocumentToolbar
        onDelete={() => {
          setHasFailed(false);
          setIsAsking(true);
        }}
        cropHint={selection.cropHint}
        filterHint={selection.filterHint}
        onShare={() => router.push({ pathname: "./export", params: { id } })}
        onCrop={
          canCrop && pageId
            ? () => router.push({ pathname: "./crop", params: { id, pageId } })
            : undefined
        }
        onFilter={
          canFilter && pageId
            ? () => router.push({ pathname: "./filter", params: { id, pageId, position } })
            : undefined
        }
      />
    </>
  );
}
