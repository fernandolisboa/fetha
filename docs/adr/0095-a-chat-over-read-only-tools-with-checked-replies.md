---
status: accepted
date: 2026-12-22
---

# A chat over read-only tools, with every reply checked before it is shown (#451, amends 0009, 0057, 0068)

## Context

The owner asked on 2026-12-22 for a full chatbot over an asset, an option or an operation (epic
#450). Everything the AI layer does today is one click, one object, one stored reply (ADR-0057,
0067, 0076): no conversation, no tool use, and ADR-0057 promises that no text the user wrote is
ever sent to the model provider. This ticket opens the conversation on the asset and option pages,
with Anthropic models only. OpenAI (#453) and Google (#458) are planned, so nothing provider-shaped
may be stored or cross the model interface; operations (#455), chart readings (#454), web search
(#456) and live prices (#457) come later.

## Decision

1. **A new `chat` module.** `decisions` stays about scored records: a chat reply is not an analysis,
   makes no claim, is never scored and does not count towards the 50 analyses a month. `chat`
   depends on the read models of `market-data`, `sentiment`, `fundamentals`, `portfolio` and
   `strategies`, on `ai-models` for the key and the model, and on `decisions` for the two fact
   formatters they share (`pricingFacts`, `readingFacts`). Nothing depends on `chat` but the pages, the route handler
   and the account export.

2. **The model behind a provider-neutral interface.** `ChatModelClient.open(request)` returns a
   `ChatModelTurn`, the exchange with the model for one question; `turn.next(input)` answers either
   the tool calls the model wants, the reply, or a typed failure. What a provider needs back
   verbatim inside one question (Anthropic's thinking blocks, which are append-only on Opus and
   Sonnet 5.6) lives inside the adapter's turn, in memory, and dies with the question. No SDK type
   crosses the interface.

3. **History is replayed as text plus facts, never as provider blocks.** A past exchange goes back
   as the question, the facts its tools read and the accepted reply. It survives a model or provider
   switch in the middle of a conversation and stores no opaque block. What is lost is the model's
   private reasoning about earlier questions; the facts it reasoned over are there.

4. **Tools read, and the list is closed.** Asset reading, price history, indicators, option chain,
   one option series, pricing of a structure, filings and news, fundamentals, chart readings (#454,
   ADR-0096). Inputs are strict Zod
   objects holding tickers, legs and closed choices; none names a user, and a tool that needs one
   (pricing checks the user's risk limits) takes it from the session through the owning module.
   Nothing a tool does writes. An action is a link the app renders from what was read ("Montar no
   simulador" opens the builder with the legs the engine priced), never a model action.

5. **The numbers rule holds over a conversation.** Every figure of a reply must be a figure of (a)
   the tool facts this very request showed the model, (b) the context block the app writes (today,
   the newest close, the session a past exchange was read at) or (c) what the user typed. The check
   is ADR-0057's `checkProseCitations`, over exactly what the model was shown and nothing else. A
   tool error carries no figure into that set, and figures in text a third party wrote (news titles,
   filing summaries) are masked before they become facts, so a planted one is not citable. A structure with a leg that has no market price is not priced. A reply that fails gets one correction naming the
   figures; a second failure ends the question as `unverified`. The rejected text is neither shown,
   nor stored, nor logged.

6. **Facts expire with the close they were read at, and the app states the date.** Every read keeps
   the session of each ticker's price in it, and each exchange the newest session Fetha had data for
   when it was asked. Its facts are replayed only while that is still the newest one and every read
   of market data reached it; otherwise they are left out and the context says so, their figures
   leave the checked set, and the model has to read again before quoting anything. The app, not the
   model, prints under a reply the sessions of the tickers it names (or of what it read, when it
   names none), so a series that last traded days ago shows its own date.

7. **Progress, then the checked reply.** `POST /api/chat/questions` streams newline-delimited JSON:
   what Fetha is reading, then the settled exchange. The text never streams as it is written, since
   it could still fail the check. The work continues if the tab closes, and the reply is there when
   the conversation is reopened.

8. **Limits.** 300 questions a month (America/Sao_Paulo) and 10 a minute per account; at most 6
   rounds of tools and 16 calls a question; at most 30 questions a conversation, one in flight at a
   time and three per account; 2.000 characters a question; 240 seconds in all, 100 for one model call. A question counts
   once the provider answered at least one call of it (it was paid), when a call timed out (it may have been), or while it is in flight. The
   estimated cost in dollars, from the reported token usage and the published prices, is stored per
   question and shown per conversation; it is an estimate, and a call without a
   known price leaves the total marked as partial.

9. **Storage.** `chat_conversations` (subject, title), `chat_exchanges` (question, facts read,
   reply or failure) and `chat_usage` (time, model, tokens, cost, no text). All three are
   user-scoped, exported and deleted with the account. Deleting a conversation deletes its text and
   facts at once; the usage row stays without a link to it, because a deleted conversation must not
   hand back its questions. An exchange is written once when asked and settled once.

10. **LGPD.** The text a user writes in the chat goes to the model provider, with the earlier
    questions of the same conversation, the figures the tools read and the names (never the values)
    of the risk limits a priced structure breaches. ADR-0057's "What is never sent" still holds for
    identifiers, declared capital, limit values and record ids, and for analyses as before. New
    terms version; the route refuses an account that has not accepted it.

11. **Recommendations are allowed** (owner, 2026-10-13): the chat may say what it would do, and then
    owes the counter-argument and what would prove it wrong.

12. **The request is laid out for the provider's prompt cache** (owner, 2026-12-22: "especialmente
    pra um chatbot, a gente tem que planejar bem o uso do cache"). A cache is a prefix match, it is
    written only where a breakpoint sits, and it is read by looking back for an earlier breakpoint.
    So the request goes from what never changes to what always does:

    | part                                                              | changes                   | breakpoint                              |
    | ----------------------------------------------------------------- | ------------------------- | --------------------------------------- |
    | tools, then instructions                                          | with a release            | end of the instructions, 1 hour         |
    | past exchanges, in their stored form                              | one appended per question | end of the last past reply, 1 hour      |
    | this question's context and text, then its tool calls and results | every call                | automatic, on the last block, 5 minutes |
    - The screen, today's date and the newest close live in the question, never in the instructions.
      Nothing about the user is in the prefix, so all conversations of one key share its first part.
    - The breakpoint after the past exchanges is what makes a conversation cheap: a question ends in
      a form (tool calls, private reasoning) that is never sent again, so the automatic breakpoint
      alone would leave the history unread at every question.
    - One hour on the stable parts, since the next question comes after reading a reply and often
      past five minutes; the write costs 2 times the input price instead of 1,25, and one avoided
      rewrite pays for it. Calls inside one question are seconds apart: five minutes.
    - When the history passes 120.000 characters, the oldest facts are dropped down to half of it at
      once, not one exchange per question, which would rewrite the whole prefix each time.
    - Accepted misses: a new close (once a session), another model picked in the middle of a
      conversation (caches are per model), and the last call of a question that used all its tool
      rounds (withholding the tools changes `tool_choice`, which leaves the messages uncached).
    - The adapter keeps cached, written and uncached tokens apart, and `chat_usage` stores them per
      question, so the hit rate is read from real use. A test replays the provider's documented
      cache rules over the request bodies of a conversation, and fails if a question after the first
      does not read everything before it.

## Considered options

- Part of `decisions`: it already holds the Anthropic adapter and the check, but its vocabulary is
  records with a claim and a score, and a conversation has neither.
- Replaying full provider blocks: keeps the reasoning, but ties a stored conversation to one model
  family, one provider and one API account, and any edit of history (expiring facts) is an error.
- Keeping old facts quotable with their date: one sentence away from yesterday's price quoted as
  today's; reading again costs one tool call.
- Streaming the text and retracting a bad reply: a figure once shown has been read.
- Counting deleted conversations out of the cap: deletion would reset the limit.
- Moving `@anthropic-ai/sdk` to 1.x here: the chat needs nothing from it; its own ticket.

## Consequences

- The check proves a figure exists, not that the sentence uses it well, and a figure the user typed
  can come back in the reply. The prompt asks for whose number it is; the page says to verify.
- `compute_indicators` reads a window long enough for any indicator, so a recursive one can differ in
  the last decimals from the asset reading, which uses ADR-0048's windows.
- The panel lists the newest 500 conversations.
- A long conversation costs more per question, since its history is sent again; read from the cache,
  it costs a twentieth of the input price on Opus and Sonnet and a tenth on Haiku.

## Amendment (2026-12-22, ADR-0096)

The closed list of section 4 gains `read_chart_readings`, so `chat` also depends on
`chart-readings`, never the other way. A question can reach the composer from a button or a link on
another part of the app; it is only drafted, and the user sends it.

## Amendment (2026-12-22, ADR-0098)

A user may turn web search on for a question. One more tool is then offered, outside the cached
prefix, and it runs as a separate call behind a query gate; the figure check also accepts a figure
of a web source marked on its line; `chat_exchanges` and `chat_usage` hold the searches. With the
switch off, this ADR applies as written. See docs/adr/0098.

## Amendment (2026-12-23, ADR-0099)

The closed list of section 4 gains `read_exchange_rate`, offered in every conversation, and the
exchange-rate pages gain a subject named by its pair. Such a conversation also leaves its facts out
once the newest PTAX changes. See docs/adr/0099.

## Amendment (2026-12-23): effort and a resizable panel

The owner asked on 2026-12-23 to set the effort of the chat and to resize its window (#471).

- **Effort** is low, medium (the default) or high, chosen beside the model, kept in the browser and
  shared by every panel; reopening a conversation does not change it. `xhigh` and `max` are left out:
  the provider asks for about 64k output tokens and streaming there, and a question has 16k and a
  deadline. It crosses the model interface of section 2 as `ChatModelRequest.effort`.
- **The cache of section 12 survives a change of level.** The top-level `output_config.effort` is
  `medium` in every request, since changing it invalidates the cache. Another level is an
  effort-only system message after the question and before any tool added for it, under the beta
  `mid-conversation-output-config-2026-07-01`
  (https://platform.claude.com/docs/en/build-with-claude/effort-per-message). At medium neither is
  sent. A server-side fallback model without the level uses its own default.
- **The limits of section 8 follow the level**: low and medium keep 100 seconds a call and 240 a
  question, high has 200 and 480. The route's `maxDuration` is 540 seconds, under the 10 minutes
  after which a pending question reads as interrupted.
- `chat_exchanges.effort` stores it (every earlier question ran at medium), and the reply names it
  beside the model.
- **The panel is resized** from 768px up by its left edge, with the pointer or the keyboard: at
  least 360px; at most 960px, leaving the page 720px where it makes way (from 1280px) and 48px where
  the panel lies over it. It starts at 440px, 480px from 1920px. The width chosen is kept in the
  browser and fitted to the window without being rewritten. shadcn's Resizable divides sibling
  panels of the page and the chat is a portalled sheet, so the handle is its own component.

## Amendment (2026-12-29, #511): the reads are GET routes

Next runs a page's Server Actions one at a time, so while an AI request or a save was running, the
panel and the Ctrl K search waited behind it. The panel now loads with
`GET /api/chat/panel` and opens a conversation with `GET /api/chat/conversations/[id]` (404 for an
unknown or malformed id); the search is `GET /api/search?q=`. They run in parallel, refuse a
cross-site request (403) and an ended session (401, after which the client goes to sign-in with the
way back), and are never cached. The search text is now part of the URL, so it
appears in the host's request logs, which it did not as a Server Action argument. Rename and delete stay Server Actions, so they still queue behind a
running action.

## Amendment (2026-12-30, #534): what is typed belongs to the panel

The text in the composer is not part of a conversation. Opening, starting or deleting a
conversation keeps it; only sending it clears it. Before, opening a past conversation or pressing
"Nova conversa" erased a question the user had not sent.

## Amendment (2026-12-30, #557): retrying keeps what is typed

"Tentar de novo" on a failed answer adds the failed question to what is typed instead of replacing
it. Unlike a suggested question, it is added even past the length limit, so the composer says the
text is too long and the click is never silent. A suggestion the user has not edited is not typed
text, so a retry replaces it.
