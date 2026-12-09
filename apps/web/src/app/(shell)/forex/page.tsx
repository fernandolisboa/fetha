import type { Metadata } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/modules/auth";
import {
  askForexOpinionAction,
  getMyForexVerdictRecord,
  getMyForexVerdicts,
  t as decisionsT,
} from "@/modules/decisions";
import {
  formatForexMoney,
  ForexDeskStates,
  ForexIdeaRecord,
  ForexIdeasSlot,
  ForexKeyStatusPanel,
  ForexPairList,
  ForexRecommendationsStatus,
  ForexRefreshButton,
  ForexRefreshProvider,
  ForexRiskNotice,
  ForexStrategySwitches,
  ForexStudyAccountPanel,
  forexSetupIncomplete,
  forexStrategyCatalog,
  getMyForexDesk,
  getMyForexIdeasAndRecord,
  getMyForexSummaries,
  setupIncompleteLine,
  t,
} from "@/modules/forex";
import { PageHeader, Panel } from "@/modules/shell";

export const metadata: Metadata = { title: "Fetha · Forex" };

// The desk runs the refresh when it opens; a first fetch asks up to 5000 hourly bars per pair.
export const maxDuration = 300;

export default async function ForexPage() {
  await requireUser();
  const [{ settings, pairs }, { openIdeas, record }] = await Promise.all([
    getMyForexDesk(),
    getMyForexIdeasAndRecord(),
  ]);
  const { source, study } = settings;
  const keyReadable =
    source === null ||
    (source === "oanda" ? settings.oanda.readable : settings.twelveData.readable);
  const usable = source !== null && keyReadable;
  const strategies = forexStrategyCatalog.map((entry) => ({
    id: entry.id,
    name: entry.definition.name,
    timeframe: entry.definition.timeframe,
    evidence: entry.evidence,
  }));
  const enabledStrategyIds = study.enabledStrategies ?? forexStrategyCatalog.map((e) => e.id);
  const summaries = usable ? await getMyForexSummaries(settings.pairs, enabledStrategyIds) : [];
  const [storedVerdicts, opinionRecord] = await Promise.all([
    getMyForexVerdicts(openIdeas.map((idea) => idea.ideaId)),
    getMyForexVerdictRecord(),
  ]);
  // docs/adr/0090 section 14: `forex` never carries the alert-code labels (it may not import
  // `decisions`), so the page labels each stored verdict's alerts here, with the same copy the
  // live "Pedir a opinião do Fetha" answer already carries, before handing plain data down.
  const verdicts = new Map(
    Array.from(storedVerdicts.entries(), ([ideaId, verdict]) => [
      ideaId,
      {
        ideaId,
        verdict: verdict.verdict,
        justification: verdict.justification,
        alerts: verdict.alerts.map((alert) => decisionsT.forexResearch.alerts[alert]),
      },
    ]),
  );
  const hints = Object.fromEntries(
    pairs.flatMap((row) => (row.spreadHint ? [[row.pair, row.spreadHint]] : [])),
  );
  const setup = forexSetupIncomplete(
    study,
    pairs.map(({ pair, hasBars, history }) => ({ pair, hasBars, history })),
  );
  const setupIncomplete =
    usable && setup !== null ? t.screen.setupIncomplete(setupIncompleteLine(setup)) : null;

  return (
    <ForexRefreshProvider refreshOnOpen={usable} openIdeas={openIdeas} summaries={summaries}>
      <div className="flex min-w-0 flex-col gap-[14px] px-5 py-4">
        <PageHeader
          overline={t.screen.overline}
          headline={t.screen.headline}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {usable ? <ForexRefreshButton setupIncomplete={setupIncomplete} /> : null}
              <Link
                href="/configuracoes/forex"
                className={buttonVariants({ variant: "outline", className: "max-md:min-h-11" })}
              >
                {t.screen.keysLink}
              </Link>
            </div>
          }
        />
        {source !== null ? (
          <ul className="flex flex-wrap gap-2">
            <li>
              <Badge variant="secondary">
                {source === "oanda"
                  ? t.screen.source.oanda(settings.oandaEnvironment)
                  : t.screen.source.twelve_data}
              </Badge>
            </li>
            <li>
              <Badge variant="secondary" className="font-mono tabular-nums">
                {t.screen.account(
                  study.accountCurrency,
                  study.capitalMinor === null
                    ? null
                    : formatForexMoney(study.capitalMinor, study.accountCurrency),
                )}
              </Badge>
            </li>
          </ul>
        ) : null}
        <ForexRiskNotice />
        <ForexRecommendationsStatus />
        <ForexDeskStates
          input={{
            source,
            keyReadable,
            study,
            pairs: pairs.map(({ pair, hasBars, history }) => ({ pair, hasBars, history })),
            ideas: { open: openIdeas.length, new: 0 },
            record: { scored: record.reduce((sum, row) => sum + row.scored, 0) },
          }}
        />
        {usable ? (
          <div className="@container">
            <div className="grid items-start gap-[14px] @min-[64rem]:grid-cols-[minmax(0,1fr)_320px]">
              <div className="flex min-w-0 flex-col gap-[14px]">
                <Panel title={t.pairList.title} className="min-w-0">
                  <ForexPairList pairs={pairs} />
                </Panel>
                <ForexIdeasSlot
                  openIdeas={openIdeas}
                  verdicts={verdicts}
                  askOpinion={askForexOpinionAction}
                />
                <ForexIdeaRecord record={record} opinionRecord={opinionRecord} />
              </div>
              <div className="flex min-w-0 flex-col gap-[14px]">
                <ForexStudyAccountPanel
                  study={study}
                  pairs={settings.pairs}
                  source={source}
                  hints={hints}
                />
                <ForexKeyStatusPanel
                  source={source}
                  twelveData={settings.twelveData}
                  oanda={settings.oanda}
                />
                <ForexStrategySwitches strategies={strategies} enabled={study.enabledStrategies} />
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </ForexRefreshProvider>
  );
}
