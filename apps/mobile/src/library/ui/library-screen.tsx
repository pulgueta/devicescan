import { Stack, useFocusEffect } from "expo-router";
import { SearchField } from "heroui-native/search-field";
import { Spinner } from "heroui-native/spinner";
import { TagGroup } from "heroui-native/tag-group";
import { Typography } from "heroui-native/text";
import { useCallback, useState } from "react";
import { FlatList, View } from "react-native";

import { listRows } from "@/composition-root";
import { ThemedSymbol } from "@/shared/ui/themed-symbol";

import type { LibraryFilter, LibraryRow } from "../application/library-rows";
import { DeleteResult } from "./delete-dialog";
import { DocumentRow } from "./document-row";
import { LIBRARY_NOT_OPEN } from "./library-messages";
import { UnsavedBatch } from "./unsaved-batch";

type DocTypeFilter = LibraryFilter["docType"];

const isAndroid = process.env.EXPO_OS === "android";

const filters: { id: DocTypeFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "receipt", label: "Receipts" },
  { id: "letter", label: "Letters" },
  { id: "id", label: "ID" },
];

// `undefined` while the library opens, `null` when it cannot open.
function useLibraryRows(docType: DocTypeFilter, query: string) {
  const [rows, setRows] = useState<LibraryRow[] | null>();

  // Loads again each time the screen shows, so that a new document is in the list.
  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      const load = async () => {
        const next = await listRows({ docType, query }).catch(() => null);
        if (isCurrent) setRows(next);
      };
      void load();

      return () => {
        isCurrent = false;
      };
    }, [docType, query]),
  );

  return rows;
}

function EmptyList({
  rows,
  docType,
  query,
}: {
  rows: LibraryRow[] | null | undefined;
  docType: DocTypeFilter;
  query: string;
}) {
  if (rows === undefined) {
    return (
      <View className="flex-row items-center gap-3 px-4">
        <Spinner />
        <Typography>Opening your library…</Typography>
      </View>
    );
  }
  if (rows === null) return <Typography className="px-4">{LIBRARY_NOT_OPEN}</Typography>;
  if (docType === "all" && query.trim() === "") {
    return (
      <View className="gap-1 px-4">
        <Typography weight="medium">No documents yet</Typography>
        <Typography color="muted">To add one, tap Scan, then Import.</Typography>
      </View>
    );
  }
  return <Typography className="px-4">No documents match.</Typography>;
}

type HeaderProps = {
  documentDeleted: boolean;
  docType: DocTypeFilter;
  onDocTypeChange: (docType: DocTypeFilter) => void;
  query: string;
  onQueryChange: (query: string) => void;
};

function LibraryHeader({
  documentDeleted,
  docType,
  onDocTypeChange,
  query,
  onQueryChange,
}: HeaderProps) {
  return (
    <View className="gap-4 px-4 pb-4 android:pt-2">
      {documentDeleted ? <DeleteResult text="Document deleted." /> : null}
      <UnsavedBatch />
      {isAndroid ? (
        <SearchField value={query} onChange={onQueryChange}>
          <SearchField.Group>
            {/* The default icon has the label "Search icon". The field has its own label. */}
            <SearchField.SearchIcon>
              <ThemedSymbol
                name={{ android: "search" }}
                size={20}
                tintColorClassName="accent-muted"
                accessible={false}
                importantForAccessibility="no"
              />
            </SearchField.SearchIcon>
            <SearchField.Input
              placeholder="Search documents"
              accessibilityLabel="Search documents"
              className="h-14 rounded-full"
            />
            <SearchField.ClearButton accessibilityLabel="Clear search" />
          </SearchField.Group>
        </SearchField>
      ) : null}
      <TagGroup
        accessibilityLabel="Document type"
        selectionMode="single"
        size="lg"
        selectedKeys={[docType]}
        onSelectionChange={(keys) => {
          const selected = filters.find((filter) => keys.has(filter.id));
          if (selected) onDocTypeChange(selected.id);
        }}
      >
        <TagGroup.List>
          {filters.map((filter) => {
            const isSelected = filter.id === docType;

            return (
              <TagGroup.Item
                key={filter.id}
                id={filter.id}
                hitSlop={6}
                className={isSelected ? "android:bg-default" : "android:bg-surface-secondary"}
              >
                {isAndroid && isSelected ? (
                  <ThemedSymbol
                    name={{ android: "check" }}
                    size={18}
                    tintColorClassName="accent-default-foreground"
                  />
                ) : null}
                <TagGroup.ItemLabel className="android:text-default-foreground">
                  {filter.label}
                </TagGroup.ItemLabel>
              </TagGroup.Item>
            );
          })}
        </TagGroup.List>
      </TagGroup>
    </View>
  );
}

export function LibraryScreen({ documentDeleted }: { documentDeleted: boolean }) {
  const [showResult, setShowResult] = useState(documentDeleted);
  useFocusEffect(useCallback(() => () => setShowResult(false), []));

  const [docType, setDocType] = useState<DocTypeFilter>("all");
  const [query, setQuery] = useState("");
  const rows = useLibraryRows(docType, query);

  return (
    <>
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="pb-4 android:pt-safe android:pb-28"
        data={rows ?? []}
        keyExtractor={(row) => row.id}
        renderItem={({ item, index }) => (
          <DocumentRow {...item} isFirst={index === 0} isLast={index === (rows?.length ?? 0) - 1} />
        )}
        ListHeaderComponent={
          <LibraryHeader
            documentDeleted={showResult}
            docType={docType}
            onDocTypeChange={setDocType}
            query={query}
            onQueryChange={setQuery}
          />
        }
        ListEmptyComponent={<EmptyList rows={rows} docType={docType} query={query} />}
      />
      {isAndroid ? (
        <Stack.Screen options={{ headerShown: false }} />
      ) : (
        <Stack.SearchBar
          placeholder="Search documents"
          placement="stacked"
          hideWhenScrolling={false}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
        />
      )}
    </>
  );
}
