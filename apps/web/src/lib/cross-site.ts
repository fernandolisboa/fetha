// For cookie-authenticated routes: a cross-site page must not read, download or spend a rate
// limit on a signed-in user's behalf (docs/adr/0027).
export function isCrossSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}
