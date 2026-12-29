import { todaySaoPauloDate } from "@/lib/today-sao-paulo";

// Expired once the expiry session has closed, the cut the builder's chain makes.
export function isSeriesExpired(
  expiry: string,
  expirySessionClose: Date | string | undefined,
  now: Date,
): boolean {
  if (expirySessionClose !== undefined) return new Date(expirySessionClose) <= now;
  return expiry < todaySaoPauloDate(now);
}
