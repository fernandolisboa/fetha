export const MINUS_SIGN = "−";

// Shared by `formatBRL` and `formatAccountMoneyUSD`: pt-BR grouping, comma decimal, the true
// minus sign — the only thing that differs between a BRL and a USD amount is the symbol in
// front, never the digits' own formatting.
export function formatMinorUnits(symbol: string, minorUnits: number): string {
  const isNegative = minorUnits < 0;
  const absoluteMinorUnits = Math.abs(minorUnits);
  const whole = Math.floor(absoluteMinorUnits / 100);
  const cents = absoluteMinorUnits % 100;
  const wholeWithSeparators = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const centsPadded = cents.toString().padStart(2, "0");
  const sign = isNegative ? MINUS_SIGN : "";
  return `${sign}${symbol} ${wholeWithSeparators},${centsPadded}`;
}
