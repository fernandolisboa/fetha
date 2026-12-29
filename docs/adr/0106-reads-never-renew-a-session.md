---
status: accepted
date: 2026-12-29
---

# Page reads never renew a session; the browser renews row and cookie together (amends 0033)

## Context

ADR-0033 and the privacy policy describe a rolling 7-day session. A document load read the
session in a Server Component, where Better Auth moved `expires_at` in the database but could not
write the cookie, so the browser dropped it 7 days after sign-in. With the row already moved, no
later request found anything to renew (#510).

## Decision

- Server reads (`auth/session.ts`) pass `disableRefresh`.
- One place renews: `SessionRenewal`, rendered by the shell layout, calls
  `GET /api/auth/get-session` on mount, on a pathname change, when the tab becomes visible, on
  window focus and on a pointer press, at most once an hour per tab (a minute after a failed
  attempt). Better Auth's router writes the row and the cookie in the same response.
- `session.updateAge` is pinned at one day beside `expiresIn`.

## Consequences

- A session ends on sign-out or after at most 7 days without use, as the policy states. No change
  to the terms version.
- Only the shell renews: a session used solely through other screens or API routes is not extended.
