import { createHash } from "node:crypto";

import { z } from "zod";

import type { Repeat } from "./b3-import/import-repeats";

export const importKeySchema = z.string().regex(/^[0-9a-f]{64}$/);

export const repeatAnswersSchema = z.strictObject({
  basis: importKeySchema.nullable(),
  different: z.array(importKeySchema).max(200),
});

export type RepeatAnswers = z.infer<typeof repeatAnswersSchema>;

export const NO_ANSWERS: RepeatAnswers = { basis: null, different: [] };

export function repeatsDigest(
  repeats: readonly Repeat[],
  describeRow: (importKey: string) => unknown,
  describeFill: (fillId: string) => unknown,
  extra: readonly unknown[] = [],
): string {
  const content = [...repeats]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((repeat) => [
      repeat.id,
      repeat.rowKeys.map(describeRow),
      repeat.fillIds.map(describeFill),
    ]);
  return createHash("sha256")
    .update(JSON.stringify([content, ...extra]))
    .digest("hex");
}

export function namesUnknownRepeat(
  different: readonly string[],
  repeats: readonly Repeat[],
): boolean {
  const ids = new Set(repeats.map((repeat) => repeat.id));
  return different.some((id) => !ids.has(id));
}
