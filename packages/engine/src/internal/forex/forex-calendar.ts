import type { ForexTimeframe, SessionDate } from "@fetha/contracts";
import type { ForexCalendar, ForexCalendarInput, Result } from "../../api";
import { err, invalidInput } from "../errors";
import { forexCandleSlotsInRange, forexSessionsInRange } from "./calendar";

const MIN_FOREX_SESSION_DATE: SessionDate = "1987-01-01";

// Mirrors `@fetha/contracts`'s `forexTimeframes` by value, the way `api.ts`'s own
// `optionRights`/`exerciseStyles` mirror their contracts counterparts: the engine never imports
// a runtime value from contracts, only its derived types.
const forexTimeframes = ["60m", "240m", "D1"] as const satisfies readonly ForexTimeframe[];

function isValidSessionDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function computeForexCalendar(input: ForexCalendarInput): Result<ForexCalendar> {
  const { from, to, timeframe } = input;

  if (!isValidSessionDate(from)) return err(invalidInput("from", `not a valid date: ${from}`));
  if (!isValidSessionDate(to)) return err(invalidInput("to", `not a valid date: ${to}`));
  if (!(forexTimeframes as readonly string[]).includes(timeframe)) {
    return err(invalidInput("timeframe", `not a valid forex timeframe: ${timeframe}`));
  }
  if (from > to) return err(invalidInput("from", "from must not be after to"));
  if (from < MIN_FOREX_SESSION_DATE) {
    return err(invalidInput("from", `must not be before ${MIN_FOREX_SESSION_DATE}`));
  }

  const sessions = forexSessionsInRange(from, to);
  return {
    ok: true,
    value: { timeframe, sessions, slots: forexCandleSlotsInRange(sessions, timeframe) },
  };
}
