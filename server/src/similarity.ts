// Works on plain arrays and Float32Arrays (how embeddings are kept in memory).
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) throw new Error("vectors must be the same length");

  let dot = 0;
  let lenA = 0;
  let lenB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];     // multiply matching positions and add them up
    lenA += a[i] * a[i];    // square each number of a and add them up
    lenB += b[i] * b[i];    // square each number of b and add them up
  }
  return dot / (Math.sqrt(lenA) * Math.sqrt(lenB));
}