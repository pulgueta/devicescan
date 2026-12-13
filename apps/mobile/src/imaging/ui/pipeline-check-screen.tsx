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

function PassChip({ pass }: { pass: boolean }) {
  return (
    <Chip variant="soft" size="sm" color={pass ? "success" : "danger"}>
      <Chip.Label>{pass ? "Pass" : "Fail"}</Chip.Label>
    </Chip>
  );
}

function PageImage({
  uri,
  label,
  width,
  height,
}: {
  uri: string;
  label: string;
  width: number;
  height: number;
}) {
  return (
    <Image
      source={{ uri }}
      accessibilityLabel={label}
      resizeMode="contain"
      className="w-full rounded-md bg-surface"
      // oxlint-disable-next-line react/forbid-component-props -- The aspect ratio comes from the image size.
      style={{ aspectRatio: width / height }}
    />
  );
}

function Result({ result }: { result: PipelineCheckResult }) {
  const { total, pass, limitMs, width, height, runs, detect, thumbnail, orientation, crop } =
    result;
  const outline = !detect.found
    ? "No outline found"
    : detect.correct
      ? "Outline correct"
      : "Outline wrong";
  const cropOutline = !crop.outlineFound
    ? "No outline found"
    : crop.outlineCorrect
      ? "Outline correct"
      : "Outline wrong";
  const turnedCropOutline = crop.turned.outlineCorrect ? "Outline correct" : "Outline not correct";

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
          <PassChip pass={pass} />
        </View>
        <Typography type="body-sm" className="text-muted">
          Median {total.medianMs} ms · Maximum {total.maxMs} ms · Limit{" "}
          {limitMs.toLocaleString("en")} ms
        </Typography>
        <Typography type="body-sm" className="text-muted">
          {runs} runs · Page {width} × {height} px
        </Typography>
        <Typography type="body-sm" className="text-muted">
          The total includes the outline detection. The check also needs a correct outline.
        </Typography>
        <Typography type="body-sm" className="text-muted">
          Photo {result.sourceWidth} × {result.sourceHeight} px · Working size {result.workingWidth}{" "}
          × {result.workingHeight} px
        </Typography>
      </View>
      <View
        accessible
        accessibilityLabel={`Detect. ${outline}. Median ${detect.time.medianMs} ms. Maximum ${detect.time.maxMs} ms.`}
        className="gap-1 rounded-md bg-surface p-4"
      >
        <View className="flex-row items-center justify-between gap-3">
          <Typography weight="semibold" className="flex-1">
            Detect
          </Typography>
          <Chip variant="soft" size="sm" color={detect.correct ? "success" : "danger"}>
            <Chip.Label>{outline}</Chip.Label>
          </Chip>
        </View>
        <Typography type="body-sm" className="text-muted">
          Median {detect.time.medianMs} ms · Maximum {detect.time.maxMs} ms
        </Typography>
      </View>
      {result.stages.map((stage) => (
        <StageRow key={stage.label} {...stage} />
      ))}
      <PageImage uri={result.imageUri} label="Processed page" width={width} height={height} />
      <View className="gap-1 rounded-md bg-surface p-4">
        <Typography weight="semibold">Thumbnail</Typography>
        <Typography type="body-sm" className="text-muted">
          Median {thumbnail.time.medianMs} ms · Maximum {thumbnail.time.maxMs} ms
        </Typography>
        <Typography type="body-sm" className="text-muted">
          Maximum edge {thumbnail.maxEdge} px · Thumbnail {thumbnail.width} × {thumbnail.height} px
        </Typography>
      </View>
      <PageImage
        uri={thumbnail.imageUri}
        label="Thumbnail of the test photo"
        width={thumbnail.width}
        height={thumbnail.height}
      />
      <View
        accessible
        accessibilityLabel={`Turned photo, size check. ${orientation.pass ? "Pass" : "Fail"}. EXIF orientation ${orientation.exifOrientation}. Photo ${orientation.sourceWidth} by ${orientation.sourceHeight} pixels. The check compares only the sizes. Look at the page: it must be upright and the same as the first page.`}
        className="gap-1 rounded-md bg-surface p-4"
      >
        <View className="flex-row items-center justify-between gap-3">
          <Typography weight="semibold" className="flex-1">
            Turned photo: size check
          </Typography>
          <PassChip pass={orientation.pass} />
        </View>
        <Typography type="body-sm" className="text-muted">
          EXIF orientation {orientation.exifOrientation} · Photo {orientation.sourceWidth} ×{" "}
          {orientation.sourceHeight} px · Page {orientation.width} × {orientation.height} px
        </Typography>
        <Typography type="body-sm" className="text-muted">
          The check compares only the sizes. Look at the page below: it must be upright and the same
          as the first page.
        </Typography>
      </View>
      <PageImage
        uri={orientation.imageUri}
        label="Page from the turned photo"
        width={orientation.width}
        height={orientation.height}
      />
      <View
        accessible
        accessibilityLabel={`Crop data. ${crop.pass ? "Pass" : "Fail"}. Median ${crop.time.medianMs} ms. Maximum ${crop.time.maxMs} ms. ${crop.sidesCovered} of 4 sides. ${cropOutline}. Turned photo: ${turnedCropOutline}. This check is not part of the total for one page.`}
        className="gap-1 rounded-md bg-surface p-4"
      >
        <View className="flex-row items-center justify-between gap-3">
          <Typography weight="semibold" className="flex-1">
            Crop data
          </Typography>
          <PassChip pass={crop.pass} />
        </View>
        <Typography type="body-sm" className="text-muted">
          Median {crop.time.medianMs} ms · Maximum {crop.time.maxMs} ms
        </Typography>
        <Typography type="body-sm" className="text-muted">
          {crop.sidesCovered} of 4 sides · {crop.segments} segments · {cropOutline}
        </Typography>
        <Typography type="body-sm" className="text-muted">
          Photo {crop.sourceWidth} × {crop.sourceHeight} px · Display {crop.displayWidth} ×{" "}
          {crop.displayHeight} px · Maximum edge {crop.displayEdge.toLocaleString("en")} px
        </Typography>
        <Typography type="body-sm" className="text-muted">
          Turned photo {crop.turned.sourceWidth} × {crop.turned.sourceHeight} px ·{" "}
          {turnedCropOutline}
        </Typography>
        <Typography type="body-sm" className="text-muted">
          This check is not part of the total for one page.
        </Typography>
      </View>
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
              <PassChip pass={false} />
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
