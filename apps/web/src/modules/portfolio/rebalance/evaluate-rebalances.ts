import { sessionDateSchema } from "@fetha/contracts";

import type { Database } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import { tradingSessionForDate } from "@/modules/market-data";

import { PortfoliosRepository } from "../portfolios-repository";
import { rebalanceCheck } from "./due";
import { RebalanceProposalsRepository } from "./proposals-repository";
import { proposeForPortfolio } from "./propose";
import { portfoliosWithTargets, RebalanceTargetsRepository } from "./targets-repository";

export interface EvaluateRebalancesOutcome {
  portfoliosEvaluated: number;
  portfoliosSkipped: number;
  proposalsWritten: number;
  empty: number;
  errors: number;
}

export interface EvaluateRebalancesOptions {
  deadlineAt?: number;
  now?: () => number;
}

function emptyOutcome(): EvaluateRebalancesOutcome {
  return { portfoliosEvaluated: 0, portfoliosSkipped: 0, proposalsWritten: 0, empty: 0, errors: 0 };
}

// docs/adr/0093 "When a proposal is due": every non-archived portfolio with a target, at the
// as-of session's close. A proposal without trades is counted, never stored, and supersedes the
// open proposals it shows are stale ("Stale proposals"): a calendar check (band "0") all of them,
// a band check only the band ones, since a calendar proposal rebalances drift inside the band. A
// re-run of the same session stores nothing new (the unique index on portfolio and session). The
// write and the calendar check commit together, so a crash between them cannot leave a proposal
// whose period still reads unchecked and gets a second one.
export async function evaluateRebalances(
  db: Database,
  asOfSession: string,
  options: EvaluateRebalancesOptions = {},
): Promise<EvaluateRebalancesOutcome> {
  const parsed = sessionDateSchema.safeParse(asOfSession);
  if (!parsed.success) return emptyOutcome();
  const session = parsed.data;
  const trading = await tradingSessionForDate(db, session);
  if (!trading) return emptyOutcome();
  const now = options.now ?? Date.now;

  const outcome = emptyOutcome();
  for (const owner of await portfoliosWithTargets(db)) {
    if (options.deadlineAt !== undefined && now() >= options.deadlineAt) {
      outcome.portfoliosSkipped += 1;
      continue;
    }
    const user: ScopedUser = { id: owner.userId };
    try {
      const targets = new RebalanceTargetsRepository(db, user);
      const portfolio = await new PortfoliosRepository(db, user).resolveWritable(owner.portfolioId);
      const target = portfolio ? await targets.forPortfolio(portfolio) : null;
      if (!portfolio || !target) {
        outcome.errors += 1;
        continue;
      }
      outcome.portfoliosEvaluated += 1;
      const check = rebalanceCheck(
        target.policy,
        session,
        await targets.lastCalendarCheck(portfolio),
      );
      if (!check) continue;
      const result = await proposeForPortfolio(db, user, portfolio, target, {
        at: trading.close,
        band: check.band,
      });
      if (!result.ok) {
        outcome.errors += 1;
        continue;
      }
      const proposals = new RebalanceProposalsRepository(db, user);
      const empty = result.proposal.trades.length === 0;
      const written = await db.transaction(async (tx) => {
        const stored = empty
          ? await proposals
              .supersedeOpen(
                portfolio,
                {
                  through: session,
                  ...(check.trigger === "band" ? { trigger: "band" as const } : {}),
                },
                tx,
              )
              .then(() => false)
          : await proposals.record(
              portfolio,
              { session, trigger: check.trigger, proposal: result.proposal },
              tx,
            );
        if (check.trigger === "calendar") await targets.markCalendarChecked(portfolio, session, tx);
        return stored;
      });
      if (empty) outcome.empty += 1;
      if (written) outcome.proposalsWritten += 1;
    } catch (error) {
      console.error(
        "rebalance evaluation failed for one portfolio",
        error instanceof Error ? error.name : "error",
      );
      outcome.errors += 1;
    }
  }
  return outcome;
}
