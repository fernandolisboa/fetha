import type { IndicatorSpec } from "@fetha/contracts";

export const editorIndicatorKinds = [
  "sma",
  "ema",
  "rsi",
  "atr",
  "iv_rank",
] as const satisfies readonly EditorIndicatorSpec["kind"][];

export type EditorIndicatorSpec =
  | { kind: "sma" | "ema" | "rsi" | "atr"; length: number }
  | Extract<IndicatorSpec, { kind: "iv_rank" }>;

export function isEditorIndicator(spec: IndicatorSpec): spec is EditorIndicatorSpec {
  return editorIndicatorKinds.some((kind) => kind === spec.kind);
}
