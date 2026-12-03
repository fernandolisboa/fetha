import type { DecimalString } from "@fetha/contracts";

import { TWELVE_DATA_BASIC_LIMITS } from "./adapters/twelve-data/provider";
import { forexCandleSlots } from "./forex-calendar";
import type { ForexDataProvider, HourlyBarsRequest } from "./forex-data-provider";
import type {
  ForexHourlyBar,
  ForexInstrumentSpec,
  ForexOhlc,
  ForexPair,
  ForexSource,
} from "./forex-types";
import { oandaTokenSchema, twelveDataKeySchema } from "./provider-key-schema";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const SERIES_START = Date.parse("2020-01-01T00:00:00Z");
const BASE_PIPETTES = 100_000;
const TREND_PIPETTES_PER_HOUR = 1;
const WAVE_HALF_PERIOD_HOURS = 120;
const WAVE_PIPETTES_PER_HOUR = 3;
const FALL_PIPETTES_PER_HOUR = 100;
const WICK_PIPETTES = 5;
const HALF_SPREAD_PIPETTES = 5;

// The one fall of the series (docs/adr/0090 section 15): eight consecutive hours inside the D1
// session of Tuesday 2027-01-19, each opening at the previous close, 800 pipettes in all, after
// which the series rises again from the lower level.
export const REPLAY_FALL_START = new Date("2027-01-19T10:00:00Z");
export const REPLAY_FALL_HOURS = 8;
const FALL_START_HOUR = (REPLAY_FALL_START.getTime() - SERIES_START) / HOUR_MS;

function jpyQuoted(pair: ForexPair): boolean {
  return pair.slice(3) === "JPY";
}

function price(pair: ForexPair, pipettes: number): DecimalString {
  const decimals = jpyQuoted(pair) ? 3 : 5;
  const scale = 10 ** decimals;
  const whole = Math.trunc(pipettes / scale);
  const fraction = String(pipettes % scale).padStart(decimals, "0");
  return `${String(whole)}.${fraction}` as DecimalString;
}

// A rise of one pipette an hour, plus a triangle wave of ten days (five up at three pipettes an
// hour, five down), so daily closes both rise and fall while the 50-day average stays above the
// 200-day one, minus the fall.
function closePipettes(hour: number): number {
  const phase = hour % (2 * WAVE_HALF_PERIOD_HOURS);
  const wave = Math.abs(phase - WAVE_HALF_PERIOD_HOURS) * WAVE_PIPETTES_PER_HOUR;
  const fallen = Math.min(Math.max(hour - FALL_START_HOUR + 1, 0), REPLAY_FALL_HOURS);
  return BASE_PIPETTES + hour * TREND_PIPETTES_PER_HOUR + wave - fallen * FALL_PIPETTES_PER_HOUR;
}

function ohlc(pair: ForexPair, open: number, close: number, shift: number): ForexOhlc {
  return {
    open: price(pair, open + shift),
    high: price(pair, Math.max(open, close) + WICK_PIPETTES + shift),
    low: price(pair, Math.min(open, close) - WICK_PIPETTES + shift),
    close: price(pair, close + shift),
  };
}

// E2E only (docs/adr/0090 section 15), generated in code so no provider data is committed. Each
// hour opens at the previous hour's close.
export function replayHourlyBar(pair: ForexPair, open: Date, source: ForexSource): ForexHourlyBar {
  const hour = Math.floor((open.getTime() - SERIES_START) / HOUR_MS);
  const opened = closePipettes(hour - 1);
  const close = closePipettes(hour);
  const mid = ohlc(pair, opened, close, 0);
  if (source === "twelve_data") {
    return { time: open.toISOString(), mid, bid: null, ask: null, volume: null };
  }
  return {
    time: open.toISOString(),
    mid,
    bid: ohlc(pair, opened, close, -HALF_SPREAD_PIPETTES),
    ask: ohlc(pair, opened, close, HALF_SPREAD_PIPETTES),
    volume: 100,
  };
}

function closedHours(from: number, to: number, clock: Date): Date[] {
  const start = Math.max(from, SERIES_START);
  const end = Math.min(to, clock.getTime() - HOUR_MS);
  if (start > end) return [];
  return forexCandleSlots(new Date(start), new Date(end), "60m")
    .map((slot) => Date.parse(slot.open))
    .filter((open) => open >= start && open <= end)
    .map((open) => new Date(open));
}

function hoursFor(request: HourlyBarsRequest, clock: Date): Date[] {
  if (request.kind === "range") {
    return closedHours(request.from.getTime(), request.to.getTime(), clock);
  }
  const span = Math.ceil(request.count / 120) * 7 * DAY_MS + 7 * DAY_MS;
  return closedHours(clock.getTime() - span, clock.getTime(), clock).slice(-request.count);
}

function replaySpec(pair: ForexPair): ForexInstrumentSpec {
  return {
    pair,
    pipSize: (jpyQuoted(pair) ? "0.01" : "0.0001") as DecimalString,
    displayPrecision: jpyQuoted(pair) ? 3 : 5,
    minimumTradeSize: "1" as DecimalString,
    marginRate: "0.0333" as DecimalString,
    financing: null,
  };
}

// Stands in for either provider with the switch on: the key passes on its shape alone, Twelve
// Data's real limits apply so the quota path runs, and `now` is the replay clock.
export function createReplayForexProvider(source: ForexSource, key: string): ForexDataProvider {
  const keySchema = source === "oanda" ? oandaTokenSchema : twelveDataKeySchema;
  return {
    source,
    limits: source === "twelve_data" ? TWELVE_DATA_BASIC_LIMITS : null,
    checkKeyCredits: source === "twelve_data" ? 1 : 0,
    checkKey() {
      return Promise.resolve(
        keySchema.safeParse(key).success ? { ok: true } : { ok: false, error: "key_invalid" },
      );
    },
    hourlyBars(pair, request, now) {
      const bars = hoursFor(request, now).map((open) => replayHourlyBar(pair, open, source));
      return Promise.resolve({ kind: "ok", value: bars });
    },
    instrumentSpecs:
      source === "oanda"
        ? (pairs) => Promise.resolve({ kind: "ok", value: pairs.map(replaySpec) })
        : null,
  };
}
