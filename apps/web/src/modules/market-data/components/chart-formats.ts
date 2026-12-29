const price = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const rate = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});
const volume = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

export const formatAxisPrice = (value: number): string => price.format(value);
export const formatAxisRate = (value: number): string => rate.format(value);
export const formatAxisVolume = (value: number): string => volume.format(value);

// About the sessions the chart readings look at, fewer where a candle would get under 6 px.
const OPENING_CANDLES = 130;
const MIN_CANDLE_PX = 6;
const MAX_AHEAD_SHARE = 0.25;

// Null leaves the chart's own range: a width not known yet, or too few candles to cut with no empty
// sessions `ahead` of the last one. With those, the range is explicit and shows them, which
// the chart's own range would leave off screen, up to a share that keeps the history readable.
export function openingRange(
  count: number,
  width: number,
  ahead = 0,
): { from: number; to: number } | null {
  const shown = Math.min(OPENING_CANDLES, Math.floor(width / MIN_CANDLE_PX));
  const total = count + Math.min(ahead, Math.floor(shown * MAX_AHEAD_SHARE));
  if (shown <= 0 || (ahead === 0 && total <= shown)) return null;
  return { from: Math.max(0, total - shown), to: total - 1 };
}

// Narrower than this, the names on the price axis cover the drawing: only the prices stay.
export const AXIS_TITLES_FROM_PX = 560;
const AXIS_TITLE_PX = 90;

// What a line other than the price shows on the price axis. Narrow, the tags overlap each other
// and the axis numbers, so only the last price keeps one.
export function axisTag(
  width: number,
  name: string | null,
): { title: string; lastValueVisible: boolean } {
  if (width < AXIS_TITLES_FROM_PX || name === null) return { title: "", lastValueVisible: false };
  return { title: name, lastValueVisible: true };
}

// Empty bars after the last session, so the names on the price axis don't cover what is drawn there.
export function axisTitleRoom(shown: number, width: number): number {
  return width >= AXIS_TITLES_FROM_PX ? Math.ceil((shown * AXIS_TITLE_PX) / width) : 0;
}

// A canvas resolves neither color-mix() nor var(): takes a resolved 6-digit hex token.
export function withOpacity(hex: string, opacity: number): string {
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return `rgba(${String(red)}, ${String(green)}, ${String(blue)}, ${String(opacity)})`;
}
