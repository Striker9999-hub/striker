/**
 * Choosing a replacement when a provider retires a model (§16.1
 * model_gone). Pure. The closest model is the one sharing the most of the
 * old name's family words (gpt-oss, llama, mistral-small …), preferring
 * the preset's own suggestions, then the newest version. Preview,
 * experimental and special-purpose models are skipped.
 */

const SKIP = /preview|experimental|\bexp\b|-exp-|beta|alpha|guard|safeguard|embed|whisper|tts|audio|vision-only|image|moderation|rerank|realtime|transcri/i;

/** Family words: the name's words without versions, sizes and dates ("openai/gpt-oss-120b" → ["openai", "gpt", "oss"]). */
export function familyWords(model: string): string[] {
  return model
    .toLowerCase()
    .split(/[-/:._\s]+/)
    .filter((w) => w && !/^\d/.test(w) && !/^v?\d+(?:\.\d+)*$/.test(w) && !/^\d+[bmk]$/.test(w) && w !== "latest" && w !== "free" && w !== "instruct");
}

/** Numbers in the name, for "newest first" ("gemini-3.8-flash" → [3, 8]). */
function versionOf(model: string): number[] {
  return (model.match(/\d+/g) ?? []).map(Number);
}

function compareVersions(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The best replacement for `old` among `available`, or null when nothing
 * fits (no shared family word and no preset suggestion available).
 */
export function closestModel(old: string, available: readonly string[], suggested: readonly string[] = []): string | null {
  const oldWords = new Set(familyWords(old));
  const candidates = available.filter((m) => m !== old && !SKIP.test(m));
  if (candidates.length === 0) return null;
  const score = (m: string) => familyWords(m).filter((w) => oldWords.has(w)).length;
  const rank = (m: string) => {
    const i = suggested.indexOf(m);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const best = [...candidates].sort((a, b) => score(b) - score(a) || rank(a) - rank(b) || compareVersions(versionOf(b), versionOf(a)) || a.localeCompare(b))[0]!;
  if (score(best) > 0) return best;
  return suggested.find((m) => candidates.includes(m)) ?? null;
}
