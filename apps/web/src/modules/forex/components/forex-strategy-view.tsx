import type { ForexStrategyCatalogEntry } from "@fetha/contracts";

import { standaloneLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { formatSessionDate } from "@/lib/format/date-time";
import { cn } from "@/lib/utils";
import { Panel } from "@/modules/shell/client";

import { forexRulesText, type RuleLine } from "../rule-text";
import type { ForexCatalogId } from "../strategy-catalog";
import { t } from "../strings";

const page = t.strategyPage;

function Lines({ lines }: { lines: readonly RuleLine[] }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {lines.map((line, index) => (
        <li
          key={`${String(index)}-${line.text}`}
          className="font-mono text-[12px] tabular-nums"
          style={{ paddingLeft: `${String(line.depth * 16)}px` }}
        >
          {line.text}
        </li>
      ))}
    </ul>
  );
}

export function ForexStrategyEvidence({ evidence }: { evidence: "documented" | "weak" }) {
  return (
    <Badge variant="outline" className={cn(evidence === "weak" && "border-warning text-warning")}>
      {page.evidence[evidence]}
    </Badge>
  );
}

// A reference strategy as the catalog states it (docs/adr/0090 section 2): the rules rendered from
// the definition, the prose keyed by catalog id, the sources with their links.
export function ForexStrategyView({
  id,
  entry,
}: {
  id: ForexCatalogId;
  entry: ForexStrategyCatalogEntry;
}) {
  const prose = t.strategyProse[id];
  const rules = forexRulesText(entry.definition);
  return (
    <div className="@container">
      <div className="grid items-start gap-[14px] @min-[64rem]:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-[14px]">
          <Panel title={page.summary}>
            <p className="max-w-[72ch] text-[13px] text-pretty">{prose.summary}</p>
          </Panel>
          <Panel title={page.rules}>
            <div className="grid gap-4 @min-[40rem]:grid-cols-2">
              {rules.sides.map((side) => (
                <section key={side.side} className="flex min-w-0 flex-col gap-2">
                  <h3 className="text-[13px] font-medium">{t.rule.side[side.side]}</h3>
                  <p className="text-muted-foreground text-xs">{t.rule.entry}</p>
                  <Lines lines={side.entry} />
                  <p className="text-muted-foreground text-xs">{t.rule.exits}</p>
                  <ol className="flex list-decimal flex-col gap-1 pl-5 text-[13px]">
                    {side.exits.map((exit, index) => (
                      <li key={`${String(index)}-${exit.text}`}>
                        {exit.text}
                        {exit.lines.length > 0 ? <Lines lines={exit.lines} /> : null}
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
            </div>
            <p className="text-[13px]">
              <span className="text-muted-foreground">{t.rule.sizing}: </span>
              {rules.sizing}
            </p>
          </Panel>
          <Panel title={page.departures}>
            <ul className="flex max-w-[72ch] list-disc flex-col gap-1.5 pl-4 text-[13px] text-pretty">
              {prose.departures.map((departure) => (
                <li key={departure}>{departure}</li>
              ))}
            </ul>
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-[14px]">
          {entry.definition.timeframe === "D1" ? (
            <Panel title={page.rollTitle} className="border-warning">
              <p className="text-[13px] text-pretty">{page.roll}</p>
            </Panel>
          ) : null}
          <Panel title={page.sources}>
            <ul className="flex flex-col gap-3">
              {entry.references.map((reference) => (
                <li key={reference.title} className="flex flex-col gap-0.5 text-[13px]">
                  {reference.url ? (
                    <a
                      href={reference.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(standaloneLink, "text-primary")}
                    >
                      {reference.title}
                    </a>
                  ) : (
                    <span>{reference.title}</span>
                  )}
                  <span className="text-muted-foreground text-xs">{reference.section}</span>
                  <span className="text-faint font-mono text-[11px] tabular-nums">
                    {page.readOn(formatSessionDate(reference.readOn))}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
