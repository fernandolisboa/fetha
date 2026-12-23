---
status: accepted
date: 2026-12-22
---

# The chat on an operation, at a price the investor types (#455, amends 0057, 0095)

## Context

The chat (ADR-0095) opens on an asset or an option and prices everything at the last close. The
questions that matter most are about an operation, during the session: "PETR4 is at 38,20 and the
option at 1,15, do I get out?". Fetha has no live price (#457) and the engine's interface is frozen
(ADR-0013). Issue #455 left two choices open: how a typed price reaches the engine, and whether a
decision recorded from the chat points back to the conversation.

## Decision

1. **Four more subjects.** A held operation, a contemplated operation (a saved plan is one), a
   suggestion, and a draft: the legs in the builder or in a plan nobody saved. The first three are
   kept by id and read again, for every question, through the entry point of the module that owns
   them, which takes the user from the session; an id that is not the user's, or an operation closed
   since, answers like one that does not exist. A draft carries its legs, checked against the listed
   series like the model's own, and the one on the screen replaces the stored one at each question. Each exchange keeps a digest of
   the operation as it was read, and once the legs or the draft's recipe differ, its facts and
   assumed prices are left out like expired ones.

2. **The operation tools take no id.** `read_operation` and `compare_operation` act on the subject
   of the conversation, which the server puts in the tool context. The model never sees an id
   (ADR-0057) and has none to try. On an asset or an option both answer that there is no operation;
   the tool list stays the same for every subject, because it is part of the cached prefix. Besides
   the two fact formatters of ADR-0095, `chat` takes `genericFact` from `decisions` for the rules it
   reads.

3. **A typed price enters as a quote in the market view.** The engine already prefers a quote over
   a close, for the spot, a stock leg and an option leg, in `priceOperation` and in `markToMarket`.
   The overlay is made in memory, for one call, by the portfolio module; no interface changes and
   nothing is written to market data.

4. **Only the investor's own figure is accepted.** A tool refuses a price that is not in a question
   the investor wrote in this conversation since the newest close. The model cannot bring one from
   a reply, a tool result, a filing or another conversation. The prices used are kept with the
   exchange, printed by the app under the reply beside the close each one stands in for, and
   dropped with the other facts when the market closes again.

5. **Prices of two moments are not mixed in silence.**
   - The investor moves the underlying and leaves an option out: that option is worth what the
     engine gives at the new spot with the implied volatility of its last close, solved as of that
     close so that the time since counts as decay. It is labelled as an
     estimate in the facts and under the reply. With no volatility to use, the tool asks for the
     option's price instead of keeping the old one.
   - The investor gives an option and leaves the underlying out: unless every leg was given (in a
     comparison, every leg of both sides) the tool asks for the others, and when they all were,
     premium, result, loss and break-evens stand while greeks, implied volatility and chance of
     profit are left out, since they would compare a price of now with a spot of the last close.

6. **What is computed is computed by the engine.** For a held operation, the result so far comes
   from `markToMarket`, and the loss, gain and break-evens at the prices paid from
   the entry payoff the portfolio page uses. `compare_operation` prices the operation and the
   variation at the same prices and gives the differences, so the model subtracts nothing.

7. **Two buttons, both the investor's to press.** "Montar no simulador" opens the builder with the
   structure discussed (ADR-0095). "Registrar decisão" is the page's own decision form, shown in the
   panel while the conversation is about the operation on the screen. The chat writes neither.

8. **A decision does not point to the conversation.** The journal is append-only and scored; a
   conversation can be renamed and deleted. A link would dangle or keep alive what the user deleted,
   and no screen would show it.

9. **LGPD.** On an operation the provider also receives its legs, quantities, entry prices, dates,
   rules, result so far and roll chain by month, and the prices typed. Declared capital, the value
   of a limit and every id stay out, as before. New terms version.

## Considered options

- `LegInput.price`: takes a leg's price, but not the spot, and `markToMarket` has no such field.
- A price field beside the question box: exact, but it asks the user to fill a form in the middle of
  a sentence, and one field per leg on a condor. The check on the investor's text gives the same
  guarantee.
- Letting the untyped option keep its last close: right in the morning, wrong by the whole move of
  the day in the afternoon, and nothing on the screen would say so.
- Ids as tool inputs: the module would still refuse another user's, but a refusal nobody can trigger
  is better than one that works.

## Consequences

- `chat@3` replaces `chat@2`: the instructions named only assets and options and denied any access to
  the investor's operations. The first question of each conversation after the release writes the
  cache again.
- A figure the investor wrote for something else (a strike, say) can be passed as a price; the line
  under the reply shows which price was used.
- An estimate assumes the volatility did not move.
- Research idea cards and backtests have no chat button.

## Amendment (2026-12-23, ADR-0099)

The subject state of section 1 is no longer only an operation's: a conversation on an exchange rate
keeps the newest PTAX there, and its facts are left out once that changes.
