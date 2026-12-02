"use client";

import { startTransition, useState, type SyntheticEvent } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ErrorNotice } from "@/components/error-notice";
import { formatDate, formatDateTime } from "@/lib/format/date-time";

import {
  refreshForexDataAction,
  removeForexKeyAction,
  saveForexKeyAction,
  setForexPairsAction,
  testForexKeyAction,
  type ForexKeyActionResult,
  type RefreshForexActionResult,
} from "../actions";
import type { KeyStatus, PairCoverage } from "../forex-repository";
import {
  forexPairLabel,
  oandaEnvironments,
  type ForexPair,
  type ForexSource,
  type OandaEnvironment,
} from "../forex-types";
import type { PairOutcome } from "../refresh";
import { t } from "../strings";

const TWELVE_DATA_KEYS_URL = "https://twelvedata.com/account/api-keys";
const OANDA_GUIDE_URL = "https://developer.oanda.com/rest-live-v20/introduction/";

export interface ForexSettingsPanelProps {
  pairs: ForexPair[];
  oandaEnvironment: OandaEnvironment;
  twelveData: KeyStatus;
  oanda: KeyStatus;
  source: ForexSource | null;
  coverage: PairCoverage[];
  creditsToday: number | null;
}

export function ForexSettingsPanel(props: ForexSettingsPanelProps) {
  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted-foreground border-l-2 pl-3 text-xs">{t.panel.notice}</p>
      <KeySection
        source="twelve_data"
        title={t.twelveData.title}
        help={t.twelveData.help}
        link={{ href: TWELVE_DATA_KEYS_URL, label: t.twelveData.link }}
        placeholder={t.twelveData.placeholder}
        status={props.twelveData}
      />
      <KeySection
        source="oanda"
        title={t.oanda.title}
        help={t.oanda.help}
        link={{ href: OANDA_GUIDE_URL, label: t.oanda.link }}
        placeholder={t.oanda.placeholder}
        status={props.oanda}
        environment={props.oandaEnvironment}
      />
      <PairsSection pairs={props.pairs} />
      <DataSection
        source={props.source}
        coverage={props.coverage}
        creditsToday={props.creditsToday}
      />
    </div>
  );
}

function statusLine(status: KeyStatus): string {
  if (status.configured && !status.readable) return t.key.unreadable;
  if (status.configured && status.last4) return t.key.saved(status.last4);
  return t.key.none;
}

