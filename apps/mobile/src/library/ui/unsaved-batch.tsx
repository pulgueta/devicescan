import { useFocusEffect, useRouter } from "expo-router";
import { Alert } from "heroui-native/alert";
import { Button } from "heroui-native/button";
import { Dialog } from "heroui-native/dialog";
import { Typography } from "heroui-native/text";
import { useCallback, useState } from "react";
import { View } from "react-native";

import type { Batch } from "@/capture/application/batch";
import { discardCurrentBatch, getBatch } from "@/composition-root";

import { formatUnsavedPages } from "../application/format";

/**
 * The open batch, read again each time the Library shows (also after an app restart: the pages are
 * in the library database). `null` when no batch is open or the library did not open.
 */
function useUnsavedBatch() {
  const [batch, setBatch] = useState<Batch | null>(null);

  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      const load = async () => {
        const next = await getBatch().catch(() => null);
        if (isCurrent) setBatch(next);
      };
      void load();
      return () => {
        isCurrent = false;
      };
    }, []),
  );

  return [batch, setBatch] as const;
}

/**
 * The message for an interrupted batch: "3 pages are not saved." with "Continue" (the camera opens
 * with the batch) and "Discard". A discard asks first, because the pages cannot come back.
 */
export function UnsavedBatch() {
  const router = useRouter();
  const [batch, setBatch] = useUnsavedBatch();
  const [isAsking, setIsAsking] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  if (batch === null || batch.pages.length === 0) return null;
  const isOne = batch.pages.length === 1;

  const discard = async () => {
    try {
      await discardCurrentBatch(batch.documentId);
      setIsAsking(false);
      setBatch(null);
    } catch (error) {
      if (__DEV__) console.warn(`DISCARD_BATCH failed: ${String(error)}`);
      setHasFailed(true);
    }
  };

  return (
    <>
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content className="gap-3">
          <Alert.Title>{formatUnsavedPages(batch.pages.length)}</Alert.Title>
          <View className="flex-row gap-2">
            <Button size="sm" onPress={() => router.push("/scan")}>
              Continue
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onPress={() => {
                setHasFailed(false);
                setIsAsking(true);
              }}
            >
              Discard
            </Button>
          </View>
        </Alert.Content>
      </Alert>
      <Dialog isOpen={isAsking} onOpenChange={setIsAsking}>
        <Dialog.Portal>
          <Dialog.Overlay />
          <Dialog.Content>
            <View className="mb-5 gap-1.5">
              <Dialog.Title>
                {isOne ? "Discard 1 page?" : `Discard ${batch.pages.length} pages?`}
              </Dialog.Title>
              <Dialog.Description>
                {isOne
                  ? "The app deletes this page from the phone. You cannot get it back."
                  : "The app deletes these pages from the phone. You cannot get them back."}
              </Dialog.Description>
              {hasFailed ? (
                <Typography className="text-danger">
                  {isOne ? "The page was not discarded." : "The pages were not discarded."} Try
                  again.
                </Typography>
              ) : null}
            </View>
            <View className="flex-row justify-end gap-3">
              <Button variant="ghost" size="sm" onPress={() => setIsAsking(false)}>
                {isOne ? "Keep page" : "Keep pages"}
              </Button>
              <Button variant="danger" size="sm" onPress={() => void discard()}>
                {isOne ? "Discard page" : "Discard pages"}
              </Button>
            </View>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog>
    </>
  );
}
