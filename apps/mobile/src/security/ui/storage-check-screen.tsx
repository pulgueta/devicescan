import { Stack } from "expo-router";
import { Chip } from "heroui-native/chip";
import { Spinner } from "heroui-native/spinner";
import { Typography } from "heroui-native/text";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";

import { checkStorage } from "@/composition-root";

import type { StorageCheckItem } from "../application/storage-check";

function useStorageCheck() {
  const [items, setItems] = useState<StorageCheckItem[]>();

  useEffect(() => {
    let isCurrent = true;
    const run = async () => {
      const result = await checkStorage().catch((error: unknown): StorageCheckItem[] => [
        {
          label: "Runs the check",
          pass: false,
          value: error instanceof Error ? error.message : String(error),
        },
      ]);
      // The Metro log shows this line. A device test reads the result from it.
      console.log(`STORAGE_CHECK ${JSON.stringify(result)}`);
      if (isCurrent) setItems(result);
    };
    void run();

    return () => {
      isCurrent = false;
    };
  }, []);

  return items;
}

function CheckRow({ label, pass, value }: StorageCheckItem) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}. ${pass ? "Pass" : "Fail"}. ${value}.`}
      className="gap-1 rounded-md bg-surface p-4"
    >
      <View className="flex-row items-center justify-between gap-3">
        <Typography weight="semibold" className="flex-1">
          {label}
        </Typography>
        <Chip variant="soft" size="sm" color={pass ? "success" : "danger"}>
          <Chip.Label>{pass ? "Pass" : "Fail"}</Chip.Label>
        </Chip>
      </View>
      <Typography type="body-sm" className="text-muted">
        {value}
      </Typography>
    </View>
  );
}

/** A development screen that proves the encrypted database on this device. */
export function StorageCheckScreen() {
  const items = useStorageCheck();

  return (
    <>
      <Stack.Screen options={{ title: "Storage check", headerBackButtonDisplayMode: "minimal" }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerClassName="gap-3 p-4">
        {items === undefined ? (
          <View className="flex-row items-center gap-3">
            <Spinner />
            <Typography>Checking the storage…</Typography>
          </View>
        ) : (
          items.map((item) => <CheckRow key={item.label} {...item} />)
        )}
      </ScrollView>
    </>
  );
}
