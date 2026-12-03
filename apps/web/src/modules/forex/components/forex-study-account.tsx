"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { formatPercent } from "@/lib/format/percent";
import { Panel } from "@/modules/shell/client";

import { setForexStudySettingsAction } from "../actions";
import { formatForexMoney, formatPips } from "../format";
import type { ForexPair, ForexSource } from "../forex-types";
import {
  readStudyAccountForm,
  studyAccountFormValues,
  type StudyAccountFormErrors,
} from "../study-account-form";
import type { ForexStudySettings } from "../study-settings";
import { t } from "../strings";
import { StudyAccountFields, type SpreadHints } from "./study-account-fields";

const s = t.study;
const dialog = s.dialog;

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-border flex items-baseline justify-between gap-3 border-b py-1.5 text-[13px] last:border-b-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-mono tabular-nums">{value}</dd>
    </div>
  );
}

function summaryRows(study: ForexStudySettings) {
  const ownSpreads = Object.values(study.pairOverrides).filter(
    (override) => override.spreadPips !== undefined,
  ).length;
  return {
    rows: [
      { label: s.rows.currency, value: study.accountCurrency },
      {
        label: s.rows.capital,
        value:
          study.capitalMinor === null
            ? s.notSet
            : formatForexMoney(study.capitalMinor, study.accountCurrency),
      },
      {
        label: s.rows.risk,
        value: study.riskFraction === null ? s.strategyRisk : formatPercent(study.riskFraction),
      },
      {
        label: s.rows.leverage,
        value:
          study.leverage === null ? s.defaultLeverage : `${study.leverage.replace(".", ",")}:1`,
      },
      {
        label: s.rows.slippage,
        value: study.slippagePips === null ? s.defaultSlippage : formatPips(study.slippagePips),
      },
      {
        label: s.rows.spread,
        value: study.spreadPips === null ? s.notSet : formatPips(study.spreadPips),
      },
    ],
    ownSpreads,
  };
}

export function ForexStudyAccountPanel({
  study,
  pairs,
  source,
  hints,
}: {
  study: ForexStudySettings;
  pairs: readonly ForexPair[];
  source: ForexSource | null;
  hints: SpreadHints;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(() => studyAccountFormValues(study, pairs));
  const [errors, setErrors] = useState<StudyAccountFormErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { rows, ownSpreads } = summaryRows(study);

  function reset() {
    setValues(studyAccountFormValues(study, pairs));
    setErrors({});
    setFailure(null);
  }

  function submit() {
    const read = readStudyAccountForm(values, pairs, study.pairOverrides);
    if (!read.ok) {
      setErrors(read.errors);
      return;
    }
    setErrors({});
    setFailure(null);
    setPending(true);
    startTransition(() => {
      setForexStudySettingsAction(read.patch)
        .then((result) => {
          setPending(false);
          if (result.status === "ok") {
            setOpen(false);
            router.refresh();
          } else {
            setFailure(dialog.errors[result.error]);
          }
        })
        .catch(() => {
          setPending(false);
          setFailure(dialog.errors.unavailable);
        });
    });
  }

  return (
    <Panel title={s.title}>
      <dl className="flex flex-col">
        {rows.map((row) => (
          <SummaryRow key={row.label} label={row.label} value={row.value} />
        ))}
      </dl>
      {ownSpreads > 0 ? (
        <p className="text-muted-foreground text-xs">{s.pairSpreads(ownSpreads)}</p>
      ) : null}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (next) reset();
          setOpen(next);
        }}
      >
        <DialogTrigger
          render={<Button type="button" variant="outline" className="w-fit max-md:min-h-11" />}
        >
          {s.edit}
        </DialogTrigger>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{dialog.title}</DialogTitle>
            <DialogDescription>{dialog.description}</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <StudyAccountFields
              values={values}
              errors={errors}
              pairs={pairs}
              source={source}
              hints={hints}
              currencyChanged={values.currency !== study.accountCurrency}
              onChange={setValues}
            />
            {failure ? <ErrorNotice>{failure}</ErrorNotice> : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="max-md:min-h-11"
                onClick={() => {
                  setOpen(false);
                }}
              >
                {dialog.cancel}
              </Button>
              <Button type="submit" disabled={pending} className="max-md:min-h-11">
                {pending ? dialog.saving : dialog.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
