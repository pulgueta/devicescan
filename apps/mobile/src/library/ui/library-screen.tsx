import { Stack } from "expo-router";
import { SearchField } from "heroui-native/search-field";
import { TagGroup } from "heroui-native/tag-group";
import { Typography } from "heroui-native/text";
import { useEffect, useState } from "react";
import { FlatList, View } from "react-native";

import { listRows } from "@/composition-root";
import { ThemedSymbol } from "@/shared/ui/themed-symbol";

import type { LibraryFilter, LibraryRow } from "../application/library-rows";
import { DocumentRow } from "./document-row";

type DocTypeFilter = LibraryFilter["docType"];

const isAndroid = process.env.EXPO_OS === "android";

const filters: { id: DocTypeFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "receipt", label: "Receipts" },
  { id: "letter", label: "Letters" },
  { id: "id", label: "ID" },
];

function useLibraryRows(docType: DocTypeFilter, query: string) {
  const [rows, setRows] = useState<LibraryRow[]>();

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const next = await listRows({ docType, query });
      if (isCurrent) setRows(next);
    };
    void load();

    return () => {
      isCurrent = false;
    };
  }, [docType, query]);

  return rows;
}

type HeaderProps = {
  docType: DocTypeFilter;
  onDocTypeChange: (docType: DocTypeFilter) => void;
  query: string;
  onQueryChange: (query: string) => void;
};

function LibraryHeader({ docType, onDocTypeChange, query, onQueryChange }: HeaderProps) {
  return (
    <View className="gap-4 px-4 pb-4 android:pt-2">
      {isAndroid ? (
        <SearchField value={query} onChange={onQueryChange}>
          <SearchField.Group>
            <SearchField.SearchIcon />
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

export function LibraryScreen() {
  const [docType, setDocType] = useState<DocTypeFilter>("all");
  const [query, setQuery] = useState("");
  const rows = useLibraryRows(docType, query);

  return (
    <>
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="pb-4 android:pt-safe android:pb-28"
        data={rows}
        keyExtractor={(row) => row.id}
        renderItem={({ item, index }) => (
          <DocumentRow {...item} isFirst={index === 0} isLast={index === (rows?.length ?? 0) - 1} />
        )}
        ListHeaderComponent={
          <LibraryHeader
            docType={docType}
            onDocTypeChange={setDocType}
            query={query}
            onQueryChange={setQuery}
          />
        }
        ListEmptyComponent={
          rows ? <Typography className="px-4">No documents match.</Typography> : undefined
        }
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
