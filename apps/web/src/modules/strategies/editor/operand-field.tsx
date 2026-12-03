"use client";

import {
  decimalStringSchema,
  MAX_INDICATOR_LENGTH,
  MAX_IV_RANK_LOOKBACK_SESSIONS,
  priceFields,
  type Operand,
} from "@fetha/contracts";

import { t } from "../strings";
import { DecimalField } from "./decimal-field";
import {
  editorIndicatorKinds,
  isEditorIndicator,
  type EditorIndicatorSpec,
} from "./editor-indicators";
import { NumberField } from "./number-field";
import { SimpleSelect } from "./simple-select";

const operandKinds = ["indicator", "price", "constant"] as const;

function defaultIndicator(): EditorIndicatorSpec {
  return { kind: "sma", length: 20 };
}

export function OperandField({
  value,
  onChange,
  label,
}: {
  value: Operand;
  onChange: (value: Operand) => void;
  label: string;
}) {
  const indicator =
    value.kind === "indicator" && isEditorIndicator(value.indicator) ? value.indicator : null;
  return (
    <div className="flex flex-1 flex-col gap-1.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <SimpleSelect
        ariaLabel={`${label} · ${t.editor.operand.kind}`}
        value={value.kind}
        onValueChange={(kind) => {
          if (kind === "indicator") {
            onChange({ kind: "indicator", indicator: defaultIndicator() });
          } else if (kind === "price") {
            onChange({ kind: "price", field: "close" });
          } else {
            onChange({ kind: "constant", value: decimalStringSchema.parse("0") });
          }
        }}
        options={operandKinds.map((kind) => ({ value: kind, label: t.operandKinds[kind] }))}
      />

      {indicator && (
        <div className="flex gap-1.5">
          <SimpleSelect
            ariaLabel={`${label} · ${t.editor.operand.indicatorKind}`}
            value={indicator.kind}
            onValueChange={(kind) => {
              if (kind === "iv_rank") {
                onChange({
                  kind: "indicator",
                  indicator: { kind: "iv_rank", lookbackSessions: 252 },
                });
              } else {
                onChange({
                  kind: "indicator",
                  indicator: { kind, length: 20 },
                });
              }
            }}
            options={editorIndicatorKinds.map((kind) => ({
              value: kind,
              label: t.indicatorKinds[kind],
            }))}
          />
          <div className="w-20 shrink-0">
            {indicator.kind === "iv_rank" ? (
              <NumberField
                min={2}
                max={MAX_IV_RANK_LOOKBACK_SESSIONS}
                ariaLabel={`${label} · ${t.editor.operand.indicatorLookback}`}
                value={indicator.lookbackSessions}
                onChange={(lookbackSessions) => {
                  onChange({ kind: "indicator", indicator: { kind: "iv_rank", lookbackSessions } });
                }}
              />
            ) : (
              <NumberField
                min={1}
                max={MAX_INDICATOR_LENGTH}
                ariaLabel={`${label} · ${t.editor.operand.indicatorLength}`}
                value={indicator.length}
                onChange={(length) => {
                  onChange({
                    kind: "indicator",
                    indicator: { kind: indicator.kind, length },
                  });
                }}
              />
            )}
          </div>
        </div>
      )}

      {value.kind === "price" && (
        <SimpleSelect
          ariaLabel={`${label} · ${t.editor.operand.priceField}`}
          value={value.field}
          onValueChange={(field) => {
            onChange({ kind: "price", field });
          }}
          options={priceFields.map((field) => ({ value: field, label: t.priceFields[field] }))}
        />
      )}

      {value.kind === "constant" && (
        <DecimalField
          ariaLabel={`${label} · ${t.editor.operand.constantValue}`}
          value={value.value}
          onChange={(next) => {
            onChange({ kind: "constant", value: next });
          }}
        />
      )}
    </div>
  );
}
