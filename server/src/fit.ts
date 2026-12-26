// Turns raw similarity scores into labels people understand.
// Scores are only meaningful compared with each other, so the label is a
// position in today's list: top quarter = strong, bottom quarter = possible.
export type Fit = "strong" | "good" | "possible";

// `scores` must be sorted best-first. Returns one label per score.
export function fitLabels(scores: number[]): Fit[] {
  const n = scores.length;
  const strongCount = Math.max(1, Math.ceil(n * 0.25));
  const possibleStart = n - Math.floor(n * 0.25);
  return scores.map((_, i) => (i < strongCount ? "strong" : i >= possibleStart ? "possible" : "good"));
}

// Label for one extra job (from "Score a job"), using today's list as the yardstick.
export function fitForScore(score: number, todaysScores: number[]): Fit | null {
  if (todaysScores.length === 0) return null;
  const labels = fitLabels(todaysScores);
  const lowestStrong = todaysScores[labels.lastIndexOf("strong")];
  const goodIdx = labels.lastIndexOf("good");
  const lowestGood = goodIdx >= 0 ? todaysScores[goodIdx] : lowestStrong;
  if (score >= lowestStrong) return "strong";
  if (score >= lowestGood) return "good";
  return "possible";
}
