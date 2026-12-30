const LIMIT_MS = 25 * 60 * 1000;
const POLL_MS = 5_000;
const ATTEMPT_MS = 30_000;
const REPORT_MS = 60_000;

const seconds = (ms) => `${Math.round(ms / 1000)} s`;

export async function waitForProductionMigrations({
  env,
  newestMigration,
  queryLatestApplied,
  now,
  sleep,
  log,
}) {
  if (env.VERCEL_ENV !== "production") {
    log("Not a production build: not waiting for migrations.");
    return 0;
  }

  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl || !URL.canParse(databaseUrl)) {
    log("DATABASE_URL is missing or not a valid URL: cannot check the production migrations.");
    return 1;
  }

  const start = now();
  const deadline = start + LIMIT_MS;
  const seenErrors = new Set();
  let nextReport = start;

  for (;;) {
    try {
      const signal = AbortSignal.timeout(Math.max(1, Math.min(ATTEMPT_MS, deadline - now())));
      const latest = await queryLatestApplied(databaseUrl, signal);
      if (latest !== null && Number(latest) >= newestMigration) {
        log(`Production database is migrated (after ${seconds(now() - start)}).`);
        return 0;
      }
    } catch (error) {
      // The driver echoes the whole connection string in some URL errors.
      const message = String(error?.message ?? error).replaceAll(databaseUrl, "<DATABASE_URL>");
      if (!seenErrors.has(message)) {
        seenErrors.add(message);
        log(`Could not read the applied migrations: ${message}`);
      }
    }

    if (now() >= deadline) {
      log(
        `The migration did not reach production in ${seconds(LIMIT_MS)}. The previous version ` +
          "stays live: check the migrate-production run, then redeploy.",
      );
      return 1;
    }
    if (now() >= nextReport) {
      log(`Waiting for migrate-production (${seconds(now() - start)} so far).`);
      nextReport = now() + REPORT_MS;
    }
    await sleep(Math.min(POLL_MS, deadline - now()));
  }
}
