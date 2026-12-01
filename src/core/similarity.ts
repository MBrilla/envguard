/**
 * Computes Levenshtein edit distance between two strings.
 */
export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost
      );
    }
    [prev, curr] = [curr, prev];
  }

  return prev[n] ?? Math.max(m, n);
}

/**
 * Finds the closest matching candidate key within a reasonable edit-distance threshold.
 * Returns null if no candidate is close enough to be a likely typo.
 */
export function findClosestMatch(
  target: string,
  candidates: Iterable<string>
): string | null {
  const upperTarget = target.toUpperCase();
  const maxDist = target.length <= 4 ? 1 : Math.min(3, Math.floor(target.length * 0.35));

  let best: string | null = null;
  let bestDist = maxDist + 1;

  for (const candidate of candidates) {
    if (candidate === target) return null;
    const dist = levenshtein(upperTarget, candidate.toUpperCase());
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }

  return best;
}
