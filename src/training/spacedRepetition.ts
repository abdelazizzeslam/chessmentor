export interface SpacedRepetitionItem {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * SM-2 spaced repetition variant weighted by recurring weakness count.
 * quality: 0 (failed) .. 5 (effortless)
 */
export function computeNextReview(
  item: SpacedRepetitionItem,
  quality: number,
  recurrenceWeight = 1,
  nowMs = Date.now(),
): SpacedRepetitionItem {
  const q = Math.max(0, Math.min(5, Math.round(quality)));
  let { easeFactor, intervalDays, repetitions } = item;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 0;
  } else {
    if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 4;
    } else {
      intervalDays = Math.round(intervalDays * easeFactor);
    }
    repetitions += 1;
  }

  easeFactor = Math.max(
    1.3,
    easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)),
  );

  // Higher recurrenceWeight shortens interval slightly so repeated weaknesses come back sooner
  const weightedDays =
    intervalDays === 0 ? 0 : Math.max(1, Math.round(intervalDays / Math.max(1, Math.sqrt(recurrenceWeight))));

  const nextReviewAt = weightedDays === 0 ? nowMs + 10 * 60 * 1000 : nowMs + weightedDays * DAY_MS;

  return {
    easeFactor,
    intervalDays: weightedDays,
    repetitions,
    nextReviewAt,
  };
}
