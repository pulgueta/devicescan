/** A photo with an IoU below this value counts as a weak detection. */
export const weakIou = 0.9;

export interface PhotoScore {
  category: string;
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

/** Gives the mean IoU of the set, the mean IoU of each category and the count of weak detections. */
export function summarize(scores: readonly PhotoScore[]): AccuracyResult {
  const groups = Map.groupBy(scores, (score) => score.category);
  const categories: Record<string, Figure> = {};
  for (const [category, group] of groups) {
    categories[category] = figure(group);
  }
  return {
    ...figure(scores),
    belowThreshold: scores.filter((score) => score.iou < weakIou).length,
    categories,
  };
}
