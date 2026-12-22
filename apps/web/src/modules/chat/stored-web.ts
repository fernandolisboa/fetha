import { z } from "zod";

import { storableText } from "./stored-read";

const text = z.string().transform(storableText);

const storedWebSourceSchema = z.strictObject({
  id: z.string().regex(/^w\d+$/),
  url: text.pipe(z.string().startsWith("https://")),
  site: text,
  title: text,
  // dd/mm/yyyy.
  updatedAt: text.nullable(),
  passages: z.array(text),
  notes: z.array(text),
});

export const storedWebSearchSchema = z.strictObject({
  query: text,
  sources: z.array(storedWebSourceSchema),
});

export type StoredWebSource = z.infer<typeof storedWebSourceSchema>;
export type StoredWebSearch = z.infer<typeof storedWebSearchSchema>;

export function parseStoredWebSearches(value: unknown): StoredWebSearch[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = storedWebSearchSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}
