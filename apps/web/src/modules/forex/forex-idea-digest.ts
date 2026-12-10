import { createHash } from "node:crypto";

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) sorted[key] = sortKeysDeep(source[key]);
    return sorted;
  }
  return value;
}

// docs/adr/0090 section 12: an idea's `definition_digest`, the same content-addressing
// `strategies/definition-digest.ts` uses for its own definitions, over the idea's own snapshot.
export function computeForexIdeaDefinitionDigest(definition: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(sortKeysDeep(definition)))
    .digest("hex");
}
