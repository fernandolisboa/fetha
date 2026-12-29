import Link from "next/link";
import type { RelativeStrengthReading, Ticker } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import { Panel } from "@/modules/shell";

import { standingSentences } from "../sentences";
import { standingOf, type Standing } from "../standing";
import { t } from "../strings";
import { RecordSection } from "./record-section";

const linkClass = "text-primary underline-offset-4 hover:underline max-md:py-3";

function StandingText({ standing }: { standing: Standing }) {
  const sentences = standingSentences(standing);
  if (standing.kind === "sibling") {
    const [before, after] = sentences.join(" ").split(standing.compared);
    return (
      <p>
        {before}
        <Link href={`/ativos/${standing.compared}`} className="font-mono uppercase underline">
          {standing.compared}
        </Link>
        {after}
      </p>
    );
  }
  return <p>{sentences.join(" ")}</p>;
}

export function AssetStandingPanel({
  reading,
  ticker,
  rankingHref,
}: {
  reading: RelativeStrengthReading | null;
  ticker: Ticker;
  rankingHref: string;
}) {
  const standing = reading ? standingOf(reading, ticker) : null;
  return (
    <Panel
      title={t.title}
      subtitle={reading ? t.subtitle(formatSessionDate(reading.session)) : undefined}
    >
      <div className="flex flex-col gap-3 text-[13px]">
        {standing ? (
          <>
            <StandingText standing={standing} />
            {standing.kind === "ranked" && (
              <p className="text-muted-foreground text-xs">{t.latestMonthLeftOut}</p>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">{t.noRanking}</p>
        )}
        <RecordSection folded group={standing?.kind === "ranked" ? standing.group : null} />
        <Link href={rankingHref} className={`${linkClass} self-start text-xs`}>
          {t.seeRanking}
        </Link>
      </div>
    </Panel>
  );
}
