import Link from "next/link";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { ErrorNotice } from "@/components/error-notice";
import { buttonVariants } from "@/components/ui/button";

import { failedPairLines, setupIncompleteLine, stoppedEarlyLines } from "../refresh-copy";
import type { ForexScreenState } from "../screen-state";
import { t } from "../strings";

const SETTINGS_HREF = "/configuracoes/forex";
const s = t.screen;

function NoKey() {
  return (
    <section
      aria-labelledby="forex-no-key"
      className="border-border bg-card flex max-w-[72ch] flex-col gap-3 rounded-[var(--radius)] border p-4"
    >
      <h2 id="forex-no-key" className="text-[15px] font-medium">
        {s.noKey.title}
      </h2>
      <p className="text-[13px] text-pretty">{s.noKey.body}</p>
      <ul className="text-muted-foreground flex list-disc flex-col gap-1 pl-4 text-[13px]">
        <li>{s.noKey.twelveData}</li>
        <li>{s.noKey.oanda}</li>
      </ul>
      <Link href={SETTINGS_HREF} className={buttonVariants({ className: "w-fit" })}>
        {s.noKey.save}
      </Link>
      <div className="flex flex-col gap-1 text-[13px]">
        <p className="text-muted-foreground">{s.noKey.lessons}</p>
        <Link href="/aprender/what-is-forex" className={cn(standaloneLink, "text-primary w-fit")}>
          {s.noKey.lessonWhatIsForex}
        </Link>
        <Link
          href="/aprender/forex-strategy-evidence"
          className={cn(standaloneLink, "text-primary w-fit")}
        >
          {s.noKey.lessonEvidence}
        </Link>
      </div>
    </section>
  );
}

function KeyUnreadable() {
  return (
    <section
      aria-labelledby="forex-key-unreadable"
      className="border-warning bg-card flex max-w-[72ch] flex-col gap-3 rounded-[var(--radius)] border p-4"
    >
      <h2 id="forex-key-unreadable" className="text-[15px] font-medium">
        {s.keyUnreadable.title}
      </h2>
      <p className="text-[13px] text-pretty">{s.keyUnreadable.body}</p>
      <Link href={SETTINGS_HREF} className={buttonVariants({ className: "w-fit" })}>
        {s.keyUnreadable.save}
      </Link>
    </section>
  );
}

function Line({ children, tone }: { children: string; tone?: "warning" }) {
  return (
    <p
      className={
        tone === "warning"
          ? "border-l-warning border-l-2 pl-3 text-[13px] text-pretty"
          : "text-muted-foreground text-[13px] text-pretty"
      }
    >
      {children}
    </p>
  );
}

function Notice({ state }: { state: ForexScreenState }) {
  switch (state.kind) {
    case "no_key":
      return <NoKey />;
    case "key_unreadable":
      return <KeyUnreadable />;
    case "setup_incomplete":
      return <Line tone="warning">{s.setupIncomplete(setupIncompleteLine(state))}</Line>;
    case "first_fetch":
      return <Line>{s.firstFetch}</Line>;
    case "first_backfill":
      return <Line>{s.firstBackfill}</Line>;
    case "running":
      return null;
    // Rendered by the page itself, in the main column, once the cards and the record panel land
    // (next slice); not a notice.
    case "ideas":
    case "record":
      return null;
    case "stopped_early":
      return (
        <>
          {stoppedEarlyLines(state.deferred, state.retryAfterSeconds).map((line) => (
            <Line key={line} tone="warning">
              {line}
            </Line>
          ))}
        </>
      );
    case "error":
      return (
        <>
          {state.refresh !== null ? (
            <ErrorNotice>{t.data.errors[state.refresh]}</ErrorNotice>
          ) : null}
          {failedPairLines(state.pairs).map((line) => (
            <ErrorNotice key={line}>{line}</ErrorNotice>
          ))}
        </>
      );
  }
}

// What each state of the desk says (docs/adr/0090 section 2); "running" is the action's own label
// and the live region beside it, not a notice.
export function ForexStateNotices({ states }: { states: readonly ForexScreenState[] }) {
  const shown = states.filter((state) => state.kind !== "running");
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="forex-states">
      {shown.map((state) => (
        <Notice key={state.kind} state={state} />
      ))}
    </div>
  );
}
