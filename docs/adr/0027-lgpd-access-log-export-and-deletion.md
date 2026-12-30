---
status: accepted
date: 2026-09-26
---

# LGPD: an access log written by read models, a per-module data export, deletion through Better Auth

## Context

Issue #31 asks for the LGPD set: terms and privacy text in the product, an export of all of a
user's data, account deletion that leaves no user-scoped row behind, and an audit log of access to
portfolio and decision data that the user can see. Every domain table already carries `user_id`
with `ON DELETE CASCADE` to `user` (ADR-0016), except `strategy_versions`, which cascades through
its `strategies` row. Operational tables (`invites`, `mail_outbox`, `rate_limits`) hold an email
address or its hash but no `user_id`.

The issue also carried a note from PR #77: a bearer-gated `force` mode of the signal evaluation
overwrote `signals` and `evaluations` in place, and the audit log had to cover it. That mode no
longer exists: both tables are append-only (`onConflictDoNothing` in `signals-repository.ts`), so
no operator path rewrites decision data today.

## Decision

1. **Access log.** A new leaf module, `audit`, owns `access_log` (`user_id`, `event`,
   `occurred_at`, `ip_address`, `user_agent`). The closed vocabulary is `portfolio_read`,
   `decisions_read` and `data_export`, held by a `CHECK` constraint and by Zod on read. The rows
   are written by the read models of `portfolio` and `decisions` (their `queries` files and
   `getMyHeldOperation`) through `recordAccess(event)`, which is memoized per request so a page
   that reads decisions three times writes one row. The repositories stay free of the write
   because system jobs (nightly evaluation and scoring) use them too, and would otherwise log
   automated processing as the user's own access. The IP is read in Better Auth's order
   (`x-real-ip`, then the first `x-forwarded-for` hop, both set by Vercel) and stored only when it
   parses as an address; the user agent is cut to 512 characters. A row lives 180 days: the
   nightly cron purges older rows for every user, so a user who stops signing in is covered too,
   and reports the count beside ingestion without ever turning the run into a 500. The user sees
   the latest 50 entries under Configurações. The rows are deleted with the account.
   _Amended by ADR-0085 "Carteira UI": reading a paper portfolio writes `portfolio_read` exactly
   like the real one, and the export includes the `portfolios` table._
2. **Export.** Each module with user-scoped tables exposes a `<Module>DataExport` from its entry
   point: a `UserScopedRepository` whose `tables()` returns its own rows for that user, keyed by
   table name. The `account` module streams them, one module at a time and one row per chunk,
   into one JSON document (`format: "fetha-export/1"`) served as an attachment by
   `GET /api/account/export`. The route refuses a cross-site request (`Sec-Fetch-Site`), takes
   the user from the session, applies the account rate limit and writes a `data_export`
   access-log row. Secrets never leave: password hashes, session tokens and OAuth tokens are
   omitted, session metadata (created, expires, IP, user agent) is kept. The `invites` row about
   the user (email, created, consumed) is included although it has no `user_id`. Numbers leave
   as stored: decimals as strings, centavos as integers. A test enumerates every table with a
   `user_id` (or `…_user_id`) column in `information_schema` and fails when the export lacks it,
   so a new table cannot be forgotten.
3. **Deletion.** Better Auth's `/delete-user` endpoint, called through the handler like every
   other auth call (ADR-0016), with the password mandatory: a `hooks.before` rule refuses the call
   without a password or with a token, so neither session freshness nor an emailed link can stand
   in for it, and `/delete-user/callback` answers 404. The endpoint answers "wrong password" to
   whoever holds the session, so it is rate limited like sign-in: Better Auth's IP rule plus a
   per-account bucket keyed by the session's email in the same hook. `beforeDelete` deletes the
   rows that name the user without a `user_id`: `invites`, `mail_outbox`, and pending
   password-reset and magic-link tokens in `verification`. Deleting the `user` row cascades to
   every user-scoped table. A test enumerates every table with a `user_id` column and asserts no
   row is left for the deleted user, that `strategy_versions` of their strategies are gone, and
   that another user's rows (including a copy of the deleted user's shared strategy) survive.
