/** A photo with an IoU below this value counts as a weak detection. */
export const weakIou = 0.9;

export interface PhotoScore {
  categories: readonly string[];
  iou: number;
}

export interface Figure {
  photos: number;
  meanIou: number;
  /** The mean IoU as a percentage with one decimal place. */
  percent: number;
}

export interface AccuracyResult extends Figure {
  /** The count of photos with an IoU below 0.9. */
  belowThreshold: number;
  categories: Record<string, Figure>;
}

function figure(scores: readonly PhotoScore[]): Figure {
  const meanIou =
    scores.length === 0 ? 0 : scores.reduce((sum, score) => sum + score.iou, 0) / scores.length;
  return { photos: scores.length, meanIou, percent: Math.round(meanIou * 1000) / 10 };
}

/**
 * Gives the mean IoU of the set, the mean IoU of each category and the count of weak detections.
 * A photo counts in each of its categories, but only one time in the figure of the set.
 */
export function summarize(scores: readonly PhotoScore[]): AccuracyResult {
  const categories: Record<string, Figure> = {};
  for (const category of new Set(scores.flatMap((score) => score.categories))) {
    categories[category] = figure(scores.filter((score) => score.categories.includes(category)));
  }
  return {
    ...figure(scores),
    belowThreshold: scores.filter((score) => score.iou < weakIou).length,
    categories,
  };
}

function countLine(name: string, photos: number): string {
  return `${name.padEnd(10)} ${String(photos).padStart(4)} photos`;
}

/**
 * Gives the lines of the report: one line for each category in the given order, also for a category
 * with 0 photos, then the line for all photos.
 */
export function reportLines(result: AccuracyResult, order: readonly string[]): string[] {
  return [
    ...order.map((name) => {
      const category = result.categories[name];
      return category === undefined
        ? countLine(name, 0)
        : `${countLine(name, category.photos)}  ${category.percent.toFixed(1)}%`;
    }),
    `${countLine("all", result.photos)}  ${result.percent.toFixed(1)}%  (${result.belowThreshold} photos with IoU below ${weakIou})`,
  ];
}
