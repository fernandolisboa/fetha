import { z } from "zod";
import { quantitySchema } from "@fetha/contracts";

const PT_BR_INTEGER = /^(\d+|[1-9]\d{0,2}(\.\d{3})+)$/;

export function parsePtBrInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (!PT_BR_INTEGER.test(trimmed)) return null;
  const value = Number(trimmed.replaceAll(".", ""));
  return Number.isSafeInteger(value) ? value : null;
}

export const integerInputSchema = z.string().transform((raw, context) => {
  const value = parsePtBrInteger(raw);
  if (value === null) {
    context.addIssue({ code: "custom", message: "not a pt-BR whole number" });
    return z.NEVER;
  }
  return value;
});

export const quantityInputSchema = integerInputSchema.pipe(quantitySchema);

export function refusesQuantity(error: z.ZodError): boolean {
  return error.issues.some((issue) => issue.path.at(-1) === "quantity");
}
