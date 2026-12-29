import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatDateTime } from "@/lib/format/date-time";

import type { ForexOpinionVerdictView } from "../forex-opinion";
import type { ForexSummaryCardState } from "../forex-summary-model";
import type { ForexIdeaCardModel } from "../idea-card-model";
import type { ForexIdeaOutcomeCopy } from "../forex-ideas-view";
import { forexPairLabel } from "../forex-types";
import { forexStrategyById } from "../strategy-catalog";
import { t } from "../strings";
import { ForexStrategyEvidence } from "./forex-strategy-view";

const c = t.card;
const sum = t.summaries;

export function Figure({
  label,
  value,
  hint,
  token,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  token?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">{label}</dt>
      <dd
        className="font-mono text-[13px] tabular-nums"
        style={token ? { color: `var(${token})` } : undefined}
      >
        {value}
      </dd>
      {hint ? <span className="text-faint text-[11px]">{hint}</span> : null}
    </div>
  );
}

// docs/adr/0090 section 6, item 3: Arrisca / Ganha até / Ganho ÷ risco, the row shared with the
// research idea card's own `PayoffFigures` in spirit (forex figures are already formatted
// strings, not `Centavos`, so this is its own small component rather than that one reused).
function ForexIdeaFigures({ model }: { model: ForexIdeaCardModel }) {
  const hasTarget = model.levels.target !== null;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 @min-[26rem]:grid-cols-3">
      <Figure label={c.figures.risk} value={model.figures.risk} />
      <Figure
        label={c.figures.reward}
        value={model.figures.reward}
        token={hasTarget ? "--up" : undefined}
      />
      {model.figures.rewardToRisk !== null ? (
        <Figure label={c.figures.rewardToRisk} value={model.figures.rewardToRisk} />
      ) : null}
    </dl>
  );
}

function ForexIdeaLevels({ model }: { model: ForexIdeaCardModel }) {
  const { levels } = model;
  return (
    <dl className="grid grid-cols-1 gap-3 @min-[30rem]:grid-cols-3">
      <Figure label={c.levels.entryLabel} value={levels.entry.price} hint={levels.entry.note} />
      <Figure
        label={c.levels.stop}
        value={
          <>
            {levels.stop.price}
            {levels.stop.pips !== null ? (
              <span className="text-muted-foreground"> · {levels.stop.pips}</span>
            ) : null}
          </>
        }
      />
      {levels.target !== null ? (
        <Figure
          label={c.levels.target}
          value={
            <>
              {levels.target.price}
              {levels.target.pips !== null ? (
                <span className="text-muted-foreground"> · {levels.target.pips}</span>
              ) : null}
            </>
          }
        />
      ) : (
        <Figure label={c.levels.target} value="—" hint={levels.noTargetNote ?? undefined} />
      )}
    </dl>
  );
}

function ForexIdeaSize({ model }: { model: ForexIdeaCardModel }) {
  const { size } = model;
  return (
    <dl className="grid grid-cols-2 gap-3 @min-[30rem]:grid-cols-4">
      <Figure label={c.size.units} value={size.units} />
      <Figure label={c.size.lots} value={size.lots} />
      <Figure
        label={c.size.margin}
        value={size.margin.required}
        hint={c.size.marginHint(size.margin.leverage, size.margin.sourceLabel)}
      />
    </dl>
  );
}

// ADR-0090 section 7's BRL line, with only the numbers (the amount, the PTAX rate and its date)
// in `--font-mono` tabular, the words around them in the body font (DESIGN.md).
function ForexIdeaBrlLine({ brl }: { brl: Extract<ForexIdeaCardModel["brl"], { status: "ok" }> }) {
  return (
    <span className="text-muted-foreground text-xs">
      <span className="font-mono tabular-nums">{brl.amount}</span>
      {brl.ptax !== null ? (
        <>
          {" · "}
          {c.brl.ptaxLabel} <span className="font-mono tabular-nums">{brl.ptax.rate}</span>{" "}
          {c.brl.ptaxOf} <span className="font-mono tabular-nums">{brl.ptax.date}</span>
        </>
      ) : null}
      {brl.stale ? ` · ${c.brl.stale}` : null}
    </span>
  );
}

