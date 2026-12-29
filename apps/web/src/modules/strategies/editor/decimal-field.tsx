"use client";

import { useId, useState } from "react";
import { decimalStringSchema, type DecimalString } from "@fetha/contracts";

import { Input } from "@/components/ui/input";
import {
  formatDecimalInput,
  parseDecimalInput,
  usesDotAsDecimal,
} from "@/lib/format/decimal-input";

import { t } from "../strings";
import { useFieldValidityRegistration } from "./field-validity";

// The same class of bug `NumberField` fixes, for decimal fields: casting
// `event.target.value as DecimalString` lets an unparseable string reach the
// domain as if it were a validated `DecimalString`. This field keeps the raw
// pt-BR text the user is typing and only calls `onChange` once it parses and
// `schema` accepts it; anything else is marked `aria-invalid` and registered
// with `FieldValidityProvider` so the form can refuse to submit.
//
// `raw` is resynced only when the incoming `value` differs from what the text
// already means, so "0,50" is not rewritten as "0,5" under the cursor.
interface DecimalStringSchema {
  safeParse: (value: unknown) => { success: boolean };
}

export function DecimalField({
  value,
  onChange,
  ariaLabel,
  schema = decimalStringSchema,
}: {
  value: DecimalString;
  onChange: (value: DecimalString) => void;
  ariaLabel: string;
  // Every schema this accepts is decimalStringSchema with a tighter regex, so
  // re-parsing with decimalStringSchema below gets the branded type back.
  schema?: DecimalStringSchema;
}) {
  const id = useId();
  const [raw, setRaw] = useState(() => formatDecimalInput(value));
  const [committedValue, setCommittedValue] = useState<DecimalString>(value);

  if (value !== committedValue) {
    setCommittedValue(value);
    if (parseDecimalInput(raw) !== value) {
      setRaw(formatDecimalInput(value));
    }
  }

  const parsed = parseDecimalInput(raw);
  const valid = parsed !== null && schema.safeParse(parsed).success;
  useFieldValidityRegistration(id, valid);

  return (
    <div className="flex flex-col gap-1">
      <Input
        inputMode="decimal"
        aria-label={ariaLabel}
        aria-invalid={!valid}
        value={raw}
        onChange={(event) => {
          const next = event.target.value;
          setRaw(next);
          const candidate = parseDecimalInput(next);
          if (candidate !== null && schema.safeParse(candidate).success) {
            onChange(decimalStringSchema.parse(candidate));
          }
        }}
      />
      {!valid && (
        <p className="text-destructive text-xs">
          {usesDotAsDecimal(raw) ? t.editor.fieldUseComma : t.editor.fieldInvalid}
        </p>
      )}
    </div>
  );
}
