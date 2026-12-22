export interface AuthEnv {
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  VERCEL_URL?: string;
  VERCEL_ENV?: string;
  E2E_SECRET?: string;
  MAILER?: string;
  DATABASE_URL?: string;
  DATABASE_PRODUCTION_HOST?: string;
  OWNER_EMAILS?: string;
  [key: string]: string | undefined;
}

const DEFAULT_LOCAL_BASE_URL = "http://localhost:3000";

// Neon's Vercel marketplace integration gives every project an opaque
// per-endpoint pooler hostname, unrelated to the project's name (confirmed
// with `vercel env pull` on 2026-09-09, docs/adr/0016), so this is an exact
// match against the real production host, not a substring marker. Read from
// DATABASE_PRODUCTION_HOST (a GitHub Actions variable in CI) with this
// literal as the fallback; it and the same-named constant/fallback in
// scripts/lib/database-guard.mjs change together (docs/adr/0016).
const PRODUCTION_DATABASE_HOST_FALLBACK =
  "ep-sweet-sea-au3urksh-pooler.c-10.us-east-1.aws.neon.tech";

function readOptionalEnvValue(env: AuthEnv, key: string): string | undefined {
  const raw = env[key];
  return raw === undefined || raw === "" ? undefined : raw;
}

// Preview and other non-production Vercel deployments never set BETTER_AUTH_URL
// (it would have to be pinned per deployment); Vercel sets VERCEL_URL to that
// deployment's own hostname instead.
export function readAuthBaseUrl(env: AuthEnv = process.env): string {
  const explicit = readOptionalEnvValue(env, "BETTER_AUTH_URL");
  if (explicit) {
    return explicit;
  }
  const vercelUrl = readOptionalEnvValue(env, "VERCEL_URL");
  if (vercelUrl) {
    return `https://${vercelUrl}`;
  }
  return DEFAULT_LOCAL_BASE_URL;
}

export function isProductionDeployment(env: AuthEnv = process.env): boolean {
  return readOptionalEnvValue(env, "VERCEL_ENV") === "production";
}

export function readE2ESecret(env: AuthEnv = process.env): string | undefined {
  return readOptionalEnvValue(env, "E2E_SECRET");
}

// arquivos.b3.com.br times out from GitHub's runners (docs/adr/0017 addendum 2026-10-16), so CI's
// e2e job points this at the instruments registries recorded in the repo. Never against
// production, by deployment or by database: a replayed snapshot would be recorded as succeeded.
export function readE2EInstrumentsRecordingsDirectory(
  env: AuthEnv = process.env,
): string | undefined {
  if (isProductionDeployment(env) || isProductionDatabaseHost(env)) {
    return undefined;
  }
  return readOptionalEnvValue(env, "E2E_B3_INSTRUMENTS_DIR")?.trim() || undefined;
}

// CI's e2e job serves forex bars from a synthetic series and lets a cookie set the forex clock
// (docs/adr/0090 section 15). Never against production, by deployment or by database: a replayed
// series would fill a real user's cache and a cookie would move a real user's clock.
export function readE2EForexReplay(env: AuthEnv = process.env): boolean {
  if (isProductionDeployment(env) || isProductionDatabaseHost(env)) {
    return false;
  }
  return readOptionalEnvValue(env, "E2E_FOREX_REPLAY") === "1";
}

// CI's e2e job answers the chat with a scripted model, since it holds no provider key
// (docs/adr/0094). Never against production, by deployment or by database: a real user would be
// answered by the script.
export function readE2EChatReplay(env: AuthEnv = process.env): boolean {
  if (isProductionDeployment(env) || isProductionDatabaseHost(env)) {
    return false;
  }
  return readOptionalEnvValue(env, "E2E_CHAT_REPLAY") === "1";
}

// The manual ingestion trigger's allowlist (#51): comma-separated, trimmed
// and lower-cased so "Owner@Example.com, other@example.com" and
// "owner@example.com,other@example.com" mean the same thing. Unset or empty
// means nobody is the owner, never "everybody".
export function readOwnerEmails(env: AuthEnv = process.env): ReadonlySet<string> {
  const raw = readOptionalEnvValue(env, "OWNER_EMAILS");
  if (!raw) {
    return new Set();
  }
  return new Set(
    raw
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email.length > 0),
  );
}

// Postgres URLs keep the host's case and a trailing dot, and Neon serves one
// endpoint on both its "-pooler" and unpooled hosts; same rule as
// scripts/lib/database-guard.mjs.
function canonicalHost(host: string): string {
  return host
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^([^.]+)-pooler\./, "$1.");
}

export function isProductionDatabaseHost(env: AuthEnv = process.env): boolean {
  const databaseUrl = readOptionalEnvValue(env, "DATABASE_URL");
  if (!databaseUrl) {
    return false;
  }
  const productionHost =
    readOptionalEnvValue(env, "DATABASE_PRODUCTION_HOST") ?? PRODUCTION_DATABASE_HOST_FALLBACK;
  try {
    return canonicalHost(new URL(databaseUrl).hostname) === canonicalHost(productionHost);
  } catch {
    return false;
  }
}