function ForexIdeaCosts({ model }: { model: ForexIdeaCardModel }) {
  const { costs, brl } = model;
  return (
    <div className="flex flex-col gap-1.5 text-[13px]">
      <div className="flex flex-wrap gap-4">
        {costs.spread !== null ? (
          <span>
            <span className="text-muted-foreground">{c.costs.spread}: </span>
            <span className="font-mono tabular-nums">{costs.spread.pips}</span>{" "}
            <span className="text-muted-foreground">
              ({costs.spread.cost}, {costs.spread.sourceLabel})
            </span>
          </span>
        ) : null}
        <span>
          <span className="text-muted-foreground">{c.costs.slippage}: </span>
          <span className="font-mono tabular-nums">{costs.slippagePips}</span>
        </span>
        {costs.swapNotModeled ? (
          <span className="text-muted-foreground">{c.costs.swapNotModeled}</span>
        ) : (
          <span>
            <span className="text-muted-foreground">{c.costs.swapPerNight}: </span>
            <span className="font-mono tabular-nums">{costs.swapPerNight ?? "—"}</span>
          </span>
        )}
      </div>
      <span className="text-muted-foreground text-xs">
        {costs.timeLimitLabel} <span className="font-mono tabular-nums">{costs.timeLimitDate}</span>
      </span>
      {brl.status === "ok" ? <ForexIdeaBrlLine brl={brl} /> : null}
      {brl.status === "missing" ? (
        <span className="text-muted-foreground text-xs">{brl.text}</span>
      ) : null}
    </div>
  );
}

