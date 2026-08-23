/** The authoritative PR stack metadata returned by GitHub's Pull API. */
export type PRStack = {
  number: number;
  size: number;
  position: number;
  base: { ref: string };
};

function positiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/**
 * Validate and normalize the optional native `stack` object from a Pull payload.
 * Branch names and other heuristics are intentionally not considered here.
 */
export function parsePRStack(value: unknown): PRStack | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as { number?: unknown; size?: unknown; position?: unknown; base?: unknown };
  if (!positiveInteger(candidate.number) || !positiveInteger(candidate.size) || !positiveInteger(candidate.position)) return null;
  if (candidate.position > candidate.size) return null;
  if (typeof candidate.base !== "object" || candidate.base === null) return null;
  const ref = (candidate.base as { ref?: unknown }).ref;
  if (typeof ref !== "string" || ref.trim() === "") return null;
  return {
    number: candidate.number,
    size: candidate.size,
    position: candidate.position,
    base: { ref: ref.trim() },
  };
}
