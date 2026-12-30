// A dd/mm/yyyy label in 11px mono (10 characters at 7px) plus the gap that keeps neighbours apart.
export const DATE_TICK_SPACING = 96;

// How many tick labels fit along an axis `length` pixels long when each label needs `spacing`
// pixels; the two end ticks sit on the axis ends, so a short axis still gets both.
export function ticksThatFit(length: number, spacing: number, max: number): number {
  return Math.max(2, Math.min(max, Math.floor(length / spacing) + 1));
}

// At most `count` values from `values`, a whole number of steps apart so neighbouring labels never
// sit closer than one step, always keeping the first and the last.
export function evenlySpaced<T>(values: readonly T[], count: number): T[] {
  if (values.length <= count) return [...values];
  const last = values.length - 1;
  const stride = Math.ceil(last / Math.max(1, count - 1));
  const indexes: number[] = [];
  for (let index = 0; last - index >= stride; index += stride) {
    indexes.push(index);
  }
  indexes.push(last);
  return indexes.map((index) => values[index] as T);
}

// True minus and decimal comma (DESIGN.md "Formatting (pt-BR)"), not the hyphen-minus and point
// `Number.prototype.toFixed` produces, to match formatBRL/formatPercent. A value that rounds to
// zero never carries the sign: DESIGN.md never shows a signed zero.
export function percentTick(value: number, decimals: number): string {
  const magnitude = Math.abs(value).toFixed(decimals);
  const sign = value < 0 && Number(magnitude) !== 0 ? "−" : "";
  return `${sign}${magnitude.replace(".", ",")}%`;
}

// Ticks closer than a point apart need decimals: whole percents would print the same label twice.
export function percentTickDecimals(ticks: number[]): number {
  const [first, second] = ticks;
  if (first === undefined || second === undefined) return 0;
  const stepPercent = Math.abs(second - first) * 100;
  if (stepPercent >= 1) return 0;
  return Math.min(4, Math.ceil(-Math.log10(stepPercent)));
}

// d3 treats a tick count as a hint and may return more, so fewer are asked for until neighbouring
// labels, centred on their ticks, keep `gap` pixels between them.
export function ticksWithRoom(
  scale: { (value: number): number | undefined; ticks(count: number): number[] },
  count: number,
  label: (value: number) => string,
  charWidth: number,
  gap: number,
): number[] {
  const halfWidth = (tick: number) => (label(tick).length * charWidth) / 2;
  const hasRoom = (ticks: number[]) =>
    ticks.every((tick, index) => {
      const previous = ticks[index - 1];
      if (previous === undefined) return true;
      return (
        Number(scale(tick)) - Number(scale(previous)) - halfWidth(tick) - halfWidth(previous) >= gap
      );
    });
  for (let wanted = count; wanted > 1; wanted -= 1) {
    const ticks = scale.ticks(wanted);
    if (hasRoom(ticks)) return ticks;
  }
  return scale.ticks(1);
}
