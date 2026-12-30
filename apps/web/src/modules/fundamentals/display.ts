import type { Centavos, DecimalString, StatementForm } from "@fetha/contracts";

import { formatCompactBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent, formatPercentColumn } from "@/lib/format/percent";

import { t } from "./strings";

export function ratioText(value: DecimalString | null): string {
  return value === null ? t.missing : formatPercent(value);
}

// The screen's figures and table columns; `ratioText` is what the chat model reads.
export function ratioColumnText(value: DecimalString | null): string {
  return value === null ? t.missing : formatPercentColumn(value);
}

export function multipleText(value: DecimalString | null): string {
  return value === null ? t.missing : formatDecimal(value, 1);
}

export function amountText(value: Centavos | null): string {
  return value === null ? t.missing : formatCompactBRL(value);
}

export function statementText(
  statement: { periodEnd: string; form: StatementForm } | null,
): string {
  return statement === null
    ? t.missing
    : `${formatSessionDate(statement.periodEnd)} · ${t.form[statement.form]}`;
}