function KeySection({
  source,
  title,
  help,
  link,
  placeholder,
  status,
  environment,
}: {
  source: ForexSource;
  title: string;
  help: string;
  link: { href: string; label: string };
  placeholder: string;
  status: KeyStatus;
  environment?: OandaEnvironment;
}) {
  const [input, setInput] = useState("");
  const [env, setEnv] = useState<OandaEnvironment>(environment ?? "practice");
  const [line, setLine] = useState(() => statusLine(status));
  const [stored, setStored] = useState(status.configured);
  const [readable, setReadable] = useState(status.configured && status.readable);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const inputId = `forex-key-${source}`;

  function run(kind: "save" | "test" | "remove", action: () => Promise<ForexKeyActionResult>) {
    setBusy(kind);
    setError(null);
    setMessage(null);
    startTransition(() => {
      action()
        .then((result) => {
          setBusy(null);
          switch (result.status) {
            case "ok":
              setInput("");
              setStored(true);
              setReadable(true);
              setLine(t.key.saved(result.last4));
              setMessage(t.key.savedMessage);
              break;
            case "ok_removed":
              setStored(false);
              setReadable(false);
              setLine(t.key.none);
              setMessage(t.key.removedMessage);
              break;
            case "ok_tested":
              setMessage(t.key.testOk);
              break;
            case "error":
              setError(t.key.errors[result.error]);
              break;
          }
        })
        .catch(() => {
          setBusy(null);
          setError(t.key.errors.unavailable);
        });
    });
  }

  function save(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    run("save", () =>
      saveForexKeyAction(
        source === "oanda" ? { source, key: input, environment: env } : { source, key: input },
      ),
    );
  }

  return (
    <section className="flex flex-col gap-2 border-t pt-4" aria-labelledby={`${inputId}-title`}>
      <h3 id={`${inputId}-title`} className="text-sm font-medium">
        {title}
      </h3>
      <p className="text-muted-foreground text-xs">{help}</p>
      <a
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary w-fit text-xs underline-offset-2 hover:underline"
      >
        {link.label}
      </a>
      <p className="text-muted-foreground text-xs" data-testid={`${inputId}-status`}>
        {line}
      </p>
      <form onSubmit={save} className="flex flex-wrap items-center gap-2">
        {environment !== undefined ? (
          <Select
            items={oandaEnvironments.map((value) => ({
              value,
              label: t.oanda.environments[value],
            }))}
            value={env}
            onValueChange={(next) => {
              if (next === "practice" || next === "live") setEnv(next);
            }}
            disabled={busy !== null}
          >
            <SelectTrigger aria-label={t.oanda.environment} className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {oandaEnvironments.map((value) => (
                <SelectItem key={value} value={value}>
                  {t.oanda.environments[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <Label htmlFor={inputId} className="sr-only">
          {title}
        </Label>
        <Input
          id={inputId}
          type="password"
          autoComplete="off"
          placeholder={placeholder}
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
          }}
          className="min-w-0 flex-1 font-mono"
        />
        <Button type="submit" disabled={busy !== null || input.trim().length === 0}>
          {busy === "save" ? t.key.saving : t.key.save}
        </Button>
      </form>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            run("test", () => testForexKeyAction({ source }));
          }}
          disabled={busy !== null || !readable}
        >
          {busy === "test" ? t.key.testing : t.key.test}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            run("remove", () => removeForexKeyAction({ source }));
          }}
          disabled={busy !== null || !stored}
        >
          {busy === "remove" ? t.key.removing : t.key.remove}
        </Button>
      </div>
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      {message && !error ? (
        <p className="text-muted-foreground text-xs" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}

function PairsSection({ pairs: initial }: { pairs: ForexPair[] }) {
  const [pairs, setPairs] = useState(initial);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function submit(next: string[]) {
    setPending(true);
    setError(null);
    startTransition(() => {
      setForexPairsAction({ pairs: next })
        .then((result) => {
          setPending(false);
          if (result.status === "ok") {
            setPairs(result.pairs);
            setInput("");
          } else {
            setError(t.pairs.errors[result.error]);
          }
        })
        .catch(() => {
          setPending(false);
          setError(t.pairs.errors.unavailable);
        });
    });
  }

  return (
    <section className="flex flex-col gap-2 border-t pt-4" aria-labelledby="forex-pairs-title">
      <h3 id="forex-pairs-title" className="text-sm font-medium">
        {t.pairs.title}
      </h3>
      <p className="text-muted-foreground text-xs">{t.pairs.help}</p>
      <ul className="flex flex-wrap gap-2">
        {pairs.map((pair) => (
          <li
            key={pair}
            className="bg-secondary flex items-center gap-1 rounded-sm py-0.5 pr-0.5 pl-2 font-mono text-xs tabular-nums"
          >
            {forexPairLabel(pair)}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t.pairs.remove(forexPairLabel(pair))}
              disabled={pending}
              onClick={() => {
                submit(pairs.filter((other) => other !== pair));
              }}
            >
              <X aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit([...pairs, input]);
        }}
      >
        <Label htmlFor="forex-pair-input" className="sr-only">
          {t.pairs.add}
        </Label>
        <Input
          id="forex-pair-input"
          placeholder={t.pairs.placeholder}
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
          }}
          className="w-32 font-mono uppercase"
          maxLength={16}
        />
        <Button type="submit" variant="outline" disabled={pending || input.trim().length === 0}>
          {t.pairs.add}
        </Button>
      </form>
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
    </section>
  );
}

function failureLabel(outcome: Extract<PairOutcome, { outcome: "failed" }>): string {
  return `${forexPairLabel(outcome.pair)} (${t.data.reasons[outcome.reason]})`;
}

function refreshSummary(result: RefreshForexActionResult): { text: string; error: boolean } {
  switch (result.status) {
    case "error":
      return { text: t.data.errors[result.error], error: true };
    case "disabled":
      return { text: t.data.off, error: true };
    case "key_unreadable":
      return { text: t.data.keyUnreadable, error: true };
    case "ok": {
      const count = (kind: PairOutcome["outcome"]) =>
        result.pairs.filter((pair) => pair.outcome === kind).length;
      const failed = result.pairs.filter(
        (pair): pair is Extract<PairOutcome, { outcome: "failed" }> => pair.outcome === "failed",
      );
      const parts = [
        count("updated") > 0 ? t.data.outcome.updated(count("updated")) : null,
        count("fresh") > 0 ? t.data.outcome.fresh(count("fresh")) : null,
        count("deferred") > 0 ? t.data.outcome.deferred(count("deferred")) : null,
        failed.length > 0 ? t.data.outcome.failed(failed.map(failureLabel).join(", ")) : null,
        result.specs === "updated" ? t.data.outcome.specs : null,
      ];
      return { text: parts.filter((part) => part !== null).join(" "), error: failed.length > 0 };
    }
  }
}

function DataSection({
  source,
  coverage,
  creditsToday,
}: {
  source: ForexSource | null;
  coverage: PairCoverage[];
  creditsToday: number | null;
}) {
  const [pending, setPending] = useState(false);
  const [summary, setSummary] = useState<{ text: string; error: boolean } | null>(null);

  function refresh() {
    setPending(true);
    setSummary(null);
    startTransition(() => {
      refreshForexDataAction()
        .then((result) => {
          setPending(false);
          setSummary(refreshSummary(result));
        })
        .catch(() => {
          setPending(false);
          setSummary({ text: t.data.errors.unavailable, error: true });
        });
    });
  }

  return (
    <section className="flex flex-col gap-2 border-t pt-4" aria-labelledby="forex-data-title">
      <h3 id="forex-data-title" className="text-sm font-medium">
        {t.data.title}
      </h3>
      {source === null ? (
        <p className="text-muted-foreground text-xs">{t.data.off}</p>
      ) : (
        <>
          <p className="text-muted-foreground text-xs">{t.data.source[source]}</p>
          {creditsToday !== null ? (
            <p className="text-muted-foreground font-mono text-xs tabular-nums">
              {t.data.credits(creditsToday)}
            </p>
          ) : null}
          {coverage.length === 0 ? (
            <p className="text-muted-foreground text-xs">{t.data.empty}</p>
          ) : (
            <Table stacked>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.data.columns.pair}</TableHead>
                  <TableHead className="text-right">{t.data.columns.bars}</TableHead>
                  <TableHead>{t.data.columns.since}</TableHead>
                  <TableHead>{t.data.columns.last}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {coverage.map((row) => (
                  <TableRow key={row.pair}>
                    <TableCell data-label={t.data.columns.pair} className="font-mono">
                      {forexPairLabel(row.pair)}
                    </TableCell>
                    <TableCell
                      data-label={t.data.columns.bars}
                      className="text-right font-mono tabular-nums"
                    >
                      {row.bars.toLocaleString("pt-BR")}
                    </TableCell>
                    <TableCell data-label={t.data.columns.since} className="font-mono tabular-nums">
                      {formatDate(row.first)}
                    </TableCell>
                    <TableCell data-label={t.data.columns.last} className="font-mono tabular-nums">
                      {formatDateTime(row.last)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <div>
            <Button type="button" onClick={refresh} disabled={pending}>
              {pending ? t.data.refreshing : t.data.refresh}
            </Button>
          </div>
        </>
      )}
      {summary ? (
        summary.error ? (
          <ErrorNotice>{summary.text}</ErrorNotice>
        ) : (
          <p className="text-muted-foreground text-xs" role="status">
            {summary.text}
          </p>
        )
      ) : null}
    </section>
  );
}
