---
status: accepted
date: 2026-10-16
---

# Per-user model family, auto-resolved to the newest release, and an optional own Anthropic key (#322, amends 0009, 0057, 0065)

## Context

ADR-0009 and ADR-0057 pin an analysis to a literal model id per subject kind (`claude-opus-5-5`,
`claude-sonnet-5-5`); ADR-0065 pins the filing-label job to `claude-haiku-5-5`. Every one of those
ids is frozen in `@fetha/prompts`, so a new Anthropic release (a `claude-opus-6`, say) needs a code
change and a deploy before any analysis can use it. The owner asked on 2026-10-16 for the model
used by analyses to be configurable per user, in Configurações, limited to the Haiku, Sonnet and
Opus families, with the user's own Anthropic key there too — and for a new release of a family to
be picked up without an app change.

## Decision

1. **A family, not a pinned id.** `@fetha/contracts` gets `ModelFamily = "haiku" | "sonnet" |
"opus"`. `@fetha/prompts` keeps `pinnedModels: Record<ModelFamily, string>` (the 5.5-generation
   id of each family, today's floor and fallback) and replaces `analysisModels` with
   `defaultAnalysisFamilies: Record<AnalysisSubjectKind, ModelFamily>` — the same split ADR-0009
   set (Opus for both operation kinds and a backtest run, Sonnet for a signal) — and
   `filingLabelModel` with `filingLabelFamily: "haiku"`. Prompt text is unchanged; no prompt
   digest moves.
2. **Resolved to the newest release at call time.** `apps/web`'s new `ai-models` module adds
   `newestOfFamily`: given a model listing and a family, it parses ids matching
   `claude-(haiku|sonnet|opus)-(\d+)(-\d{1,2})?(-\d{8})?`, picks the highest (major, minor),
   tiebreaking on a newer `created_at` and then the undated alias, and never returns anything
   older than that family's pinned id — an empty or unparseable listing (Fable, Mythos, anything
   outside the three families) answers the pin. `ModelCatalog` lists `models.list()` (the SDK,
   auto-paginating) for a given API key, keyed by that key, cached 6h after a success and 10min
   after a failure (a failure resolves to the pin); `resolveModel(family, listingKey)` answers the
   pin outright when no key is given.
3. **Per-user family choice, stored, not derived from the job.** New user-scoped table
   `ai_settings` (`user_id` unique, cascade on delete): `model_families` (a partial
   `Record<AnalysisSubjectKind, ModelFamily>`, Zod-validated at read and write — absent means the
   kind's own default) and the key fields below. A `/configuracoes` row per subject kind offers
   Default/Haiku/Sonnet/Opus and shows the resolved version in prose ("usando Claude Opus 5.5").
4. **An own Anthropic key, encrypted.** `api_key_ciphertext`, `api_key_last4`,
   `api_key_updated_at`. AES-256-GCM, a 12-byte random IV, the key derived from
   `BETTER_AUTH_SECRET` by HKDF-SHA256 with a fixed salt and info string (never the raw secret),
   AAD the user's id. Saving validates the key with a live, one-page Models API call first (401/403
   → rejected as invalid, anything else → rejected as unreachable); nothing is written on a
   rejection. A decrypt failure (the secret rotated, a tampered row) reads as `unreadable`; an
   analysis request then answers its own `own_key_unreadable` outcome rather than silently billing
   the server key, so the user is told to re-save or remove it instead of having it quietly ignored.
   The invariant actually enforced: the plaintext is never returned to a page, a client component
   or a data export — no query or export returns more than
   `{ configured, last4, updatedAt, readable }` — and it is used only server-side, inside a server
   action or server function, for an analysis request, the "test this key" button and resolving the
   model listing.
5. **Which key, which listing.** An analysis request bills the user's own key when it is stored
   and still decrypts; a stored key that no longer decrypts answers `own_key_unreadable` instead of
   falling back; with no own key at all it bills the server's key, or answers `unavailable` with
   neither. `isAnalysisAvailable` is true whenever either key would bill. The model listing itself
   prefers the server's key when one is configured, else the requesting user's own key (only
   decrypted when there is no server key to list with) — so the shared catalog cache serves every
   user from one listing call instead of each own key paying for its own. The nightly filing-label
   job keeps the server key only, as ADR-0065 set, now resolving `filingLabelFamily` instead of a
   pinned id.
6. **One retry on the pinned id for a bad resolution.** A resolved id can go stale (a dated
   snapshot Anthropic later removes, a release withdrawn): `createAnthropicAnalysisClient` and
   `createAnthropicFilingLabelClient` retry once, on the family's own pinned id, on a 400 or 404
   from the first attempt, and report the pinned attempt's own outcome (so a filing's bad PDF still
   ends `bad_request`, now after one wasted retry, not none). `fallbacks: "default"` and its beta
   are sent only for sonnet and opus; Haiku 5.5 has no server-side fallback, so the beta is omitted
   for that family rather than sent and rejected.
7. **Caps and cost model unchanged.** The 50/month and 3/minute caps (ADR-0057) apply the same way
   whichever key answers; `saveAnthropicApiKeyAction` and `testAnthropicApiKeyAction` get their own
   5-per-minute account rate limit, the same shape as the analysis request's own.

## Consequences

- Rotating `BETTER_AUTH_SECRET` makes every stored own key unreadable at once; the owner accepted
  this on 2026-10-16 as the cost of deriving the encryption key from a secret already rotated
  under a documented procedure, rather than minting and storing a second secret just for this.
