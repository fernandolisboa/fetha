---
status: accepted
date: 2026-12-22
---

# Optional web search in the chat: a separate call behind a query gate, quoted by source (#456, amends 0009, 0095)

## Context

The chat (ADR-0095) answers from Fetha's own data only. The owner asked for other sources too (epic
#450), off by default. The provider sells a search tool of its own
([Anthropic](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool), US$ 10
per 1,000 searches plus tokens, on the user's key). Four facts of its documentation, read on
2026-12-22, decide the shape:

- Declared in the conversation's own request, the tool runs inside the provider: the app sees a
  query only after it has been searched, so it can ask the model not to leak, never stop it.
- Turning it on or off invalidates the cached instructions and messages, and any change of the
  `tools` list invalidates everything: a user toggling the switch would pay the whole history again.
- Its results enter the conversation's context at the conversation model's price, and stay there.
- A tool can be added at the end of the messages (`tool_addition` in a system message, beta
  `inline-tools-2026-09-15`) without touching the cached prefix, on every model the chat offers.

## Decision

1. **The model asks, the app searches.** With the switch on, the model is offered one more tool of
   Fetha's own, `search_web`, holding a query. The app checks the query and only then makes a
   separate call to the provider with the provider's search tool. That call carries the query and
   nothing else: no question, no history, no facts. What a page says can therefore reach the
   conversation as data, but whoever reads the page first knows nothing worth stealing.

2. **The query gate is code** (`checkSearchQuery`). A query is refused when it is long or not one
   line, or holds a figure other than a share ticker, a year or a quarter, a written-out amount in
   Portuguese or English, an option series, an e-mail or link, or a first-person word ("minha",
   "comprei", "we", "bought"). The account's name is refused when the query holds two different words
   of it (three letters or more, particles aside) in any order or distance, the whole name in
   sequence, or its only word when the name has just one; the e-mail when the query holds its words,
   or those of its local part, in sequence. A single word of a longer name passes (Vale, Lisboa). So
   quantities, strikes and series cannot leave in a query, whoever asked for it. Known and accepted:
   a number that reads as a year (2010 to 2039, a price paid included), bare tickers side by side and
   other people's names pass. The model gets a fixed sentence and may try again. The accepted queries
   are printed under the reply.

3. **An allowlist of sources**, in `web-sources.ts`: government and regulators (`gov.br`, which holds
   CVM, Bacen and IBGE), B3, ANBIMA, investor-relations domains of the largest issuers, and
   established business press. It is sent to the provider and checked again on every address that
   comes back. The provider answers a 400 naming any listed domain that blocks its crawler (seen on
   2026-12-22 for Reuters and Estadão, through another client of the same search tool and not this
   code; both are left out), so a domain that starts blocking later is
   dropped for that call and the search repeated once, never widened to the open web.

4. **The search runs on the cheapest family** (Haiku, on the user's key), whatever model answers.
   Pages are long and one search needs no judgment: it returns up to six sources, each with the
   passages the provider cites verbatim (150 characters at most) and a short note. A figure in a note
   that is in none of its passages is masked, as in all third-party text (ADR-0095 section 5), and a
   figure cut by the end of a passage is dropped.

5. **Off means absent.** With the switch off no request declares the tool. With it on, it is declared
   after the question, outside the cached prefix (`ChatModelRequest.questionTools`), and since a past
   question is replayed as text, nothing of it stays: ADR-0095 section 12's layout holds in both
   positions, and toggling costs nothing. `prompt-cache.test.ts` proves it over the request bodies.
   The switch is off in every new or reopened conversation.

6. **External figures are allowed only beside their source.** A source has an id (`w1`), unique among
   the answered questions of its conversation, and the model writes `[w1]` where it uses it. A
   figure of a reply is accepted when ADR-0095's trusted set holds it, or when a source marked in the
   same line has it in a passage or as its page date. A web figure never joins the trusted set. A marker of an unknown source, or a
   reply that marks none while there are web sources in view, found by a search now or replayed from
   an earlier question, fails too, unless the model states that it used nothing (`[sem web]`, removed
   before the reply is shown). A failure gets ADR-0095's one correction, then ends as `unverified`.
   The app turns markers into links to the stored address: the model never writes one.

7. **No engine input comes from the web.** The numbers the tools take from the model are quantities
   and indicator lengths, which a test lists. The one market figure they take is a price, and only
   when the investor wrote it in a question of the conversation (ADR-0097), so a price found on the
   web, or repeated by the model in a reply, is refused. The one gap is a coincidence: a web price
   equal to some number the investor typed, even as a quantity, would pass, and is shown under the
   reply as a typed price. A tool that ever takes another must hold it to the same rule.

8. **Limits and cost.** Three searches a question, each at most one provider search (a paused turn
   is continued only while no search was billed), inside ADR-0095's rounds, calls and deadline. The
   searches (US$ 0.01 each) and the tokens of the separate call are added to the question's estimated
   cost; when part of it is unknown, the known part is added and the cost is marked partial.
   `chat_usage.web_searches` counts them. Its tokens stay out of the token columns, which measure the
   conversation's cache.

9. **Storage and LGPD.** Queries and sources are stored on the exchange, a failed question's too,
   exported and deleted with it, and an answered exchange's are replayed under ADR-0095's expiry. A
   failed question shows what it searched. The legal text says what a search sends; new terms
   version.

## Considered options

- The provider's tool in the conversation's own request: one call less and citations by the
  provider, but no gate on queries, cached history rewritten at each toggle, and pages billed at the
  price of Opus.
- `search_web` in the `tools` list when on: no beta, but toggling rewrites the whole prefix.
- `search_web` always listed: cache-safe, but then the switch is only a promise.
- The open web: more answers, and pages nobody vouches for. The list can grow.
- Fetching whole pages: more context than a passage, more cost and more injected text. Not now.

## Consequences

- A sentence taken from the web with no figure and no marker, in a reply that marks another, is not
  detected. The prompt asks for the marker and the sources are listed.
- Neither is a claim with no figure that the model marks `[sem web]` untruthfully.
- The query gate lets through a number that reads as a year (2010 to 2039), bare tickers and other
  people's names. It also refuses harmless queries that spell a number (Três Lagoas, Três Tentos) or
  hold an e-mail's local part that is an ordinary word: the model has to rephrase.
- The check proves a source has the figure, not that the sentence uses its unit or meaning well.
- A passage is short, so the model may have to say it did not find a number the page does have.
- An account whose organization turned web search off gets a reply saying so.
- Not run against a live key here: the calls are built from the documentation and the SDK's types.