function ForexIdeaDetails({ model }: { model: ForexIdeaCardModel }) {
  const { details } = model;
  if (details.indicators.length === 0 && details.notes.length === 0) return null;
  return (
    <Collapsible className="group/details border-line-soft border-t pt-2.5">
      <CollapsibleTrigger className="text-primary touch:min-h-11 flex min-h-8 items-center gap-1 text-[13px]">
        {c.details.title}
        <ChevronRight
          aria-hidden="true"
          className="size-4 transition-transform group-data-open/details:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2 pt-2">
        {details.indicators.length > 0 ? (
          <div className="flex flex-col gap-0.5">
            <p className="text-muted-foreground text-xs">{c.details.indicators}</p>
            <ul className="flex flex-col gap-0.5">
              {details.indicators.map((reading, index) => (
                <li
                  key={`${reading.label}-${String(index)}`}
                  className="font-mono text-[12px] tabular-nums"
                >
                  {reading.label}: {reading.value ?? "—"}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {details.notes.length > 0 ? (
          <ul className="text-muted-foreground flex flex-col gap-0.5 text-xs">
            {details.notes.map((note, index) => (
              <li key={`${String(index)}-${note}`}>{note}</li>
            ))}
          </ul>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
}

// docs/adr/0090 section 6, item 7 and section 10: the strategy-on-this-pair backtest summary,
// compact figures from the stored envelope only (`forexSummaryFigures`, never recomputed here),
// and its pending, stale or failed states. `none` (not ready, no spread) renders nothing: the
// precondition for an idea to exist at all already implies a spread.
function ForexIdeaSummary({ summary }: { summary: ForexSummaryCardState }) {
  if (summary.kind === "none") return null;
  if (summary.kind !== "ready") {
    const label =
      summary.kind === "pending_history"
        ? sum.pending.awaitingHistory
        : summary.kind === "computing"
          ? sum.pending.computing
          : summary.kind === "failed"
            ? summary.message
            : sum.pending.queued;
    return (
      <div className="border-line-soft border-t pt-2.5">
        <p className="text-muted-foreground text-[13px]">
          <span className="font-medium">{sum.title}: </span>
          {label}
        </p>
      </div>
    );
  }
  const { figures } = summary;
  return (
    <div className="border-line-soft flex flex-col gap-2 border-t pt-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-medium">{sum.title}</p>
        <span className="text-muted-foreground font-mono text-[12px] tabular-nums">
          {figures.period}
          {summary.stale ? ` · ${sum.stale}` : ""}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 @min-[26rem]:grid-cols-4">
        <Figure label={sum.figures.totalReturn} value={figures.totalReturn} />
        <Figure
          label={sum.figures.cagr}
          value={figures.cagr ?? "—"}
          hint={figures.cagr === null ? undefined : sum.annualizedBasis}
        />
        <Figure label={sum.figures.maxDrawdown} value={figures.maxDrawdown} />
        <Figure
          label={sum.figures.sharpe}
          value={figures.sharpe ?? "—"}
          hint={figures.sharpe === null ? undefined : sum.annualizedBasis}
        />
        <Figure label={sum.figures.winRate} value={figures.winRate ?? "—"} />
        <Figure label={sum.figures.operations} value={String(figures.operations)} />
        <Figure label={sum.figures.stopOuts} value={String(figures.stopOuts)} />
      </dl>
      <p className="text-muted-foreground text-xs">
        <span className="font-medium">{sum.figures.costsPaid}: </span>
        {sum.figures.spread} <span className="font-mono tabular-nums">{figures.costs.spread}</span>
        {" · "}
        {sum.figures.slippage}{" "}
        <span className="font-mono tabular-nums">{figures.costs.slippage}</span>
        {" · "}
        {figures.costs.swap === null ? (
          sum.figures.swapNotModeled
        ) : (
          <>
            {sum.figures.swap} <span className="font-mono tabular-nums">{figures.costs.swap}</span>
          </>
        )}
      </p>
      <p className="text-faint text-xs">{figures.basisLine}</p>
      {figures.notes.map((note) => (
        <p key={note} className="text-muted-foreground text-xs">
          {note}
        </p>
      ))}
      {summary.recalcFailed !== null ? (
        <p className="text-destructive text-xs">{summary.recalcFailed}</p>
      ) : null}
      {summary.timeExitNote !== null ? (
        <p className="text-muted-foreground text-xs">{summary.timeExitNote}</p>
      ) : null}
    </div>
  );
}

// docs/adr/0090 section 14: Fetha's own verdict on this idea ("Eu entraria" / "Eu esperaria" /
// "Eu não entraria"), its justification and the alerts it raised, already labeled pt-BR strings
// (the server labels them; `forex` never carries the closed alert-code list).
export function ForexIdeaVerdict({ verdict }: { verdict: ForexOpinionVerdictView }) {
  return (
    <div
      className="border-line-soft flex flex-col gap-2 border-t pt-2.5"
      data-testid="forex-idea-verdict"
    >
      <p className="text-[13px] font-medium">{t.opinion.groups[verdict.verdict]}</p>
      <p className="text-[13px] text-pretty">{verdict.justification}</p>
      {verdict.alerts.length > 0 ? (
        <ul aria-label={t.opinion.alertsLabel} className="flex flex-wrap gap-1.5">
          {verdict.alerts.map((label) => (
            <li key={label}>
              <Badge variant="secondary" className="h-auto min-h-5 whitespace-normal">
                {label}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// docs/adr/0090 section 6, items 1-6 and 8 (no OANDA chart: out of this PR). Every figure is read
// from `ForexIdeaCardModel`, never recomputed. `summary` is the section 7 backtest summary,
// optional only for callers (like the fixture-driven tests) with no orchestrator behind it.
// `verdict`, present once Fetha has given its own opinion on this idea (docs/adr/0090 section
// 14), renders right after it.
export function ForexIdeaCard({
  model,
  summary,
  verdict,
  badge,
}: {
  model: ForexIdeaCardModel;
  summary?: ForexSummaryCardState;
  verdict?: ForexOpinionVerdictView | null;
  badge?: ReactNode;
}) {
  return (
    <article
      className="border-line @container flex min-w-0 flex-col gap-3 rounded-[var(--radius)] border p-3"
      data-testid="forex-idea-card"
      aria-label={model.title}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h4 className="text-[13px] font-semibold">{model.title}</h4>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-xs">{model.strategyName}</span>
            <ForexStrategyEvidence evidence={model.evidence} />
          </div>
        </div>
        {badge}
      </div>
      <p className="text-[13px] text-pretty">{model.sentence}</p>
      <ForexIdeaFigures model={model} />
      <ForexIdeaLevels model={model} />
      <ForexIdeaSize model={model} />
      <ForexIdeaCosts model={model} />
      {summary !== undefined ? <ForexIdeaSummary summary={summary} /> : null}
      {verdict ? <ForexIdeaVerdict verdict={verdict} /> : null}
      <ForexIdeaDetails model={model} />
    </article>
  );
}

// docs/adr/0090 section 8: "o sinal continua (<time>)" only while this click's own signal run
// named this idea as the one still holding (`continuingAt`); otherwise the generic "aberta há N
// barras" duration, read from the persisted idea alone.
export function ForexIdeaOpenBadge({
  barsOpen,
  continuingAt,
}: {
  barsOpen: number;
  continuingAt: string | null;
}) {
  return (
    <Badge variant="secondary" className="font-mono tabular-nums">
      {continuingAt === null
        ? t.ideas.openedBadge(barsOpen)
        : t.ideas.continuesBadge(formatDateTime(new Date(continuingAt)))}
    </Badge>
  );
}

export function ForexIdeaNewBadge() {
  return <Badge>{t.ideas.newBadge}</Badge>;
}

// docs/adr/0090 section 11: fixed copy only for a strategy×pair with no idea, shown as a compact
// hairline row rather than a card.
export function ForexIdeaOutcomeRow({ outcome }: { outcome: ForexIdeaOutcomeCopy }) {
  const entry = forexStrategyById(outcome.strategyId);
  const name = entry?.definition.name ?? outcome.strategyId;
  return (
    <div
      data-stack="row"
      className="border-line-soft flex flex-wrap items-baseline justify-between gap-2 border-b py-1.5 text-[13px] last:border-b-0"
    >
      <span className="font-medium">
        {name} · {forexPairLabel(outcome.pair)}
      </span>
      <span className="text-muted-foreground">{outcome.message}</span>
    </div>
  );
}