- A user who never opens the new settings section sees no behavior change: the default family per
  kind and the server key answer exactly as ADR-0009/0057/0065 set, except that the resolved id can
  now be newer than the pin without a deploy.
- The Models API call that lists models is a new kind of outbound call (previously only
  `messages.create`): it carries no request content, only the key, and times out at 5s with no
  retries so a slow or down listing endpoint degrades to the pin instead of stalling an analysis.
- `ai-models` is a new deep module `decisions` and `sentiment` both depend on for model resolution
  and the server key reader (moved out of `decisions/analysis-model.ts`); neither depends on the
  other.
- The privacy policy's "what you enter" paragraph and the Anthropic processing paragraph both gain
  a sentence about the optional own key; terms version `2026-10-16.1`.

## Amendment 2026-10-16: the server key no longer bills a user-requested analysis (#325)

The owner asked the same day this ADR landed for the server key to stop being a fallback for a
user-requested analysis: a user has to save their own key in Configurações, no exceptions.
`resolveAnalysisModelPolicy`'s billing branch in decision point 5 above changes:

- A user-requested analysis bills only that user's own key when it is stored and still decrypts. A
  stored key that no longer decrypts still answers `own_key_unreadable`, unchanged. With no own key
  at all, it now answers a new, distinct `own_key_missing` instead of falling back to the server's
  key — the `unavailable` outcome that case used to produce no longer has any caller that reaches
  it through this policy, so it drops out of `AnalysisModelResolution`'s own union (it survives
  elsewhere: `requestAnalysis`'s defensive `client: null` guard, kept for the test that exercises it
  directly, and `decisions`' own persistence-error `unavailable`, unrelated to billing).
- `isAnalysisAvailable` is now true only when the user has a configured, readable own key,
  regardless of whether the server key is configured.
- The model **listing** is unaffected: it is free, catalog-only, and still prefers the server's key
  when one is configured, falling back to the requesting user's own key only when there is none —
  decision point 5's listing sentence stands as written.
- Background jobs with no user to bill — the nightly filing-label job (decision point 5's last
  sentence) and the sentiment job — keep the server key, unchanged.

The settings panel's "Usando a chave do servidor" status disappears along with it: a user with no
own key now reads that analyses need one, not that the server is covering them.

This retracts this ADR's own Consequences bullet "A user who never opens the new settings section
sees no behavior change": that was true only while the server key could still bill a user-requested
analysis. Such a user now gets `own_key_missing` on every analysis request instead of one silently
billed to the server.

## Considered options

- Keep pinning literal ids, bump them by hand on release: exactly the toil the owner asked to
  remove, and the one this ADR replaces.
- Resolve the newest release once at deploy time, cache it in an env var: still needs a deploy (or
  at least a redeploy trigger) per release; the per-request resolver with a short TTL gets the same
  effect without one.
- Let the user type a literal model id instead of picking a family: reopens the "any Anthropic
  model, including ones never tested against this prompt contract" risk the family list was meant
  to close.
- Store the own key in plaintext, relying on database access control alone: fails LGPD data
  minimization for a credential that bills a third party directly; encrypted at rest with a
  scoped decrypt path is the same bar the rest of the app's secrets meet.

## Amendment 2026-12-02: the cipher is shared with forex keys (#412, ADR-0084)

The key cipher and `readBetterAuthSecret` moved to `apps/web/src/lib/secret-box.ts`, shared with
the forex provider keys. The Anthropic key keeps this ADR's HKDF salt and info, so stored keys
still open; each purpose has its own salt and info, so one purpose's ciphertext never opens as
another's.

## Amendment 2026-12-22: the floor moves to 5.6, the retry stays on 5.5

Anthropic released Claude Opus 5.6 and Claude Sonnet 5.6 on 2026-12-21, at the 5.5 prices. Decision
point 2 already serves them with no change here: a listing that names them resolves to them. What
this amendment changes is the literals.

- `pinnedModels` (the floor, and the answer when the listing fails) becomes `claude-opus-5-6` and
  `claude-sonnet-5-6`. Haiku stays on `claude-haiku-5-5`, still the newest Haiku.
- Decision point 6's one retry no longer lands on the floor but on a new `retryModels`, the 5.5 id
  of each family. With a single constant, moving the floor to 5.6 would have left a 400 on 5.6 with
  nothing to retry on. That case is real: the listing usually comes from the server's key while the
  request bills the user's own, and Opus 5.6 requires 30-day data retention, so a key of an
  organization under zero data retention gets a 400 on a model the listing offers.
  A rejected floor is not remembered: such a key pays one failed, unbilled call before each retry,
  and Configurações still names 5.6 while the stored analysis names the model that answered. The
  alternative, remembering it on the shared listing, would move every user to 5.5 for up to 6h.
- The request shape was checked against Anthropic's 5.6 migration guides and needs no change:
  adaptive thinking, an explicit `medium` effort, no forced tool, single-turn requests, and output
  schemas with only standard JSON Schema keywords. The new `schema_enforcement_failed` stop reason
  is not an `end_turn`, so it ends as a rejected, counted reply like any other unusable one.

Only Anthropic models are in scope, as decided above. TypeSafe's Jev (2026-09-15) was looked at the
same day: it answers typed questions with a choice, a score or a box and generates no text, so it
cannot write the thesis, the justification or the one-sentence filing summary these contracts need.

## Amendment (2026-12-22, ADR-0094)

The chat picks a model per question from what the user's own key lists, with Sonnet first, instead
of the per-kind choice in Configurações, and estimates its cost from the reported token usage. Its
model interface is provider-neutral; the Anthropic adapter is the only one. See docs/adr/0094.
