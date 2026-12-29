const en = {
  reading: {
    title: "Asset reading",
    subtitle: (session: string) =>
      `Computed by the engine from the ${session} close. Templated sentences, no AI.`,
    noSession: "No close for this asset yet, so there is nothing to read.",
    unavailable: "Couldn't compute the reading. Try again later.",
    chipsLabel: "Reading",
    trend: {
      name: "Trend",
      label: { up: "Uptrend", down: "Downtrend", sideways: "No clear trend" },
      chip: { up: "up", down: "down", sideways: "sideways" },
      sentence: {
        up: "The price closed above its 50-session average, and that average is above the 200-session one: the classic uptrend shape.",
        down: "The price closed below its 50-session average, and that average is below the 200-session one: the classic downtrend shape.",
        sideways:
          "Price and its 50- and 200-session averages don't line up in one direction: the asset is moving sideways or changing course.",
      },
      missing: "The trend needs a candle in each of the last 200 sessions, and some are missing.",
      detail: (smaShort: string, smaLong: string) => `SMA 50 ${smaShort} · SMA 200 ${smaLong}`,
    },
    momentum: {
      name: "Momentum (RSI 14)",
      label: { oversold: "Oversold", neutral: "Neutral", overbought: "Overbought" },
      sentence: {
        oversold: (rsi: string) =>
          `RSI is ${rsi}, at 30 or below: recent falls were strong, and a bounce sometimes follows.`,
        neutral: (rsi: string) =>
          `RSI is ${rsi}, between 30 and 70: neither buying nor selling has been excessive.`,
        overbought: (rsi: string) =>
          `RSI is ${rsi}, at 70 or above: recent gains were strong, and a pullback sometimes follows.`,
      },
      missing: "Not enough sessions yet to compute the RSI.",
    },
    range: {
      name: "Daily range (ATR 14)",
      label: { calm: "Calm", normal: "Normal", wide: "Wide" },
      sentence: {
        calm: (atr: string, share: string) =>
          `On average it moves ${atr} a day (${share} of the price), up to 1.5%: short moves.`,
        normal: (atr: string, share: string) =>
          `On average it moves ${atr} a day (${share} of the price), between 1.5% and 3.5%.`,
        wide: (atr: string, share: string) =>
          `On average it moves ${atr} a day (${share} of the price), 3.5% or more: wide moves, so structures with a capped loss fit better.`,
      },
      missing: "Not enough sessions yet to compute the ATR.",
    },
    impliedVolatility: {
      name: "Implied volatility",
      label: { low: "Cheap options", normal: "Usual options", high: "Expensive options" },
      chip: { low: "IV low", normal: "IV normal", high: "IV high" },
      sentence: {
        low: (iv: string, rank: string) =>
          `Implied volatility is ${iv}, IV rank ${rank}: among the lowest of the last year. Options are relatively cheap, which favors buying options or debit spreads.`,
        normal: (iv: string, rank: string) =>
          `Implied volatility is ${iv}, IV rank ${rank}: within its usual range of the last year.`,
        high: (iv: string, rank: string) =>
          `Implied volatility is ${iv}, IV rank ${rank}: among the highest of the last year. Options are relatively expensive, which favors selling options or credit spreads.`,
      },
      noRank: (iv: string) =>
        `Implied volatility is ${iv}; saying whether that is high or low takes a point in each of the last 252 sessions, and some are missing.`,
      missing: "No implied-volatility index for this asset yet: it needs traded options.",
    },
    options: {
      name: "Options",
      label: { liquid: "Liquid options", thin: "Few options traded", none: "No options traded" },
      chip: "options",
      chipTitle: "Liquid options",
      sentence: {
        liquid: (count: number, session: string) =>
          `${String(count)} option series traded in the ${session} session.`,
        thin: (count: number, session: string) =>
          `Only ${String(count)} option series traded in the ${session} session. Building an operation may be hard: check each series' trades first.`,
        none: (session: string) =>
          `No option series of this asset traded in the ${session} session.`,
      },
      notListed: "This asset has no listed options at B3.",
      expiriesTitle: "Next expiries",
      expiry: (date: string, series: number, traded: number) =>
        `${date} · ${String(series)} series, ${String(traded)} traded`,
    },
  },
  instrument: {
    overline: "Instrument",
    adjusted: "Adjusted",
    nominal: "Nominal",
    priceLabel: "Price",
    closeOn: (date: string) => `Close of ${date}`,
    chartModeLabel: "Chart mode",
    chartModes: { candles: "Candles", bars: "Bars", line: "Line", area: "Area" },
    volume: "Volume",
    noData: "No candle for this instrument yet.",
    unavailable: "Couldn't load the chart. Try again.",
  },
  marketIndex: {
    chipLabel: "Ibovespa",
    chipUnit: "Closing level, in points",
    chipSource: "B3",
    noData: "No close for the Ibovespa yet.",
  },
  optionSeries: {
    overline: "Option series",
    right: { call: "Call", put: "Put" },
    style: { american: "American", european: "European" },
    strike: (strike: string) => `Strike ${strike}`,
    expires: (date: string) => `Expires ${date}`,
    expired: (date: string) => `Expired ${date}`,
    openUnderlying: (underlying: string) => `Open ${underlying}`,
    buildWithSeries: "Build an operation with this series",
    summary: {
      title: "What the series is worth",
      subtitle: (session: string) =>
        `One option bought, at the close of ${session}. The engine prices it as a European option (Black-Scholes).`,
      subtitleNoPrice: "No traded price yet.",
      priceOf: (session: string) => `close of ${session}`,
      changeSince: (change: string, percent: string, session: string) =>
        `${change} (${percent}) from the close of ${session}`,
      noPrice: "No trades recorded",
      behind: (session: string, underlying: string, underlyingSession: string) =>
        `This series last traded on ${session}: price and greeks are of that day. ${underlying} already has a close for ${underlyingSession}.`,
      derivedStrike: "The strike was adjusted by the engine for today's corporate action.",
      moneyness: {
        label: "Moneyness",
        in: "In the money",
        at: "At the money",
        out: "Out of the money",
        unknown: "Not available",
        above: (percent: string) => `strike ${percent} above the close`,
        below: (percent: string) => `strike ${percent} below the close`,
        inSentence: (underlying: string, close: string, side: string, strike: string) =>
          `${underlying} closed at ${close}, ${side} the ${strike} strike: at expiry on that close, the option would be worth the difference.`,
        outSentence: (underlying: string, close: string, side: string, strike: string) =>
          `${underlying} closed at ${close}, ${side} the ${strike} strike: at expiry on that close, the option would be worth nothing.`,
        atSentence: (underlying: string, close: string, strike: string) =>
          `The ${strike} strike is less than 1% away from ${underlying}'s close of ${close}.`,
        aboveSide: "above",
        belowSide: "below",
        unknownSentence: (underlying: string) =>
          `There is no recent ${underlying} close comparable to this strike.`,
      },
      sessions: {
        label: "Sessions to expiry",
        value: (count: number) => String(count),
        sentence: (count: number, expiry: string) =>
          count === 0
            ? "It expires today."
            : `${count === 1 ? "1 session is" : `${String(count)} sessions are`} left until expiry, on ${expiry}.`,
        expired: (expiry: string) => `This series expired on ${expiry}.`,
      },
      volatility: {
        label: "Implied volatility",
        sentence: (underlying: string, percent: string) =>
          `The option's price assumes ${underlying} will swing about ${percent} in a year.`,
      },
      delta: {
        label: "Delta",
        gains: (underlying: string, step: string, amount: string) =>
          `If ${underlying} rises ${step}, this option tends to gain about ${amount}.`,
        loses: (underlying: string, step: string, amount: string) =>
          `If ${underlying} rises ${step}, this option tends to lose about ${amount}.`,
        flat: (underlying: string, step: string) =>
          `If ${underlying} rises ${step}, this option's price barely moves.`,
      },
      gamma: {
        label: "Gamma",
        more: (step: string, amount: string) =>
          `After a rise of ${step}, the option reacts more: about ${amount} more for each ${step}.`,
        less: (step: string, amount: string) =>
          `After a rise of ${step}, the option reacts less: about ${amount} less for each ${step}.`,
        flat: (underlying: string, step: string) =>
          `How much the option reacts to ${step} of ${underlying} barely changes with the price.`,
      },
      theta: {
        label: "Theta",
        unit: "/ session",
        takes: (amount: string) =>
          `Each session that passes takes about ${amount} off the price, if nothing else changes.`,
        adds: (amount: string) =>
          `Each session that passes adds about ${amount} to the price, if nothing else changes.`,
        flat: "One more session barely changes the price, if nothing else changes.",
      },
      vega: {
        label: "Vega",
        unit: "/ point",
        rises: (from: string, to: string, amount: string) =>
          `If implied volatility goes from ${from} to ${to}, the price rises about ${amount}.`,
        flat: (from: string, to: string) =>
          `If implied volatility goes from ${from} to ${to}, the price barely changes.`,
      },
      points: (count: string) => `${count} points`,
      unavailableLabel: "Volatility and greeks",
      unavailableValue: "Not computed",
      unavailable: {
        expired: "The series has expired, so there are no greeks to compute.",
        no_trades: "This series has no recorded trade yet, so there is no price to compute from.",
        no_underlying_close: (underlying: string) =>
          `${underlying}'s close is missing for the session of the series' last trade.`,
        rate_defaulted: "The interest rate (CDI) for that session is missing.",
        strike_unadjusted:
          "A corporate event changed the strike, and we can't confirm the recorded price is already under the new one.",
        stale: "The only price available for that session comes from an earlier trade.",
        not_converged: "No volatility explains the traded price.",
        unpriced: "Market data for that session is missing.",
      },
    },
    prices: {
      title: "Recent sessions",
      subtitle: "Daily data from B3's COTAHIST file.",
      session: "Session",
      close: "Close",
      average: "Average",
      trades: "Trades",
      noTrades: "no trades",
      empty: "No session recorded for this series yet.",
      showMore: (count: number) => `Show ${String(count)} more sessions`,
      showLess: "Show fewer",
    },
    history: {
      title: "Price and volatility history",
      subtitle: (sessions: number) =>
        `${sessions === 1 ? "The last session" : `Last ${String(sessions)} sessions`} with a record. Implied volatility is solved by the engine from each session's close (Black-Scholes).`,
      seriesClose: "Series close",
      underlyingClose: (underlying: string) => `${underlying} close`,
      impliedVolatility: "Implied volatility",
      noValue: "no value",
      volatilityUnavailable: "Not enough data to solve the implied volatility on these sessions.",
    },
  },
  optionRegistryBehind: (date: string) =>
    `Fetha's list of option series is from ${date}: series created since then are missing here.`,
  closingChain: {
    title: (ticker: string) => `${ticker} options`,
    subtitle: (ticker: string, close: string, session: string) =>
      `${ticker} closed at ${close} on ${session}. Every price is from that session.`,
    expiryLabel: "Expiry",
    expires: (date: string, sessions: number, from: string) =>
      `Expires ${date}, ${sessions === 1 ? "1 session" : `${String(sessions)} sessions`} after ${from}.`,
    call: "Call",
    strike: "Strike",
    put: "Put",
    nearest: "nearest the close",
    noTrade: "did not trade",
    noTradeOrUnlisted: "did not trade, or is missing from Fetha's list of series",
    openSeries: (series: string, right: string, strike: string, price: string) =>
      `${series}, ${right} strike ${strike}, ${price}`,
    footnote: (dash: string) =>
      `Click a price to open its series. Only strikes that traded in the session are listed; the highlighted one is nearest the close. Dash: ${dash}.`,
    notListed: (ticker: string) => `${ticker} has no listed options.`,
    notOnList: (ticker: string) => `Fetha knows no listed options on ${ticker}.`,
    noTrades: (ticker: string, session: string) =>
      `No monthly option on ${ticker} traded on ${session}.`,
    fullList: "Search every series in the builder",
  },
  exchangeRate: {
    overline: "Exchange rate",
    pairLabel: { USDBRL: "Dollar", EURBRL: "Euro" },
    chipPtax: "PTAX selling rate",
    chipSource: "Banco Central (Bacen)",
    note: "PTAX is the Central Bank's daily fixing, published around 1pm on Bacen's own business-day calendar; it is not a market close.",
    lastRate: (date: string) => `Last PTAX, ${date}`,
    noData: "No PTAX point for this pair yet.",
    chart: {
      legend: "Chart lines",
      average: (length: number) => `Average ${String(length)}`,
      levels: "Supports and resistances",
      valuesIn: "The lines' values are in",
      expectedRange: "Expected range",
      role: { support: "Support", resistance: "Resistance" },
    },
    reading: {
      title: "Averages and supports",
      subtitle: (date: string) => `From the PTAX of ${date}`,
      unavailable: "Couldn't compute the reading of this PTAX.",
      trend: {
        title: "Trend",
        label: { up: "Up", down: "Down", sideways: "No clear trend" },
        sentence: {
          up: (short: number, long: number) =>
            `The PTAX is above its ${String(short)}-rate average, and that average is above the ${String(long)} one.`,
          down: (short: number, long: number) =>
            `The PTAX is below its ${String(short)}-rate average, and that average is below the ${String(long)} one.`,
          sideways: (short: number, long: number) =>
            `The PTAX and its ${String(short)} and ${String(long)} rate averages don't agree on a side.`,
        },
        missing: (length: number) =>
          `The trend needs ${String(length)} rates, and there aren't that many yet.`,
      },
      averages: {
        title: "Moving averages",
        above: (percent: string) => `PTAX ${percent} above the average`,
        below: (percent: string) => `PTAX ${percent} below the average`,
        equal: "PTAX equal to the average",
        lessThan: (percent: string) => `less than ${percent}`,
        missing: (length: number) => `needs ${String(length)} rates`,
      },
      levels: {
        title: "Supports and resistances",
        zone: (low: string, high: string) => `Zone from ${low} to ${high}`,
        point: (rate: string) => `Zone at ${rate}`,
        turns: (times: number, date: string) =>
          `The rate turned there ${String(times)} times, last on ${date}.`,
        entered: "The latest PTAX entered this zone.",
        inside: "The PTAX is inside this zone.",
        none: {
          support: (rates: number) =>
            `No support below the PTAX in the last ${String(rates)} rates.`,
          resistance: (rates: number) =>
            `No resistance above the PTAX in the last ${String(rates)} rates.`,
        },
        missing: (rates: number) =>
          `Looking for supports and resistances takes ${String(rates)} rates.`,
      },
      record: {
        title: "What this has shown",
        tested: "We tested the averages, supports and resistances on every PTAX from 1999 to 2026.",
        ordinary:
          "When the rate entered a support or a resistance, or was in a downtrend, no edge showed that could be told from chance.",
        pair: {
          USDBRL:
            "The dollar's uptrend was the only one with some edge, small and only over the next 5 rates. It may be chance: it comes from the early years and has nearly gone since 2017.",
          EURBRL: "With the euro, the uptrend showed no edge either.",
        },
        use: "Use the lines to place the rate, not as a forecast.",
      },
      how: {
        title: "How it is computed",
        averages: (lengths: string) =>
          `A moving average is the simple mean of the latest ${lengths} rates.`,
        levels: (turns: number, lookback: number, wait: number) =>
          `A support or resistance is a zone where the rate turned, up or down, at least ${String(turns)} times in the last ${String(lookback)} rates; a turn is confirmed only ${String(wait)} rates later.`,
        oneFigure: "PTAX is one figure a day, so a turn within the day is not seen.",
        lastLength: (first: string, last: string) => `${first} or ${last}`,
      },
    },
    valuation: {
      title: "Is the dollar expensive?",
      subtitle: (date: string) => `From the PTAX of ${date}`,
      unavailable: "Couldn't do this calculation now.",
      notADirection: "This says where it is, not where it is heading.",
      rateTooOld: (date: string) =>
        `The latest PTAX stored is from ${date}, too old to say whether the dollar is expensive today.`,
      verdict: {
        expensive: "Expensive against its own history",
        middle: "Neither expensive nor cheap against its own history",
        cheap: "Cheap against its own history",
      },
      wouldBe: {
        expensive: "it would be expensive",
        middle: "it would be in the middle",
        cheap: "it would be cheap",
      },
      months: {
        higherThan: (share: string) => `higher than in ${share} of the months`,
        higherThanAll: "higher than in every month",
        lowerThanAll: "lower than in every month",
        since: (months: string, month: string) => `${months} since ${month}`,
      },
      distance: {
        above: (percent: string) => `${percent} above the average`,
        below: (percent: string) => `${percent} below the average`,
        equal: "equal to the average",
        lessThan: (percent: string) => `less than ${percent}`,
      },
      basis: "With Brazil's and the United States' inflation taken out",
      stands: (months: string, distance: string) => `is ${months} and ${distance}`,
      sinceStart: (basis: string, stands: string, month: string, average: string) =>
        `${basis}, it ${stands} of that period. That average is ${average}, at ${month} prices.`,
      sinceStartAlone: (stands: string) => `It ${stands} of that period.`,
      average: (from: string, to: string, month: string, value: string) =>
        `The average from ${from} to ${to}, at ${month} prices, is ${value}.`,
      lastYears: (years: number) => `In the last ${String(years)} years`,
      onlyLastYears: (years: number) => `the last ${String(years)} years`,
      namedPeriod: (from: string, to: string) => `From ${from} to ${to}`,
      onlyNamedPeriod: (from: string, to: string) => `from ${from} to ${to}`,
      recentSame: (period: string, months: string, distance: string) =>
        `${period}, too: ${months} and ${distance}.`,
      recentDifferent: (period: string, wouldBe: string, months: string, distance: string) =>
        `Looking only at ${period}, the answer changes: ${wouldBe}, ${months} and ${distance}.`,
      missing: {
        no_rate: "There is no PTAX to compare yet.",
        no_index:
          "Bacen's inflation index hasn't been loaded yet. It arrives with the next nightly update.",
        index_too_old:
          "Bacen's inflation index is too far behind to compare. It comes back when Bacen publishes the new months.",
        index_month_without_rates:
          "Fetha doesn't hold the PTAX of the index's latest month, so it can't compare.",
        too_few_months: "There aren't enough months of the index to compare yet.",
      },
      chart: {
        title: "The dollar month by month, corrected for inflation",
        note: (month: string) =>
          `Not the rate of the time: it is what it would be worth at ${month} prices.`,
        highest: (value: string, month: string) => `Highest, corrected: ${value} in ${month}.`,
        lowest: (value: string, month: string) => `Lowest, corrected: ${value} in ${month}.`,
        legend: "Chart lines",
        series: "Dollar corrected for inflation",
        average: (year: string) => `Average since ${year}`,
        today: (date: string, value: string) => `PTAX of ${date}: ${value}`,
        readout: (month: string) => `${month}, corrected:`,
      },
      interest: {
        title: "Dollar or CDI",
        rates: (months: number, domestic: string, foreign: string) =>
          `Over ${String(months)} months, the CDI pays ${domestic} and the dollar invested in the United States pays ${foreign}.`,
        invested: {
          rise: (change: string, rate: string) =>
            `To break even, the dollar has to rise ${change} and reach ${rate}.`,
          fall: (change: string, rate: string) =>
            `The dollar can fall by up to ${change}, to ${rate}, and still break even.`,
          stay: "To break even, the dollar only has to stay where it is.",
        },
        idle: {
          rise: (change: string, rate: string) =>
            `An idle dollar, earning nothing, has to rise ${change} and reach ${rate}.`,
          fall: (change: string, rate: string) =>
            `An idle dollar, earning nothing, can fall by up to ${change}, to ${rate}, and still break even.`,
          stay: "An idle dollar, earning nothing, only has to stay where it is.",
        },
        ratesOf: (date: string) => `At the rates of ${date}, assuming they don't change.`,
        ratesOfEach: (domestic: string, foreign: string) =>
          `At the CDI of ${domestic} and the US rate of ${foreign}, assuming they don't change.`,
        excluded: "Not counting taxes, fees or the spread between buying and selling.",
        missing: "Without up-to-date interest rates, this calculation can't be done now.",
      },
      record: {
        title: "What this has shown",
        notAboutToFall: "Expensive doesn't mean it is going to fall.",
        followed: (
          from: number,
          to: number,
          months: number,
          expensive: string,
          middle: string,
          cheap: string,
        ) =>
          `We measured month by month, from ${String(from)} to ${String(to)}: ${String(months)} months after being expensive, the dollar had risen ${expensive} of the time; after the middle, ${middle}; after being cheap, ${cheap}.`,
        followedLead: (months: number, from: number, to: number) =>
          `How often the dollar had risen ${String(months)} months later, measuring month by month from ${String(from)} to ${String(to)}:`,
        after: {
          expensive: "After expensive",
          middle: "After being in the middle",
          cheap: "After cheap",
        },
        chance: "These are few periods, and the differences may be chance.",
        lasting: (from: string, to: string, months: number, of: number) =>
          `It can stay expensive for years: from ${from} to ${to}, it was expensive at the end of ${String(months)} of the ${String(of)} months.`,
        againstCdi: (
          from: number,
          to: number,
          share: string,
          months: number,
          blockFrom: number,
          blockTo: number,
        ) =>
          `From ${String(from)} to ${String(to)}, the dollar invested in the United States beat the CDI in ${share} of the ${String(months)}-month periods, and those wins came in clusters, as from ${String(blockFrom)} to ${String(blockTo)}.`,
        use: "Use it to know where the dollar is, not to guess where it is going.",
      },
      how: {
        title: "How it is computed",
        index:
          "The index is Bacen's real exchange rate: the PTAX corrected by consumer prices in the United States (CPI) and in Brazil (IPCA). It is published about three months late.",
        lag: (month: string, low: string, high: string) =>
          `The inflation after ${month} isn't counted yet, which makes the dollar look a little more expensive, by ${low} to ${high} on average.`,
        thirds:
          "Expensive means higher than at least two thirds of the months compared; cheap, than at most one third; in the middle, anything between.",
        since: (month: string) =>
          `The comparison starts in ${month}, when the real began to float. Before that, the government held the rate.`,
        foreignRate:
          "The US rate is the EFFR, the overnight rate between American banks, quoted as simple interest over 360 days. Fetha turns it into a yearly rate.",
      },
      notice: {
        preface: "Notice required by the New York Fed:",
      },
    },
  },
  expectedRange: {
    title: "Expected range",
    subtitle: {
      asset: (date: string) => `From the ${date} close`,
      exchange_rate: (date: string) => `From the PTAX of ${date}`,
    },
    unavailable: "Couldn't compute the range. Try again later.",
    lead: {
      asset:
        "How far the price usually goes, given how much it has been swinging. It doesn't say which way.",
      exchange_rate:
        "How far the rate usually goes, given how much it has been swinging. It doesn't say which way.",
    },
    horizon: {
      asset: (sessions: number) => `In ${String(sessions)} sessions`,
      exchange_rate: (rates: number) => `In ${String(rates)} rates`,
    },
    sessionsAhead: {
      asset: (sessions: number) => `${String(sessions)} sessions`,
      exchange_rate: (rates: number) => `${String(rates)} rates`,
    },
    until: (date: string) => `up to ${date}`,
    narrow: "2 times in 3",
    wide: "9 times in 10",
    band: (low: string, high: string) => `${low} to ${high}`,
    events: {
      asset:
        "It doesn't take into account events with a set date, such as earnings and rate decisions.",
      exchange_rate:
        "It doesn't take into account events with a set date, such as elections and rate decisions.",
    },
    notComputed: "Fetha couldn't compute the expected range.",
    outdated: {
      asset: (date: string) => `The last price stored is from ${date}.`,
      exchange_rate: (date: string) => `The last rate stored is from ${date}.`,
    },
    recentVolatility: {
      asset: (volatility: string, date: string) => `${volatility} a year, at the ${date} close`,
      exchange_rate: (volatility: string, date: string) =>
        `${volatility} a year, at the PTAX of ${date}`,
    },
    meaning: {
      asset: (share: string) => `The price usually ends inside this range ${share}.`,
      exchange_rate: (share: string) => `The rate usually ends inside this range ${share}.`,
    },
    missing: {
      asset: (minimum: number, lookback: number) =>
        `It can't be computed yet: it takes at least ${String(minimum)} daily changes in the last ${String(lookback)} sessions, and a price that has moved.`,
      exchange_rate: (minimum: number, lookback: number) =>
        `It can't be computed yet: it takes at least ${String(minimum)} daily changes in the last ${String(lookback)} rates, and a rate that has moved.`,
    },
    options: {
      title: "What the options expect",
      higher: {
        expects: (implied: string, recent: string) =>
          `The options expect the price to swing more than it has been swinging: implied volatility of ${implied} a year, against a recent volatility of ${recent}.`,
        followed:
          "When this happened, 70% of the time the price then swung more than it had been swinging.",
      },
      similar: {
        expects: (implied: string, recent: string) =>
          `The options expect the price to keep swinging more or less as it has been: implied volatility of ${implied} a year, against a recent volatility of ${recent}.`,
        followed:
          "When this happened, 42% of the time the price then swung more than it had been swinging.",
      },
      lower: {
        expects: (implied: string, recent: string) =>
          `The options expect the price to swing less than it has been swinging: implied volatility of ${implied} a year, against a recent volatility of ${recent}.`,
        followed:
          "When this happened, only 19% of the time did the price then swing more than it had been swinging.",
      },
      range: (sessions: number) => `In ${String(sessions)} sessions, by the options`,
      measured: "Measured on 20 assets, from 2018 to 2026.",
      notAPrice: "This comparison doesn't say whether the options are expensive or cheap.",
      session: (date: string) => `Both volatilities in this comparison are of ${date}.`,
      none: "It can't be compared with what the options expect yet: it takes a recent implied volatility of this asset, or price history for it.",
    },
    record: {
      title: "What this has shown",
      horizon: "Ahead",
      caveat: "It shows what already happened, not what will happen.",
      narrow: "Narrow range",
      wide: "Wide range",
      period: {
        asset: (name: string, from: string, to: string) =>
          `How often ${name} ended inside the range, from ${from} to ${to}`,
        exchange_rate: (name: string, from: string, to: string) =>
          `How often the ${name} rate ended inside the range, from ${from} to ${to}`,
      },
      tooFew: {
        asset: "too few sessions to measure",
        exchange_rate: "too few rates to measure",
      },
      none: {
        asset: "There aren't enough sessions yet to measure what this range has shown.",
        exchange_rate: "There aren't enough rates yet to measure what this range has shown.",
      },
      study: [
        "On the 99 most traded B3 assets of each year, since 2017, the price stayed inside the narrow range 67% to 71% of the time and the wide one 93% to 94%.",
        "The difference from one asset to another is usually just chance.",
      ],
    },
    how: {
      title: "How it is computed",
      volatility: {
        asset: (changes: number, decay: string) =>
          `How much the price has been moving comes from the last ${String(changes)} daily changes, the newest weighing more (RiskMetrics, ${decay}).`,
        exchange_rate: (changes: number, decay: string) =>
          `How much the rate has been moving comes from the last ${String(changes)} daily changes, the newest weighing more (RiskMetrics, ${decay}).`,
      },
      widths: {
        asset: (narrow: number, wide: number) =>
          `The narrow range is ${String(narrow)} standard deviation and the wide one ${String(wide)}. Both get wider with the horizon, in proportion to the square root of the number of sessions.`,
        exchange_rate: (narrow: number, wide: number) =>
          `The narrow range is ${String(narrow)} standard deviation and the wide one ${String(wide)}. Both get wider with the horizon, in proportion to the square root of the number of rates.`,
      },
      dividends:
        "The fall in price on the ex-date of dividends or interest on equity also counts as movement.",
      listed: (first: string, last: string) => `${first} or ${last}`,
      record: {
        asset: (horizons: string, windows: number) =>
          `For each past session, we check whether the price, ${horizons} sessions later, ended inside the range computed that day. With fewer than ${String(windows)} periods that don't overlap, we show no figure.`,
        exchange_rate: (horizons: string, windows: number) =>
          `For each past rate, we check whether the rate, ${horizons} rates later, ended inside the range computed that day. With fewer than ${String(windows)} periods that don't overlap, we show no figure.`,
      },
    },
  },
  corporateActionPanel: {
    title: "Corporate-action factors",
    subtitle:
      "Type each split, reverse split or bonus from the company's own public notice. To correct a mistaken entry, enter the same ticker and ex-date again; 1 to 1 cancels it.",
    tickerLabel: "Ticker",
    exDateLabel: "Ex-date",
    sharesBeforeLabel: "From N shares",
    sharesAfterLabel: "to M shares",
    submit: "Save factor",
    saving: "Saving…",
    forbidden: "You are not allowed to do this.",
    invalidInput: "Check the ticker, ex-date and share counts.",
    invalidQuantity: "Invalid quantity. Use a whole number, such as 1000 or 1.000.",
    notATradingSession: "That ex-date is not a trading session in the calendar (from 2024 on).",
    unknownTicker: "No candle is stored for that ticker yet.",
    unexpectedError: "Something went wrong; try again.",
    saved: (ratio: string, factor: string) => `Saved ${ratio}: factor ${factor}.`,
    listTitle: "Recorded factors",
    listEmpty: "No factor recorded yet.",
    ratio: (sharesBefore: number, sharesAfter: number) =>
      `${String(sharesBefore)} to ${String(sharesAfter)}`,
    factorColumn: "Factor",
    recordedAtColumn: "Recorded at",
  },
  companyStatements: {
    attribution:
      "Financial statements (DFP and ITR) filed with the CVM. Source: CVM open data (ODbL).",
  },
  companyFilings: {
    more: (count: number) => `See ${String(count)} more`,
    title: "Recent events",
    subtitle:
      "Material facts, market notices, shareholder notices and meetings filed with the CVM. Source: CVM open data (ODbL).",
    deliveredUntilToday: "CVM data up to today.",
    deliveredUntilYesterday: "CVM data up to yesterday.",
    deliveredUntil: (date: string) => `CVM data up to ${date}.`,
    deliveredOn: "Filed",
    categoryColumn: "Type",
    subject: "Subject",
    category: {
      material_fact: "Material fact",
      market_notice: "Market notice",
      shareholder_notice: "Shareholder notice",
      shareholder_meeting: "Shareholder meeting",
    },
    openDocument: (subject: string) => `${subject} (opens the document on the CVM site)`,
    notLoaded: "The CVM filings haven't been loaded yet; they arrive with the nightly update.",
    notACompany:
      "The CVM doesn't link this code to a listed company. ETFs, real-estate funds and BDRs don't file these documents.",
    empty: "No recent filing with the CVM.",
  },
};

