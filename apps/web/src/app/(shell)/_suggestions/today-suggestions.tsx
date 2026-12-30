import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";
import { standaloneLink, textAction } from "@/components/text-link";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatSessionDate } from "@/lib/format/date-time";
import { getMyCurrentResearch } from "@/modules/decisions";
import { TodaySuggestionsPanel } from "@/modules/decisions/client";
import { archiveDelayText, settingsTabHref, type SuggestionArchive } from "@/modules/preferences";
import {
  getMyTodaySuggestions,
  pickVariedSuggestions,
  RadarStatusMessage,
  suggestionHeadline,
  t,
  type SuggestionView,
} from "@/modules/radar";

import { SuggestionList } from "./suggestion-list";

// "Sugestões de hoje" (docs/adr/0067): on the watchlist tab the first `limit` cards with a link
// to the rest; on the radar tab all of them. They stay until the radar reads a newer close, with
// a note when that close is overdue (docs/adr/0073). The ones the viewer saw longer ago than
// their chosen delay are listed apart, as links to their pages (docs/adr/0074). Under them,
// "Obter sugestões" with the viewer's latest stored research (docs/adr/0076). `wide` is the panel
// with a whole row to itself.
export async function TodaySuggestions({ limit, wide }: { limit?: number; wide?: boolean }) {
  const [today, research] = await Promise.all([getMyTodaySuggestions(), getMyCurrentResearch()]);
  if (today.kind === "none") {
    return (
      <TodaySuggestionsPanel stored={research} footer={<Disclaimer />}>
        <div data-testid="today-suggestions">
          <RadarStatusMessage status={today.status} />
        </div>
      </TodaySuggestionsPanel>
    );
  }

  const { suggestions, session, overdueSessions, archivedSeen, archive } = today;
  // #378: on the watchlist tab's narrower limit, the varied, per-structure-capped order is
  // picked from first, so one structure flooding the close does not fill the limit on its own.
  const shown = limit === undefined ? suggestions : pickVariedSuggestions(suggestions, limit);

  return (
    <TodaySuggestionsPanel
      stored={research}
      subtitle={t.suggestions.subtitle(formatSessionDate(session))}
      footer={
        <>
          <Disclaimer />
          {archive.enabled && <ArchiveSetting archive={archive} />}
          <About archive={archive} />
        </>
      }
    >
      {overdueSessions > 0 && (
        <p className="text-warning text-xs text-pretty" data-testid="today-suggestions-overdue">
          {t.suggestions.overdue(overdueSessions)}
        </p>
      )}
      <div
        className={cn("flex flex-col gap-3", wide && twoColumns)}
        data-testid="today-suggestions"
      >
        {shown.length > 0 ? (
          <SuggestionList suggestions={shown} />
        ) : (
          <p className="text-muted-foreground text-xs text-pretty">
            {t.suggestions.seenArchive.allArchived}
          </p>
        )}
      </div>
      {shown.length < suggestions.length && (
        <Link href="/?aba=radar" className={cn(standaloneLink, "text-primary self-start text-xs")}>
          {t.suggestions.more(suggestions.length)}
        </Link>
      )}
      {archivedSeen.length > 0 && <ArchivedSeen suggestions={archivedSeen} />}
    </TodaySuggestionsPanel>
  );
}

// The cards are reached as descendants because the seen tracker's `display: contents` wrapper
// stands between them and the grid. A last card alone in its row spans both columns.
const twoColumns =
  "@min-[80rem]:grid @min-[80rem]:grid-cols-2 @min-[80rem]:items-start [&_[data-suggestion-id]:nth-child(odd):not(:has(~[data-suggestion-id]))]:col-span-2";

function Disclaimer() {
  return <p className="text-muted-foreground text-xs text-pretty">{t.suggestions.footnote}</p>;
}

function About({ archive }: { archive: SuggestionArchive }) {
  return (
    <Collapsible className="flex flex-col gap-2">
      <CollapsibleTrigger className={cn(textAction, "group/about self-start")}>
        {t.suggestions.about}
        <ChevronDown
          aria-hidden="true"
          className="size-4 transition-transform group-data-[panel-open]/about:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2">
        <p className="text-muted-foreground text-xs text-pretty">{t.suggestions.order}</p>
        {!archive.enabled && <ArchiveSetting archive={archive} />}
      </CollapsibleContent>
    </Collapsible>
  );
}

function ArchivedSeen({ suggestions }: { suggestions: SuggestionView[] }) {
  return (
    <section
      aria-label={t.suggestions.seenArchive.archivedTitle}
      className="flex flex-col gap-1"
      data-testid="archived-seen-suggestions"
    >
      <h3 className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
        {t.suggestions.seenArchive.archivedTitle}
      </h3>
      <ul className="flex flex-col gap-1 text-xs">
        {suggestions.map((suggestion) => (
          <li key={suggestion.id}>
            <Link href={`/sugestoes/${suggestion.id}`} className={standaloneLink}>
              {suggestionHeadline(suggestion)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ArchiveSetting({ archive }: { archive: SuggestionArchive }) {
  const sentence = archive.enabled
    ? t.suggestions.seenArchive.on(archiveDelayText(archive.afterMinutes))
    : t.suggestions.seenArchive.off;
  return (
    <p
      className="text-muted-foreground text-xs text-pretty"
      data-testid="suggestion-archive-setting"
    >
      {sentence}{" "}
      <Link href={`${settingsTabHref("aparencia")}#sugestoes`} className="text-primary">
        {t.suggestions.seenArchive.adjust}
      </Link>
    </p>
  );
}
