import { useIsFocused } from "expo-router";
import { Button } from "heroui-native/button";
import { Spinner } from "heroui-native/spinner";
import { Typography } from "heroui-native/text";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";

import { deleteOriginals, originalsSpace } from "@/composition-root";

import { originalsResult, originalsView } from "../application/storage-text";
import { DeleteDialog, DeleteResult } from "./delete-dialog";

const DELETE = "Delete original photos";

function OriginalPhotos() {
  const [bytes, setBytes] = useState<number | null>();
  const [isAsking, setIsAsking] = useState(false);
  const [result, setResult] = useState<{ bytes: number } | null>();
  const view = originalsView(bytes);

  useEffect(() => {
    if (bytes !== undefined) return undefined;
    let current = true;
    async function load() {
      const next = await originalsSpace().catch(() => null);
      if (current) setBytes(next);
    }
    void load();
    return () => {
      current = false;
    };
  }, [bytes]);

  async function remove() {
    const removed = await deleteOriginals().catch(() => null);
    setIsAsking(false);
    setResult(removed);
    if (removed) setBytes(undefined);
  }

  return (
    <>
      <Typography weight="medium">Original photos</Typography>
      {view.kind === "loading" ? (
        <Spinner accessibilityLabel={view.text} />
      ) : (
        <Typography color="muted">{view.text}</Typography>
      )}
      {view.kind === "failed" ? (
        <Button onPress={() => setBytes(undefined)}>Try again</Button>
      ) : null}
      {result !== undefined ? (
        <DeleteResult text={originalsResult(result)} failed={result === null} />
      ) : null}
      {view.kind === "ready" ? (
        <Button
          variant="danger"
          isDisabled={isAsking}
          onPress={() => {
            setResult(undefined);
            setIsAsking(true);
          }}
        >
          {DELETE}
        </Button>
      ) : null}
      <DeleteDialog
        isOpen={isAsking}
        title="Delete original photos?"
        description="Your saved pages stay as they are. After this, you cannot change their crop, filter or rotation. You cannot get the original photos back."
        keepLabel="Keep original photos"
        deleteLabel={DELETE}
        busyLabel="Deleting original photos."
        onClose={() => setIsAsking(false)}
        onDelete={remove}
      />
    </>
  );
}

export function StorageScreen() {
  const isFocused = useIsFocused();
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-4 p-4 android:pb-28"
    >
      <Typography type="h4" accessibilityRole="header">
        Storage
      </Typography>
      {isFocused ? <OriginalPhotos /> : null}
    </ScrollView>
  );
}
