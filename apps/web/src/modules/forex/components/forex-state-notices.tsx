import Link from "next/link";

import { ErrorNotice } from "@/components/error-notice";
import { buttonVariants } from "@/components/ui/button";

import { forexPairLabel } from "../forex-types";
import { failedPairLines, stoppedEarlyLines } from "../refresh-copy";
import type { ForexScreenState } from "../screen-state";
import { t } from "../strings";

const SETTINGS_HREF = "/configuracoes/forex";
const s = t.screen;

function joinMissing(state: Extract<ForexScreenState, { kind: "setup_incomplete" }>): string {
  const parts = [
    state.capitalMissing ? s.missingCapital : null,
    state.pairsWithoutSpread.length > 0
      ? s.missingSpread(state.pairsWithoutSpread.map(forexPairLabel).join(", "))
      : null,
  ];
  return parts.filter((part) => part !== null).join("; ");
}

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
      <Link href={SETTINGS_HREF} className={buttonVariants({ className: "w-fit max-md:min-h-11" })}>
        {s.noKey.save}
      </Link>
      <div className="flex flex-col gap-1 text-[13px]">
        <p className="text-muted-foreground">{s.noKey.lessons}</p>
        <Link
          href="/aprender/what-is-forex"
          className="text-primary w-fit underline-offset-4 hover:underline max-md:py-2.5"
        >
          {s.noKey.lessonWhatIsForex}
        </Link>
        <Link
          href="/aprender/forex-strategy-evidence"
          className="text-primary w-fit underline-offset-4 hover:underline max-md:py-2.5"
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
      className="border-border border-l-warning bg-card flex max-w-[72ch] flex-col gap-3 rounded-[var(--radius)] border border-l-2 p-4"
    >
      <h2 id="forex-key-unreadable" className="text-[15px] font-medium">
        {s.keyUnreadable.title}
      </h2>
      <p className="text-[13px] text-pretty">{s.keyUnreadable.body}</p>
      <Link href={SETTINGS_HREF} className={buttonVariants({ className: "w-fit max-md:min-h-11" })}>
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
      return <Line tone="warning">{s.setupIncomplete(joinMissing(state))}</Line>;
    case "first_fetch":
      return <Line>{s.firstFetch}</Line>;
    case "first_backfill":
      return <Line>{s.firstBackfill}</Line>;
    case "running":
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