const ptBR = {
  reading: {
    title: "Leitura do ativo",
    subtitle: (session: string) =>
      `Calculada pelo motor com o fechamento de ${session}. Frases prontas, sem IA.`,
    noSession: "Ainda não há fechamento deste ativo, então não há o que ler.",
    unavailable: "Não foi possível calcular a leitura. Tente mais tarde.",
    chipsLabel: "Leitura",
    trend: {
      name: "Tendência",
      label: {
        up: "Tendência de alta",
        down: "Tendência de baixa",
        sideways: "Sem tendência clara",
      },
      chip: { up: "alta", down: "baixa", sideways: "lateral" },
      sentence: {
        up: "O preço fechou acima da média dos últimos 50 pregões, e essa média está acima da de 200: é o desenho clássico de uma tendência de alta.",
        down: "O preço fechou abaixo da média dos últimos 50 pregões, e essa média está abaixo da de 200: é o desenho clássico de uma tendência de baixa.",
        sideways:
          "O preço e as médias de 50 e de 200 pregões não apontam para o mesmo lado: o ativo está andando de lado ou mudando de rumo.",
      },
      missing: "A tendência precisa do preço de cada um dos últimos 200 pregões, e falta algum.",
      detail: (smaShort: string, smaLong: string) => `Média 50 ${smaShort} · Média 200 ${smaLong}`,
    },
    momentum: {
      name: "Força (RSI 14)",
      label: { oversold: "Sobrevendido", neutral: "Neutro", overbought: "Sobrecomprado" },
      sentence: {
        oversold: (rsi: string) =>
          `O RSI está em ${rsi}, na faixa de 30 ou menos: as quedas recentes foram fortes, e às vezes vem um respiro depois.`,
        neutral: (rsi: string) =>
          `O RSI está em ${rsi}, entre 30 e 70: nem as compras nem as vendas estão exageradas.`,
        overbought: (rsi: string) =>
          `O RSI está em ${rsi}, na faixa de 70 ou mais: as altas recentes foram fortes, e às vezes vem uma correção depois.`,
      },
      missing: "Ainda faltam pregões para calcular o RSI.",
    },
    range: {
      name: "Oscilação diária (ATR 14)",
      label: { calm: "Calma", normal: "Normal", wide: "Larga" },
      sentence: {
        calm: (atr: string, share: string) =>
          `Em média o ativo anda ${atr} por dia (${share} do preço), até 1,5%: movimentos curtos.`,
        normal: (atr: string, share: string) =>
          `Em média o ativo anda ${atr} por dia (${share} do preço), entre 1,5% e 3,5%.`,
        wide: (atr: string, share: string) =>
          `Em média o ativo anda ${atr} por dia (${share} do preço), 3,5% ou mais: movimentos largos, então estruturas com perda limitada combinam melhor.`,
      },
      missing: "Ainda faltam pregões para calcular o ATR.",
    },
    impliedVolatility: {
      name: "Volatilidade implícita",
      label: { low: "Opções baratas", normal: "Opções no preço usual", high: "Opções caras" },
      chip: { low: "IV baixa", normal: "IV normal", high: "IV alta" },
      sentence: {
        low: (iv: string, rank: string) =>
          `A volatilidade implícita está em ${iv}, com IV rank ${rank}: entre as mais baixas do último ano. As opções estão relativamente baratas, o que favorece comprar opções ou montar travas compradas.`,
        normal: (iv: string, rank: string) =>
          `A volatilidade implícita está em ${iv}, com IV rank ${rank}: dentro da faixa usual do último ano.`,
        high: (iv: string, rank: string) =>
          `A volatilidade implícita está em ${iv}, com IV rank ${rank}: entre as mais altas do último ano. As opções estão relativamente caras, o que favorece vender opções ou montar travas vendidas.`,
      },
      noRank: (iv: string) =>
        `A volatilidade implícita está em ${iv}. Para dizer se isso é alto ou baixo, é preciso um valor em cada um dos últimos 252 pregões, e falta algum.`,
      missing:
        "Ainda não há índice de volatilidade implícita para este ativo: ele depende de opções negociadas.",
    },
    options: {
      name: "Opções",
      label: {
        liquid: "Opções líquidas",
        thin: "Poucas opções negociadas",
        none: "Sem opções negociadas",
      },
      chip: "opções",
      chipTitle: "Opções líquidas",
      sentence: {
        liquid: (count: number, session: string) =>
          `${String(count)} séries de opções tiveram negócios no pregão de ${session}.`,
        thin: (count: number, session: string) =>
          `Só ${String(count)} ${count === 1 ? "série teve" : "séries tiveram"} negócios no pregão de ${session}. Montar uma operação pode ser difícil: confira os negócios de cada série antes.`,
        none: (session: string) =>
          `Nenhuma série de opção deste ativo teve negócios no pregão de ${session}.`,
      },
      notListed: "Este ativo não tem opções listadas na B3.",
      expiriesTitle: "Próximos vencimentos",
      expiry: (date: string, series: number, traded: number) =>
        `${date} · ${String(series)} ${series === 1 ? "série" : "séries"}, ${String(traded)} com negócios`,
    },
  },
  instrument: {
    overline: "Ativo",
    adjusted: "Ajustada",
    nominal: "Nominal",
    priceLabel: "Preço",
    closeOn: (date: string) => `Fechamento de ${date}`,
    chartModeLabel: "Modo do gráfico",
    chartModes: { candles: "Candles", bars: "Barras", line: "Linha", area: "Área" },
    volume: "Volume",
    noData: "Ainda não há candle para este ativo.",
    unavailable: "Não foi possível carregar o gráfico. Tente novamente.",
  },
  marketIndex: {
    chipLabel: "Ibovespa",
    chipUnit: "Nível de fechamento, em pontos",
    chipSource: "B3",
    noData: "Ainda não há fechamento do Ibovespa.",
  },
  optionSeries: {
    overline: "Série de opção",
    right: { call: "Call", put: "Put" },
    style: { american: "Americana", european: "Europeia" },
    strike: (strike: string) => `Strike ${strike}`,
    expires: (date: string) => `Vence em ${date}`,
    expired: (date: string) => `Venceu em ${date}`,
    openUnderlying: (underlying: string) => `Ver ${underlying}`,
    buildWithSeries: "Montar operação com esta série",
    summary: {
      title: "O que a série vale",
      subtitle: (session: string) =>
        `Uma opção comprada, no fechamento de ${session}. O motor calcula como opção europeia (Black-Scholes).`,
      subtitleNoPrice: "Ainda sem preço negociado.",
      priceOf: (session: string) => `fechamento de ${session}`,
      changeSince: (change: string, percent: string, session: string) =>
        `${change} (${percent}) sobre o fechamento de ${session}`,
      noPrice: "Sem negócios registrados",
      behind: (session: string, underlying: string, underlyingSession: string) =>
        `O último negócio desta série foi em ${session}: o preço e as gregas são desse dia. ${underlying} já tem fechamento de ${underlyingSession}.`,
      derivedStrike: "O motor ajustou o strike pelo evento corporativo deste pregão.",
      moneyness: {
        label: "Situação",
        in: "Dentro do dinheiro",
        at: "No dinheiro",
        out: "Fora do dinheiro",
        unknown: "Indisponível",
        above: (percent: string) => `strike ${percent} acima do fechamento`,
        below: (percent: string) => `strike ${percent} abaixo do fechamento`,
        inSentence: (underlying: string, close: string, side: string, strike: string) =>
          `${underlying} fechou a ${close}, ${side} do strike de ${strike}: se vencesse nesse fechamento, a opção valeria a diferença.`,
        outSentence: (underlying: string, close: string, side: string, strike: string) =>
          `${underlying} fechou a ${close}, ${side} do strike de ${strike}: se vencesse nesse fechamento, a opção não valeria nada.`,
        atSentence: (underlying: string, close: string, strike: string) =>
          `O strike de ${strike} está a menos de 1% do fechamento de ${underlying}, ${close}.`,
        aboveSide: "acima",
        belowSide: "abaixo",
        unknownSentence: (underlying: string) =>
          `Não há um fechamento recente de ${underlying} comparável a este strike.`,
      },
      sessions: {
        label: "Pregões até o vencimento",
        value: (count: number) => String(count),
        sentence: (count: number, expiry: string) =>
          count === 0
            ? "Vence hoje."
            : `${count === 1 ? "Falta 1 pregão" : `Faltam ${String(count)} pregões`} até o vencimento, em ${expiry}.`,
        expired: (expiry: string) => `Esta série venceu em ${expiry}.`,
      },
      volatility: {
        label: "Volatilidade implícita",
        sentence: (underlying: string, percent: string) =>
          `O preço desta opção supõe que ${underlying} vai oscilar perto de ${percent} em um ano.`,
      },
      delta: {
        label: "Delta",
        gains: (underlying: string, step: string, amount: string) =>
          `Se ${underlying} subir ${step}, esta opção tende a ganhar perto de ${amount}.`,
        loses: (underlying: string, step: string, amount: string) =>
          `Se ${underlying} subir ${step}, esta opção tende a perder perto de ${amount}.`,
        flat: (underlying: string, step: string) =>
          `Se ${underlying} subir ${step}, o preço desta opção quase não muda.`,
      },
      gamma: {
        label: "Gama",
        more: (step: string, amount: string) =>
          `Depois de uma alta de ${step}, a opção passa a reagir mais: perto de ${amount} a mais a cada ${step}.`,
        less: (step: string, amount: string) =>
          `Depois de uma alta de ${step}, a opção passa a reagir menos: perto de ${amount} a menos a cada ${step}.`,
        flat: (underlying: string, step: string) =>
          `O quanto a opção reage a ${step} de ${underlying} quase não muda com o preço.`,
      },
      theta: {
        label: "Teta",
        unit: "/ pregão",
        takes: (amount: string) =>
          `Cada pregão que passa tira perto de ${amount} do preço, se o resto não mudar.`,
        adds: (amount: string) =>
          `Cada pregão que passa soma perto de ${amount} ao preço, se o resto não mudar.`,
        flat: "Um pregão a mais quase não muda o preço, se o resto não mudar.",
      },
      vega: {
        label: "Vega",
        unit: "/ ponto",
        rises: (from: string, to: string, amount: string) =>
          `Se a volatilidade implícita for de ${from} para ${to}, o preço sobe perto de ${amount}.`,
        flat: (from: string, to: string) =>
          `Se a volatilidade implícita for de ${from} para ${to}, o preço quase não muda.`,
      },
      points: (count: string) => `${count} pontos`,
      unavailableLabel: "Volatilidade e gregas",
      unavailableValue: "Sem cálculo",
      unavailable: {
        expired: "A série venceu, então não há gregas a calcular.",
        no_trades:
          "Esta série ainda não teve negócio registrado, então não há preço de onde calcular.",
        no_underlying_close: (underlying: string) =>
          `Falta o fechamento de ${underlying} no pregão do último negócio da série.`,
        rate_defaulted: "Falta a taxa de juros (CDI) daquele pregão.",
        strike_unadjusted:
          "Um evento corporativo mudou o strike e não dá para confirmar que o preço registrado já é do strike novo.",
        stale: "O único preço disponível para aquele pregão é de um negócio anterior.",
        not_converged: "Nenhuma volatilidade explica o preço negociado.",
        unpriced: "Faltam dados de mercado daquele pregão.",
      },
    },
    prices: {
      title: "Últimos pregões",
      subtitle: "Dados diários do arquivo COTAHIST da B3.",
      session: "Pregão",
      close: "Fechamento",
      average: "Preço médio",
      trades: "Negócios",
      noTrades: "sem negócios",
      empty: "Ainda não há pregão registrado para esta série.",
      showMore: (count: number) => `Ver mais ${String(count)} pregões`,
      showLess: "Ver menos",
    },
    history: {
      title: "Histórico de preço e volatilidade",
      subtitle: (sessions: number) =>
        `${sessions === 1 ? "Último pregão" : `Últimos ${String(sessions)} pregões`} com registro. A volatilidade implícita é calculada pelo motor a partir do fechamento de cada pregão (Black-Scholes).`,
      seriesClose: "Fechamento da série",
      underlyingClose: (underlying: string) => `Fechamento de ${underlying}`,
      impliedVolatility: "Volatilidade implícita",
      noValue: "sem valor",
      volatilityUnavailable:
        "Não há dados suficientes para calcular a volatilidade implícita nestes pregões.",
    },
  },
  optionRegistryBehind: (date: string) =>
    `A lista de séries de opções do Fetha é de ${date}: séries criadas depois disso não aparecem aqui.`,
  closingChain: {
    title: (ticker: string) => `Opções de ${ticker}`,
    subtitle: (ticker: string, close: string, session: string) =>
      `${ticker} fechou a ${close} em ${session}. Todos os preços são desse pregão.`,
    expiryLabel: "Vencimento",
    expires: (date: string, sessions: number, from: string) =>
      `Vence em ${date}, ${sessions === 1 ? "1 pregão" : `${String(sessions)} pregões`} depois de ${from}.`,
    call: "Call",
    strike: "Strike",
    put: "Put",
    nearest: "mais perto do fechamento",
    noTrade: "sem negócio",
    noTradeOrUnlisted: "sem negócio ou fora da lista de séries do Fetha",
    openSeries: (series: string, right: string, strike: string, price: string) =>
      `${series}, ${right} strike ${strike}, ${price}`,
    footnote: (dash: string) =>
      `Clique em um preço para abrir a série. Só aparecem strikes que negociaram no pregão; o destacado é o mais perto do fechamento. Traço: ${dash}.`,
    notListed: (ticker: string) => `Não há opções listadas de ${ticker}.`,
    notOnList: (ticker: string) => `O Fetha não conhece opções listadas de ${ticker}.`,
    noTrades: (ticker: string, session: string) =>
      `Nenhuma opção mensal de ${ticker} teve negócio em ${session}.`,
    fullList: "Buscar todas as séries no montador",
  },
  exchangeRate: {
    overline: "Câmbio",
    pairLabel: { USDBRL: "Dólar", EURBRL: "Euro" },
    chipPtax: "PTAX de venda",
    chipSource: "Banco Central (Bacen)",
    note: "A PTAX é a taxa de referência do Banco Central, divulgada por volta das 13h no calendário de dias úteis do próprio Bacen; não é um fechamento de mercado.",
    lastRate: (date: string) => `Última PTAX, ${date}`,
    noData: "Ainda não há cotação PTAX para este par.",
    chart: {
      legend: "Linhas do gráfico",
      average: (length: number) => `Média ${String(length)}`,
      levels: "Suportes e resistências",
      valuesIn: "Os valores das linhas estão em",
      expectedRange: "Faixa esperada",
      role: { support: "Suporte", resistance: "Resistência" },
    },
    reading: {
      title: "Médias e suportes",
      subtitle: (date: string) => `Pela PTAX de ${date}`,
      unavailable: "Não foi possível calcular a leitura desta PTAX.",
      trend: {
        title: "Tendência",
        label: { up: "Alta", down: "Baixa", sideways: "Sem tendência clara" },
        sentence: {
          up: (short: number, long: number) =>
            `A PTAX está acima da média de ${String(short)} cotações, e essa média está acima da média de ${String(long)}.`,
          down: (short: number, long: number) =>
            `A PTAX está abaixo da média de ${String(short)} cotações, e essa média está abaixo da média de ${String(long)}.`,
          sideways: (short: number, long: number) =>
            `A PTAX e as médias de ${String(short)} e de ${String(long)} cotações não apontam para o mesmo lado.`,
        },
        missing: (length: number) =>
          `A tendência precisa de ${String(length)} cotações, e ainda não há tantas.`,
      },
      averages: {
        title: "Médias móveis",
        above: (percent: string) => `PTAX ${percent} acima da média`,
        below: (percent: string) => `PTAX ${percent} abaixo da média`,
        equal: "PTAX igual à média",
        lessThan: (percent: string) => `menos de ${percent}`,
        missing: (length: number) => `precisa de ${String(length)} cotações`,
      },
      levels: {
        title: "Suportes e resistências",
        zone: (low: string, high: string) => `Faixa de ${low} a ${high}`,
        point: (rate: string) => `Faixa em ${rate}`,
        turns: (times: number, date: string) =>
          `A cotação mudou de direção ali ${String(times)} vezes, a última em ${date}.`,
        entered: "A última PTAX entrou nessa faixa.",
        inside: "A PTAX está dentro dessa faixa.",
        none: {
          support: (rates: number) =>
            `Nenhum suporte abaixo da PTAX nas últimas ${String(rates)} cotações.`,
          resistance: (rates: number) =>
            `Nenhuma resistência acima da PTAX nas últimas ${String(rates)} cotações.`,
        },
        missing: (rates: number) =>
          `Para procurar suportes e resistências são necessárias ${String(rates)} cotações.`,
      },
      record: {
        title: "O que isso já mostrou",
        tested:
          "Testamos as médias, os suportes e as resistências em todas as cotações PTAX de 1999 a 2026.",
        ordinary:
          "Quando a cotação entrou em um suporte ou em uma resistência, ou estava em tendência de baixa, não apareceu nenhuma vantagem que desse para distinguir do acaso.",
        pair: {
          USDBRL:
            "A tendência de alta do dólar foi a única com alguma vantagem, pequena e só nas 5 cotações seguintes. Pode ser acaso: ela vem dos primeiros anos e quase sumiu desde 2017.",
          EURBRL: "Com o euro, a tendência de alta também não mostrou vantagem.",
        },
        use: "Use as linhas para se situar, não como previsão.",
      },
      how: {
        title: "Como se calcula",
        averages: (lengths: string) =>
          `A média móvel é a média simples das cotações mais recentes: ${lengths} delas.`,
        levels: (turns: number, lookback: number, wait: number) =>
          `Suporte ou resistência é uma faixa em que a cotação mudou de direção, para cima ou para baixo, pelo menos ${String(turns)} vezes nas últimas ${String(lookback)} cotações. Uma mudança de direção só é confirmada ${String(wait)} cotações depois.`,
        oneFigure: "A PTAX é um número só por dia: o que a cotação fez durante o dia não aparece.",
        lastLength: (first: string, last: string) => `${first} ou ${last}`,
      },
    },
    valuation: {
      title: "O dólar está caro?",
      subtitle: (date: string) => `Pela PTAX de ${date}`,
      unavailable: "Não foi possível fazer essa conta agora.",
      notADirection: "Isso diz onde ele está, não para onde vai.",
      rateTooOld: (date: string) =>
        `A última PTAX guardada é de ${date}, antiga demais para dizer se o dólar está caro hoje.`,
      verdict: {
        expensive: "Caro em relação ao próprio histórico",
        middle: "Nem caro nem barato em relação ao próprio histórico",
        cheap: "Barato em relação ao próprio histórico",
      },
      wouldBe: {
        expensive: "estaria caro",
        middle: "estaria no meio",
        cheap: "estaria barato",
      },
      months: {
        higherThan: (share: string) => `mais alto que em ${share} dos meses`,
        higherThanAll: "mais alto que em todos os meses",
        lowerThanAll: "mais baixo que em todos os meses",
        since: (months: string, month: string) => `${months} desde ${month}`,
      },
      distance: {
        above: (percent: string) => `${percent} acima da média`,
        below: (percent: string) => `${percent} abaixo da média`,
        equal: "igual à média",
        lessThan: (percent: string) => `menos de ${percent}`,
      },
      basis: "Descontada a inflação do Brasil e dos Estados Unidos",
      stands: (months: string, distance: string) => `está ${months} e ${distance}`,
      sinceStart: (basis: string, stands: string, month: string, average: string) =>
        `${basis}, ${stands} desse período. Essa média é de ${average}, a preços de ${month}.`,
      sinceStartAlone: (stands: string) => `O dólar ${stands} desse período.`,
      average: (from: string, to: string, month: string, value: string) =>
        `A média de ${from} a ${to}, a preços de ${month}, é ${value}.`,
      lastYears: (years: number) => `Nos últimos ${String(years)} anos`,
      onlyLastYears: (years: number) => `os últimos ${String(years)} anos`,
      namedPeriod: (from: string, to: string) => `De ${from} a ${to}`,
      onlyNamedPeriod: (from: string, to: string) => `de ${from} a ${to}`,
      recentSame: (period: string, months: string, distance: string) =>
        `${period}, também: ${months} e ${distance}.`,
      recentDifferent: (period: string, wouldBe: string, months: string, distance: string) =>
        `Olhando só ${period}, a resposta muda: ${wouldBe}, ${months} e ${distance}.`,
      missing: {
        no_rate: "Ainda não há PTAX para comparar.",
        no_index:
          "O índice de inflação do Banco Central ainda não foi carregado. Ele chega na próxima atualização da noite.",
        index_too_old:
          "O índice de inflação do Banco Central está atrasado demais para a comparação. Ela volta quando o Banco Central publicar os meses novos.",
        index_month_without_rates:
          "O Fetha não tem as cotações PTAX do último mês do índice, então não dá para comparar.",
        too_few_months: "Ainda não há meses suficientes do índice para comparar.",
      },
      chart: {
        title: "O dólar mês a mês, corrigido pela inflação",
        note: (month: string) =>
          `Não é a cotação da época: é quanto ela valeria a preços de ${month}.`,
        highest: (value: string, month: string) => `Mais alto, corrigido: ${value} em ${month}.`,
        lowest: (value: string, month: string) => `Mais baixo, corrigido: ${value} em ${month}.`,
        legend: "Linhas do gráfico",
        series: "Dólar corrigido pela inflação",
        average: (year: string) => `Média desde ${year}`,
        today: (date: string, value: string) => `PTAX de ${date}: ${value}`,
        readout: (month: string) => `${month}, corrigido:`,
      },
      interest: {
        title: "Dólar ou CDI",
        rates: (months: number, domestic: string, foreign: string) =>
          `Em ${String(months)} meses, o CDI paga ${domestic} e o dólar aplicado nos Estados Unidos paga ${foreign}.`,
        invested: {
          rise: (change: string, rate: string) =>
            `Para empatar, o dólar precisa subir ${change} e chegar a ${rate}.`,
          fall: (change: string, rate: string) =>
            `O dólar pode cair até ${change}, para ${rate}, e ainda empata.`,
          stay: "Para empatar, basta o dólar ficar onde está.",
        },
        idle: {
          rise: (change: string, rate: string) =>
            `Dólar parado, sem render nada, precisa subir ${change} e chegar a ${rate}.`,
          fall: (change: string, rate: string) =>
            `Dólar parado, sem render nada, pode cair até ${change}, para ${rate}, e ainda empata.`,
          stay: "Dólar parado, sem render nada, só precisa ficar onde está.",
        },
        ratesOf: (date: string) => `Pelas taxas de ${date}, supondo que não mudem.`,
        ratesOfEach: (domestic: string, foreign: string) =>
          `Pelo CDI de ${domestic} e pela taxa americana de ${foreign}, supondo que não mudem.`,
        excluded: "Sem contar impostos, taxas nem a diferença entre compra e venda.",
        missing: "Sem as taxas de juros atualizadas, não dá para fazer essa conta agora.",
      },
      record: {
        title: "O que isso já mostrou",
        notAboutToFall: "Caro não quer dizer que vai cair.",
        followed: (
          from: number,
          to: number,
          months: number,
          expensive: string,
          middle: string,
          cheap: string,
        ) =>
          `Medimos mês a mês, de ${String(from)} a ${String(to)}: ${String(months)} meses depois de estar caro, o dólar tinha subido em ${expensive} das vezes; depois de estar no meio, em ${middle}; depois de estar barato, em ${cheap}.`,
        followedLead: (months: number, from: number, to: number) =>
          `Com que frequência o dólar estava mais alto ${String(months)} meses depois, medindo mês a mês de ${String(from)} a ${String(to)}:`,
        after: {
          expensive: "Depois de caro",
          middle: "Depois de ficar no meio",
          cheap: "Depois de barato",
        },
        chance: "São poucos períodos, e essas diferenças podem ser acaso.",
        lasting: (from: string, to: string, months: number, of: number) =>
          `Ele pode ficar caro por anos: de ${from} a ${to}, estava caro no fim de ${String(months)} dos ${String(of)} meses.`,
        againstCdi: (
          from: number,
          to: number,
          share: string,
          months: number,
          blockFrom: number,
          blockTo: number,
        ) =>
          `De ${String(from)} a ${String(to)}, o dólar aplicado nos Estados Unidos rendeu mais que o CDI em ${share} dos períodos de ${String(months)} meses, e essas vezes vieram agrupadas, como de ${String(blockFrom)} a ${String(blockTo)}.`,
        use: "Use para saber onde o dólar está, não para adivinhar para onde vai.",
      },
      how: {
        title: "Como se calcula",
        index:
          "O índice é o câmbio real calculado pelo Banco Central: a PTAX corrigida pelos preços ao consumidor dos Estados Unidos (CPI) e do Brasil (IPCA). Ele sai com cerca de três meses de atraso.",
        lag: (month: string, low: string, high: string) =>
          `A inflação depois de ${month} ainda não entra na conta, o que faz o dólar parecer um pouco mais caro, em média de ${low} a ${high}.`,
        thirds:
          "Caro é estar mais alto que em pelo menos dois terços dos meses comparados; barato, que em no máximo um terço; no meio, o que fica entre os dois.",
        since: (month: string) =>
          `A comparação começa em ${month}, quando o real passou a flutuar. Antes, a cotação era controlada pelo governo.`,
        foreignRate:
          "A taxa dos Estados Unidos é a EFFR, a taxa de um dia entre bancos americanos, cotada em juros simples sobre 360 dias. O Fetha a transforma em taxa ao ano.",
      },
      notice: {
        preface: "Aviso exigido pelo Fed de Nova York, em inglês:",
      },
    },
  },
  expectedRange: {
    title: "Faixa esperada",
    subtitle: {
      asset: (date) => `Pelo fechamento de ${date}`,
      exchange_rate: (date) => `Pela PTAX de ${date}`,
    },
    unavailable: "Não foi possível calcular a faixa. Tente mais tarde.",
    lead: {
      asset: "Até onde o preço costuma ir, pelo tanto que ele tem oscilado. Não diz para que lado.",
      exchange_rate:
        "Até onde a cotação costuma ir, pelo tanto que ela tem oscilado. Não diz para que lado.",
    },
    horizon: {
      asset: (sessions) => `Em ${String(sessions)} sessões`,
      exchange_rate: (rates) => `Em ${String(rates)} cotações`,
    },
    sessionsAhead: {
      asset: (sessions) => `${String(sessions)} sessões`,
      exchange_rate: (rates) => `${String(rates)} cotações`,
    },
    until: (date) => `até ${date}`,
    narrow: "2 em cada 3 vezes",
    wide: "9 em cada 10 vezes",
    band: (low, high) => `${low} a ${high}`,
    events: {
      asset: "Ela não considera eventos com data marcada, como balanços e decisões de juros.",
      exchange_rate:
        "Ela não considera eventos com data marcada, como eleições e decisões de juros.",
    },
    notComputed: "O Fetha não conseguiu calcular a faixa esperada.",
    outdated: {
      asset: (date) => `O último preço guardado é de ${date}.`,
      exchange_rate: (date) => `A última cotação guardada é de ${date}.`,
    },
    recentVolatility: {
      asset: (volatility, date) => `${volatility} ao ano, no fechamento de ${date}`,
      exchange_rate: (volatility, date) => `${volatility} ao ano, na PTAX de ${date}`,
    },
    meaning: {
      asset: (share) => `O preço costuma terminar dentro desta faixa ${share}.`,
      exchange_rate: (share) => `A cotação costuma terminar dentro desta faixa ${share}.`,
    },
    missing: {
      asset: (minimum, lookback) =>
        `Ainda não dá para calcular: são necessárias pelo menos ${String(minimum)} variações diárias nas últimas ${String(lookback)} sessões, e um preço que tenha se mexido.`,
      exchange_rate: (minimum, lookback) =>
        `Ainda não dá para calcular: são necessárias pelo menos ${String(minimum)} variações diárias nas últimas ${String(lookback)} cotações, e uma cotação que tenha se mexido.`,
    },
    options: {
      title: "O que as opções esperam",
      higher: {
        expects: (implied, recent) =>
          `As opções esperam que o preço oscile mais do que vem oscilando: volatilidade implícita de ${implied} ao ano, contra ${recent} de volatilidade recente.`,
        followed:
          "Quando isso aconteceu, em 70% das vezes o preço depois oscilou mais do que vinha oscilando.",
      },
      similar: {
        expects: (implied, recent) =>
          `As opções esperam que o preço continue oscilando mais ou menos como vem oscilando: volatilidade implícita de ${implied} ao ano, contra ${recent} de volatilidade recente.`,
        followed:
          "Quando isso aconteceu, em 42% das vezes o preço depois oscilou mais do que vinha oscilando.",
      },
      lower: {
        expects: (implied, recent) =>
          `As opções esperam que o preço oscile menos do que vem oscilando: volatilidade implícita de ${implied} ao ano, contra ${recent} de volatilidade recente.`,
        followed:
          "Quando isso aconteceu, só em 19% das vezes o preço depois oscilou mais do que vinha oscilando.",
      },
      range: (sessions) => `Em ${String(sessions)} sessões, pelas opções`,
      measured: "Medido em 20 ativos, de 2018 a 2026.",
      notAPrice: "Esta comparação não diz se as opções estão caras ou baratas.",
      session: (date) => `As duas volatilidades desta comparação são de ${date}.`,
      none: "Ainda não dá para comparar com o que as opções esperam: falta uma volatilidade implícita recente deste ativo, ou histórico de preço para ela.",
    },
    record: {
      title: "O que isso já mostrou",
      horizon: "Prazo",
      caveat: "Mostra o que já aconteceu, não o que vai acontecer.",
      narrow: "Faixa estreita",
      wide: "Faixa larga",
      period: {
        asset: (name, from, to) =>
          `Com que frequência ${name} terminou dentro da faixa, de ${from} a ${to}`,
        exchange_rate: (name, from, to) =>
          `Com que frequência a cotação de ${name} terminou dentro da faixa, de ${from} a ${to}`,
      },
      tooFew: {
        asset: "poucas sessões para medir",
        exchange_rate: "poucas cotações para medir",
      },
      none: {
        asset: "Ainda não há sessões suficientes para medir o que essa faixa já mostrou.",
        exchange_rate: "Ainda não há cotações suficientes para medir o que essa faixa já mostrou.",
      },
      study: [
        "Nos 99 ativos mais negociados da B3 a cada ano, desde 2017, o preço ficou dentro da faixa estreita em 67% a 71% das vezes e da larga em 93% a 94%.",
        "A diferença de um ativo para outro costuma ser só acaso.",
      ],
    },
    how: {
      title: "Como se calcula",
      volatility: {
        asset: (changes, decay) =>
          `O quanto o preço vem se mexendo sai das últimas ${String(changes)} variações diárias, com mais peso nas mais novas (RiskMetrics, ${decay}).`,
        exchange_rate: (changes, decay) =>
          `O quanto a cotação vem se mexendo sai das últimas ${String(changes)} variações diárias, com mais peso nas mais novas (RiskMetrics, ${decay}).`,
      },
      widths: {
        asset: (narrow, wide) =>
          `A faixa estreita é de ${String(narrow)} desvio padrão e a larga, de ${String(wide)}. As duas ficam mais largas com o prazo, na proporção da raiz quadrada do número de sessões.`,
        exchange_rate: (narrow, wide) =>
          `A faixa estreita é de ${String(narrow)} desvio padrão e a larga, de ${String(wide)}. As duas ficam mais largas com o prazo, na proporção da raiz quadrada do número de cotações.`,
      },
      dividends: "A queda do preço na data-ex de dividendos ou JCP também conta como movimento.",
      listed: (first, last) => `${first} ou ${last}`,
      record: {
        asset: (horizons, windows) =>
          `Para cada sessão passada, vemos se o preço, ${horizons} sessões depois, terminou dentro da faixa calculada naquele dia. Com menos de ${String(windows)} períodos que não se sobrepõem, não mostramos número.`,
        exchange_rate: (horizons, windows) =>
          `Para cada cotação passada, vemos se a cotação, ${horizons} cotações depois, terminou dentro da faixa calculada naquele dia. Com menos de ${String(windows)} períodos que não se sobrepõem, não mostramos número.`,
      },
    },
  },
  corporateActionPanel: {
    title: "Fatores de evento corporativo",
    subtitle:
      "Digite aqui o desdobramento, grupamento ou bonificação que faltar na lista, a partir do aviso público da empresa. Para corrigir um lançamento errado, informe o mesmo ticker e a mesma data-ex de novo; 1 para 1 cancela o lançamento.",
    tickerLabel: "Ticker",
    exDateLabel: "Data-ex",
    sharesBeforeLabel: "De N ações",
    sharesAfterLabel: "para M ações",
    submit: "Salvar fator",
    saving: "Salvando…",
    forbidden: "Você não tem permissão para fazer isso.",
    invalidInput: "Confira o ticker, a data-ex e as quantidades de ações.",
    invalidQuantity: "Quantidade inválida. Use um número inteiro, como 1000 ou 1.000.",
    notATradingSession: "Essa data-ex não é um pregão no calendário (a partir de 2024).",
    unknownTicker: "Ainda não há candle registrado para esse ticker.",
    unexpectedError: "Algo deu errado; tente de novo.",
    saved: (ratio: string, factor: string) => `${ratio} salvo: fator ${factor}.`,
    listTitle: "Fatores registrados",
    listEmpty: "Nenhum fator registrado ainda.",
    ratio: (sharesBefore: number, sharesAfter: number) =>
      `${String(sharesBefore)} para ${String(sharesAfter)}`,
    factorColumn: "Fator",
    recordedAtColumn: "Registrado em",
  },
  companyStatements: {
    attribution:
      "Demonstrações financeiras (DFP e ITR) entregues à CVM. Fonte: dados abertos da CVM (ODbL).",
  },
  companyFilings: {
    more: (count) => `Ver mais ${String(count)}`,
    title: "Eventos recentes",
    subtitle:
      "Fatos relevantes, comunicados, avisos aos acionistas e assembleias entregues à CVM. Fonte: dados abertos da CVM (ODbL).",
    deliveredUntilToday: "Dados da CVM até hoje.",
    deliveredUntilYesterday: "Dados da CVM até ontem.",
    deliveredUntil: (date: string) => `Dados da CVM até ${date}.`,
    deliveredOn: "Entrega",
    categoryColumn: "Tipo",
    subject: "Assunto",
    category: {
      material_fact: "Fato relevante",
      market_notice: "Comunicado ao mercado",
      shareholder_notice: "Aviso aos acionistas",
      shareholder_meeting: "Assembleia",
    },
    openDocument: (subject: string) => `${subject} (abre o documento no site da CVM)`,
    notLoaded:
      "Os documentos da CVM ainda não foram carregados; eles chegam na atualização noturna.",
    notACompany:
      "A CVM não associa este código a uma companhia aberta. ETFs, fundos imobiliários e BDRs não entregam esses documentos.",
    empty: "Nenhum documento recente entregue à CVM.",
  },
} satisfies typeof en;

export const marketDataStrings = { en, ptBR } as const;

export const t = marketDataStrings.ptBR;
