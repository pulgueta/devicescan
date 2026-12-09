import { Stack } from "expo-router";
import { Chip } from "heroui-native/chip";
import { Spinner } from "heroui-native/spinner";
import { Typography } from "heroui-native/text";
import { useEffect, useState } from "react";
import { Image, ScrollView, View } from "react-native";

import { checkPipeline, removePipelineCheckOutput } from "@/composition-root";

import type { PipelineCheckResult, StageTime } from "../application/pipeline-check";

type CheckState =
  | { status: "done"; result: PipelineCheckResult }
  | { status: "failed"; message: string };

function usePipelineCheck() {
  const [state, setState] = useState<CheckState>();

  useEffect(() => {
    let isCurrent = true;
    const run = async () => {
      const next = await checkPipeline().then(
        (result): CheckState => ({ status: "done", result }),
        (error: unknown): CheckState => ({
          status: "failed",
          message: error instanceof Error ? error.message : String(error),
        }),
      );
      // The Metro log shows this line. A device test reads the result from it.
      console.log(`PIPELINE_CHECK ${JSON.stringify(next)}`);
      if (isCurrent) setState(next);
      else void removePipelineCheckOutput();
    };
    void run();

    return () => {
      isCurrent = false;
      void removePipelineCheckOutput();
    };
  }, []);

  return state;
}

function StageRow({ label, medianMs, maxMs }: StageTime) {
  return (
    <View className="flex-row items-center justify-between gap-3 rounded-md bg-surface p-4">
      <Typography weight="semibold">{label}</Typography>
      <Typography type="body-sm" className="text-muted">
        Median {medianMs} ms · Maximum {maxMs} ms
      </Typography>
    </View>
  );
}

function Result({ result }: { result: PipelineCheckResult }) {
  const { total, pass, limitMs, width, height, runs } = result;

  return (
    <>
      <View
        accessible
        accessibilityLabel={`Total. ${pass ? "Pass" : "Fail"}. Median ${total.medianMs} ms. Maximum ${total.maxMs} ms. Limit ${limitMs} ms.`}
        className="gap-1 rounded-md bg-surface p-4"
      >
        <View className="flex-row items-center justify-between gap-3">
          <Typography weight="semibold" className="flex-1">
            Total for one page
          </Typography>
          <Chip variant="soft" size="sm" color={pass ? "success" : "danger"}>
            <Chip.Label>{pass ? "Pass" : "Fail"}</Chip.Label>
          </Chip>
        </View>
        <Typography type="body-sm" className="text-muted">
          Median {total.medianMs} ms · Maximum {total.maxMs} ms · Limit{" "}
          {limitMs.toLocaleString("en")} ms
        </Typography>
        <Typography type="body-sm" className="text-muted">
          {runs} runs · Page {width} × {height} px
        </Typography>
      </View>
      {result.stages.map((stage) => (
        <StageRow key={stage.label} {...stage} />
      ))}
      <Image
        source={{ uri: result.imageUri }}
        accessibilityLabel="Processed page"
        resizeMode="contain"
        className="w-full rounded-md bg-surface"
        // oxlint-disable-next-line react/forbid-component-props -- The aspect ratio comes from the page size.
        style={{ aspectRatio: width / height }}
      />
    </>
  );
}

/** A development screen that proves the speed of the native image pipeline on this device. */
export function PipelineCheckScreen() {
  const state = usePipelineCheck();

  return (
    <>
      <Stack.Screen options={{ title: "Pipeline check", headerBackButtonDisplayMode: "minimal" }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerClassName="gap-3 p-4">
        {state === undefined ? (
          <View className="flex-row items-center gap-3">
            <Spinner />
            <Typography>The app processes the test photo.</Typography>
          </View>
        ) : state.status === "failed" ? (
          <View className="gap-1 rounded-md bg-surface p-4">
            <View className="flex-row items-center justify-between gap-3">
              <Typography weight="semibold" className="flex-1">
                The check failed
              </Typography>
              <Chip variant="soft" size="sm" color="danger">
                <Chip.Label>Fail</Chip.Label>
              </Chip>
            </View>
            <Typography type="body-sm" className="text-muted">
              {state.message}
            </Typography>
          </View>
        ) : (
          <Result result={state.result} />
        )}
      </ScrollView>
    </>
  );
}
