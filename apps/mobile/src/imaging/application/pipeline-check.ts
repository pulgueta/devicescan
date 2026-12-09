import type { ImagePipeline, PipelineRun, TemporaryFiles } from "./ports";

export type PipelineCheckDeps = {
  pipeline: ImagePipeline;
  files: TemporaryFiles;
};

export type StageTime = {
  label: string;
  medianMs: number;
  maxMs: number;
};

export type PipelineCheckResult = {
  runs: number;
  width: number;
  height: number;
  stages: StageTime[];
  total: StageTime;
  limitMs: number;
  /** True when each run is in the limit. */
  pass: boolean;
  imageUri: string;
};

const RUNS = 5;
// The M0 gate of the v1 spec: a page is ready in 1.5 s or less.
const LIMIT_MS = 1500;
const INPUT = "pipeline-check-input.jpg";
const OUTPUT = "pipeline-check-output.jpg";
const STAGES = [
  { label: "Decode", ms: (run: PipelineRun) => run.decodeMs },
  { label: "Perspective", ms: (run: PipelineRun) => run.perspectiveMs },
  { label: "Enhance", ms: (run: PipelineRun) => run.enhanceMs },
  { label: "Encode", ms: (run: PipelineRun) => run.encodeMs },
];

const round = (ms: number) => Math.round(ms * 10) / 10;

function stageTime(label: string, times: number[]): StageTime {
  // Hermes has no toSorted.
  const sorted = [...times].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? (sorted[middle] ?? 0)
      : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
  return { label, medianMs: round(median), maxMs: round(Math.max(...times)) };
}

/**
 * Proves on the device that the native pipeline is fast enough: writes a synthetic 12-megapixel
 * photo, processes it 5 times and measures each stage. The photo is removed at the end. The page
 * stays for the screen to show, until `removePipelineCheckFiles` removes it.
 */
export async function runPipelineCheck(deps: PipelineCheckDeps): Promise<PipelineCheckResult> {
  const { pipeline, files } = deps;
  await removePipelineCheckFiles(files);

  const runs: PipelineRun[] = [];
  try {
    const corners = await pipeline.writeTestPhoto(files.path(INPUT));
    for (let index = 0; index < RUNS; index++) {
      // oxlint-disable-next-line no-await-in-loop -- One run at a time, so that runs do not share the processor.
      runs.push(await pipeline.process(files.path(INPUT), corners, files.path(OUTPUT)));
    }
  } finally {
    await files.remove(INPUT);
  }

  const totals = runs.map((run) => STAGES.reduce((sum, stage) => sum + stage.ms(run), 0));
  const total = stageTime("Total", totals);
  const last = runs.at(-1);

  return {
    runs: runs.length,
    width: last?.width ?? 0,
    height: last?.height ?? 0,
    stages: STAGES.map((stage) => stageTime(stage.label, runs.map(stage.ms))),
    total,
    limitMs: LIMIT_MS,
    pass: Math.max(...totals) <= LIMIT_MS,
    imageUri: files.uri(OUTPUT),
  };
}

/** Removes the files of the pipeline check. */
export async function removePipelineCheckFiles(files: TemporaryFiles): Promise<void> {
  await files.remove(INPUT);
  await files.remove(OUTPUT);
}
