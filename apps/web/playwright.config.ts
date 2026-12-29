import { defineConfig } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

// Vercel preview deployments sit behind Deployment Protection (Vercel SSO):
// every request needs the bypass header, or Playwright hits the SSO
// challenge page instead of the app. `x-vercel-set-bypass-cookie` makes
// Vercel also set a bypass cookie on the first response, so subsequent
// same-origin requests within the run (redirects, fetches from the page)
// stay authorized without repeating the header.
// https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection
const protectionBypass = process.env.VERCEL_PROTECTION_BYPASS;

const extraHTTPHeaders = protectionBypass
  ? {
      "x-vercel-protection-bypass": protectionBypass,
      "x-vercel-set-bypass-cookie": "true",
    }
  : undefined;

// Every spec below self-registers a brand-new account (helpers.ts,
// registerAndSignIn, and each spec's own inline flow), which goes through
// the sign-up rate limit (options.ts, RATE_LIMIT_CUSTOM_RULES: 3 per 10s per
// IP, docs/adr/0016). `throttleSignUp` (e2e/support.ts) spaces every
// sign-up in real time rather than exempting the E2E client from the limit
// it exists to test, but its spacing is process-wide module state: this
// project forces one worker and sequential specs so all of them share that
// state, instead of Playwright's default `fullyParallel`, which would run
// each spec in its own worker process (and therefore its own untracked
// sign-up clock) from the same machine/IP. Password sign-ins hit the same
// rule in their own bucket; `e2e/support.ts`'s `signIn` retries through it
// rather than being exempted (see its own comment), including the chain
// that crosses into the parallel "default" project's account.spec.ts.
const authSpecs = [
  "magic-link.spec.ts",
  "password-reset.spec.ts",
  "registration.spec.ts",
  "session.spec.ts",
  "shell.spec.ts",
];

// Every one of these re-runs the nightly job through the owner's single
// manual trigger (helpers.ts's triggerIngestionAsOwner, #51), which answers
// "busy" while another run is in flight, so they run one at a time.
const ownerSpecs = [
  "ingestion-trigger.spec.ts",
  "signals.spec.ts",
  "decisions.spec.ts",
  "scoring.spec.ts",
];

// Each seeds the same PETR4 radar row through `/api/e2e/seed-radar`, whose read-then-write is
// not atomic: run in parallel, the second insert hits the row's unique index. They wait for the
// owner specs because a suggestion is archived once the radar reads a newer close
// (docs/adr/0073), and every owner spec's nightly run may read the recent session mid-spec.
const radarSpecs = [
  "radar.spec.ts",
  "suggestions.spec.ts",
  "plans.spec.ts",
  "paper-portfolio.spec.ts",
];

// Seeds the fundamentals snapshot, which every nightly run replaces whole (docs/adr/0087), so it
// waits for the owner specs instead of racing their runs.
const fundamentalsSpecs = ["fundamentals.spec.ts"];

// Seeds the single relative-strength ranking, which an owner spec's nightly run can replace
// (docs/adr/0103), so it waits for those runs like the fundamentals spec.
const relativeStrengthSpecs = ["relative-strength.spec.ts"];

// Asks twice about the same close as the CI-seeded owner: an owner spec's nightly run can read a
// newer session in between, which expires the first answer's figures (docs/adr/0095). The one on
// operations seeds the radar row too, so it also waits for the radar specs.
const chatSpecs = ["chat.spec.ts", "chat-operation.spec.ts"];

// Signs the owner in once and ingests every session the suite reads
// (e2e/owner.setup.ts), so no spec depends on another one's ingestion and
// the owner's own magic links stay under their rate limit.
const setup = "setup";

export default defineConfig({
  testDir: "./e2e",
  projects: [
    {
      name: setup,
      testMatch: "owner.setup.ts",
    },
    {
      name: "auth",
      testMatch: authSpecs,
      fullyParallel: false,
      workers: 1,
      dependencies: [setup],
    },
    {
      name: "owner",
      testMatch: ownerSpecs,
      fullyParallel: false,
      workers: 1,
      dependencies: [setup],
    },
    {
      name: "radar",
      testMatch: radarSpecs,
      fullyParallel: false,
      workers: 1,
      dependencies: [setup, "owner"],
    },
    {
      name: "fundamentals",
      testMatch: fundamentalsSpecs,
      dependencies: [setup, "owner"],
    },
    {
      name: "relative-strength",
      testMatch: relativeStrengthSpecs,
      dependencies: [setup, "owner"],
    },
    {
      name: "chat",
      testMatch: chatSpecs,
      dependencies: [setup, "owner", "radar"],
    },
    {
      name: "default",
      testMatch: /.*\.spec\.ts/,
      testIgnore: [
        ...authSpecs,
        ...ownerSpecs,
        ...radarSpecs,
        ...fundamentalsSpecs,
        ...relativeStrengthSpecs,
        ...chatSpecs,
      ],
      fullyParallel: true,
      dependencies: [setup],
    },
  ],
  use: {
    baseURL,
    trace: "retain-on-failure",
    ...(extraHTTPHeaders ? { extraHTTPHeaders } : {}),
  },
});
