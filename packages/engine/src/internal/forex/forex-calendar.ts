import type { ForexTimeframe, SessionDate } from "@fetha/contracts";
import type { ForexCalendar, ForexCalendarInput, Result } from "../../api";
import { err, invalidInput } from "../errors";
import { forexCandleSlotsInRange, forexSessionsInRange } from "./calendar";
import { parseSessionDate } from "./us-eastern";

const MIN_FOREX_SESSION_DATE: SessionDate = "1987-01-01";
const MAX_FOREX_SESSION_DATE: SessionDate = "2099-12-31";

// Mirrors `@fetha/contracts`'s `forexTimeframes` by value, the way `api.ts`'s own
// `optionRights`/`exerciseStyles` mirror their contracts counterparts: the engine never imports
// a runtime value from contracts, only its derived types.
export const forexTimeframes = ["60m", "240m", "D1"] as const satisfies readonly ForexTimeframe[];

export function computeForexCalendar(input: ForexCalendarInput): Result<ForexCalendar> {
  const { from, to, timeframe } = input;

  if (!parseSessionDate(from)) return err(invalidInput("from", `not a valid date: ${from}`));
  if (!parseSessionDate(to)) return err(invalidInput("to", `not a valid date: ${to}`));
  if (!(forexTimeframes as readonly string[]).includes(timeframe)) {
    return err(invalidInput("timeframe", `not a valid forex timeframe: ${timeframe}`));
  }
  if (from > to) return err(invalidInput("from", "from must not be after to"));
  if (from < MIN_FOREX_SESSION_DATE) {
    return err(invalidInput("from", `must not be before ${MIN_FOREX_SESSION_DATE}`));
  }
  if (to > MAX_FOREX_SESSION_DATE) {
    return err(invalidInput("to", `must not be after ${MAX_FOREX_SESSION_DATE}`));
  }

  const sessions = forexSessionsInRange(from, to);
  return {
    ok: true,
    value: { timeframe, sessions, slots: forexCandleSlotsInRange(sessions, timeframe) },
  };
}