4. **Terms and privacy.** The text lives in `auth/legal-text.ts` and describes what the code does,
   including the retention of `rate_limits` (ADR-0024) and `access_log`. `CURRENT_TERMS_VERSION`
   changes with the text, so each new acceptance records which text was accepted. The processor
   regions it states were read from Vercel on 2026-09-27: functions in `iad1` and both Neon
   databases (production and `fetha-preview`) in `iad1`, all in the United States, and Resend's
   shared onboarding sender, also in the US. Verifying a Resend domain lets its region be chosen,
   and the text changes with that choice.
   _Amended 2026-12-30 (#537): a unit test maps every table with a `user_id` (or `…_user_id`) column
   to the phrase of the privacy policy that names what it holds, so a new table fails the build
   until the policy covers it._

## Considered options

- **Log in the repositories.** The issue's wording. Rejected for the reason in item 1: the same
  repositories serve the nightly jobs, and a log that mixes the user's reads with automated
  processing answers neither "who looked at my data" nor anything else.
- **Log after the response (`after()`).** Saves one insert of latency per page, but a failed
  write would go unnoticed. The write is awaited so a read never happens without its record.
- **A generic export that reads every table with a `user_id`.** Less code, but it reads other
  modules' tables directly (ADR-0019) and would leak columns a module never meant to show, such
  as password hashes.
- **Soft delete with a grace period.** Recoverable, but it keeps personal data after the user
  asked for it to go, and needs a purge job. Deletion is immediate and final.
- **Deletion by emailed link.** Better Auth supports it, but production email only reaches the
  owner (Resend's onboarding sender) until a domain is verified. The password is the second
  factor already in hand.

## Consequences

- Every portfolio or decision page view costs one insert on `access_log`; the nightly run adds
  one delete over the `occurred_at` index.
- A new user-scoped table fails the export and deletion tests until its module exports it.
- Existing acceptances point at the previous terms version; asking those users to accept the new
  text again is a follow-up, not part of #31.
- An operator path that ever writes a user's decision data must log to `access_log`, adding an
  actor column then.

## Addendum 2026-10-16: browsing the log

The Conta panel listed the last 500 entries and grew the page with every "Ver mais". It now shows
the 50 most recent entries, grouped as before, inside a fixed-height region that scrolls on its own,
so the page never grows. "Ver registro completo" opens a dialog, the only place the whole log is
browsed:

- `AccessLogRepository.listPage` keyset-paginates on `(occurred_at desc, id desc)`, 200 rows per
  page, so a page never shifts under a concurrent insert; `count` gives the running total and
  `listOrigins` the distinct addresses (newest first, at most 100) for the origin filter.
- `from`/`to` are São Paulo calendar days, inclusive, compared as
  `occurred_at >= from::date::timestamp at time zone 'America/Sao_Paulo'` (and `< to + 1`), which
  keeps the existing `(user_id, occurred_at)` index usable; no new index.
- The dialog lists one row per access, not grouped: grouping identical consecutive accesses would
  fold a filtered page from one device into a single row and hide what "Carregar mais" added.
- `listMyAccessLogAction` and `listMyAccessOriginsAction` take the user from the session and share
  one per-account rate limit (30 requests per 10 s).

## Addendum (2026-10-16): the rail's declared capital is not logged

The rail foot shows the user's declared capital on every signed-in page (DESIGN.md). Its read,
`getMyDeclaredCapital`, writes no `portfolio_read` row: logging it would add one row per
navigation, and the 50 entries the user sees under Configurações would hold nothing but page
views, hiding the reads of the portfolio itself. The value is the user's own declaration shown
back to the same signed-in user, not a view of positions, fills or decisions, which keep their
rows. The privacy policy already promises a row per opened portfolio or decisions screen, not per
read of any portfolio value, and the access-log subtitle now says the same.

## Addendum (2026-12-30): reopening a chat conversation about an operation (#536)

A stored chat conversation can quote the user's own positions, so reopening one whose subject is a
held, contemplated or draft operation writes a `portfolio_read` row once the conversation is found
under the session's user. A missing or foreign conversation writes nothing. Conversations about an
asset, an option, an exchange rate or a suggestion (shared reference data, ADR-0067) hold no
positions, so none of them is recorded; one may name the declared risk limits a priced structure
breaks, never their values, and that is accepted. Asking about a held or contemplated operation
already records, through the `portfolio` read models it goes through.

While an answer is followed after a dropped connection, each read of the conversation writes its
own row: a few for an answer that settles normally, about 50 in the worst case, a question that
dies and stays pending for its 10 minutes. That would fill the 50-entry view under Configurações;
the full log keeps the rest. The reads are not told apart, because a flag from the client would
let an intruder skip the log. The privacy policy names reopened conversations at its next version
(#537).
