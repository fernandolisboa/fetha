import { formatQuantity } from "@/lib/format/quantity";

const en = {
  tabs: { positions: "Positions and operations", target: "Target portfolio" },
  chip: { noRiskProfile: "no risk profile" },
  builder: {
    overline: "New operation",
    title: "Operation builder",
    structure: "Structure",
    underlying: "Underlying",
    underlyingPlaceholder: "e.g. PETR4",
    price: "Price",
    pricing: "Pricing…",
    priceError: "Could not price this operation with the current data.",
    invalidQuantity: "Invalid quantity. Use a whole number, such as 1000 or 1.000.",
    save: "Save operation",
    saving: "Saving…",
    saved: "Operation saved.",
    saveError: "Could not save this operation.",
    saveUnconfirmed:
      "Could not confirm the operation was saved. Check your portfolio before trying again.",
    chain: {
      loading: (underlying: string) => `Loading ${underlying} series…`,
      error: (underlying: string) => `Could not load ${underlying} series.`,
      retry: "Try again",
      rateLimited: "Too many series loads in a row. Wait a few seconds and try again.",
      empty: (underlying: string) => `No option series found for ${underlying}.`,
    },
    saveErrorNoMarketPrice:
      "One or more legs no longer have a market price; re-price before saving again.",
    notes: {
      no_market_price: "No market price for one or more legs; using the fair value estimate.",
      risk_free_rate_defaulted: "No CDI rate found; a default risk-free rate was used.",
      dividend_yield_defaulted:
        "No dividend yield: B3 lowers option strikes by each cash distribution, so dividends do not change these prices.",
      iv_not_converged: "Implied volatility did not converge for one or more legs.",
      stale_price: "The market price used is from a previous session.",
    },
    legsTable: {
      title: "Legs",
      side: "Side",
      quantity: "Quantity",
      instrument: "Instrument",
      type: "Type",
      strike: "Strike",
      expiry: "Expiry",
      price: "Price",
      delta: "Delta",
      iv: "IV",
      buy: "Buy",
      sell: "Sell",
      call: "Call",
      put: "Put",
      stock: "Stock",
      pickInstrument: "Pick an instrument",
      stale: "stale",
      noTrades: "no trades",
      tradedAtStrike: (strike: string) => `traded at strike ${strike}`,
    },
    seriesPicker: {
      search: "Search by series or strike",
      searchLabel: "Search series",
      minStrike: "Strike from",
      maxStrike: "Strike to",
      invalidStrike: "Use digits and a comma, e.g. 9,50",
      expiry: "Expiry",
      allExpiries: "All",
      clearsOtherLegs: "Picking a series in another expiry clears the other legs",
      includeUntraded: (count: number) => `Show series with no trades (${String(count)})`,
      columns: {
        series: "Series",
        strike: "Strike",
        distance: "Distance",
        moneyness: "Moneyness",
        lastPrice: "Last price",
        lastSession: "Last trade",
        trades: "Trades",
      },
      moneyness: { in: "in the money", at: "at the money", out: "out of the money" },
      trades: (count: number) => `${String(count)} ${count === 1 ? "trade" : "trades"}`,
      spot: (underlying: string, price: string, session: string) =>
        `${underlying} closed at ${price} on ${session}. Distance is how far the strike sits above (+) or below (−) that price.`,
      noSpot:
        "No recent close for the underlying on the scale of today's strikes (none yet, an ingestion gap, or one from before a corporate action), so distance and moneyness are not shown.",
      shown: (shown: number, total: number) => `${String(shown)} of ${String(total)} series`,
      empty: "No series match these filters.",
      expiryGroup: (expiry: string) => `Expiry ${expiry}`,
      emptyChain: "Type an underlying to load its series.",
    },
    statBlocks: {
      title: "Result",
      netPremium: "Net premium",
      maxLoss: "Max loss",
      maxGain: "Max gain",
      breakEvens: "Break-evens",
      unbounded: "Unbounded",
      unboundedLoss: "Unbounded",
    },
    greeksPanel: {
      title: "Greeks",
      delta: "Delta",
      gamma: "Gamma",
      theta: "Theta",
      vega: "Vega",
      thetaUnit: "/ session",
      vegaUnit: "/ point",
    },
    riskNotice: {
      title: "Limit breach",
      recordAnyway: "Record anyway",
      limits: {
        maxLossPerOperation: "Max loss per operation",
        maxExposurePerOperation: "Max exposure per operation",
        maxOpenOperations: "Max open operations",
        maxPremiumBought: "Max option premium bought",
      },
    },
    payoffChart: {
      underlying: "Underlying price",
      pnl: "P&L at expiry",
      pnlWithToday: "P&L at expiry and today",
      maxGain: (value: string) => `Max gain ${value}`,
      maxLoss: (value: string) => `Max loss ${value}`,
      at: (price: string) => `Closing at ${price} on expiry`,
      today: "Today:",
      legend: {
        line: "P&L at expiry",
        today: "P&L today",
        breakEven: "Break-even",
      },
    },
  },
  dashboard: {
    title: "Positions and operations",
    openPayoffs: {
      title: "Open operations at expiry",
      subtitle: "The open position at expiry, against your average entry prices",
      cardLabel: (underlying: string, opened: string) => `${underlying}, opened on ${opened}`,
      opened: (date: string) => `opened on ${date}`,
      spot: (price: string) => `Last close ${price}`,
      maxGain: "Max gain",
      maxLoss: "Max loss",
      breakEvens: "Break-even",
      unbounded: "Unbounded",
      adjusted:
        "no chart, because a split, reverse split or bonus since the opening changed the strikes and quantities.",
      unpriced: "no chart, because the market data to price it is missing.",
    },
    markedAt: "marked at",
    importSpreadsheet: "Import B3 spreadsheet",
    importCashSpreadsheet: "Import proventos",
    recordFill: "Record fill",
    moreActions: "More actions",
    emptyState: {
      realTitle: "Your portfolio is empty",
      realSentence:
        "Record a fill or import the B3 spreadsheet to see positions, results and risk here.",
      paperHint: "A paper portfolio lets you train with no real money.",
      paperTitle: "No operations in this paper portfolio",
      paperSentence:
        "Record a fill or simulate in the past to see positions, results and risk here.",
      archivedTitle: "No operations in this paper portfolio",
      archivedSentence: "It is archived, so it takes no new fills.",
    },
    stats: {
      equity: "Equity",
      cash: "Cash",
      cashSub: "declared capital plus fills and distributions",
      cashSubPaper: "starting cash plus fills and distributions",
      unrealizedPnl: "Unrealized P&L",
      delta: "Delta",
      theta: "Theta",
      vega: "Vega",
    },
    equityUnknown: "Equity could not be calculated. What is known is the cash.",
    equityExcludes:
      "Equity does not include expired holdings still to be settled or series unknown to the reference data.",
    pendingFractions: (list: string) =>
      `Fractions left over from a split, reverse split or bonus are not in equity: ${list}. B3 sells them at auction: once the money arrives, import the Movimentação export.`,
    pendingFractionsPaper: (list: string) =>
      `Fractions left over from a split, reverse split or bonus are not in equity: ${list}. In a simulated portfolio, their value enters cash at the close of the first session with trades from the event date.`,
    equityNotAdjusted: (tickers: string) =>
      `Equity counts ${tickers} at the recorded quantity: a split, reverse split or bonus could not be applied.`,
    valuationNotes: {
      noRiskProfile: "No risk profile declared, so no limit was checked.",
      noMarketPrice: "Some positions have no market price; the figures may be incomplete.",
      noMarketPriceFor: (tickers: string) =>
        `No market price for ${tickers}; the figures may be incomplete.`,
      other: "The portfolio was marked with a caveat; check the figures.",
    },
    positions: {
      title: "Positions",
      instrument: "Instrument",
      type: "Type",
      quantity: "Quantity",
      averageCost: "Average cost",
      price: "Price",
      value: "Value",
      unrealizedPnl: "Unrealized P&L",
      stock: "Stock",
      call: "Call",
      put: "Put",
      option: "Option",
      fairValue: "fair value",
      noPrice: "no price",
      unknownSeries:
        "Series unknown to the reference data, not marked: group or settle it once the series is ingested.",
    },
    settlements: {
      title: "Pending settlement",
      subtitle: "Expired series; nothing settles until you confirm.",
      review: "Review settlement",
      expiredOn: "expired on",
      group: "Create operation",
      ungroupedHint: "Held outside any operation; create one to settle it.",
      ungroupedMayBelong: (underlying: string) =>
        `Held outside any operation. If it is the fill missing from the ${underlying} operation, add it in “Fills”.`,
      proposalError: "No settlement proposal: the expiry session's data is missing.",
      factorError:
        "No settlement proposal: a corporate-action factor on the underlying yields an invalid quantity.",
      dialogTitle: "Settlement of",
      underlyingClose: "Underlying close at expiry",
      leg: "Leg",
      strike: "Strike",
      intrinsic: "Intrinsic",
      cashSettlement: "Cash settlement",
      outcome: "Outcome",
      price: "Price",
      stockPrice: "Stock fill price",
      costs: "Costs",
      costsHint: "Enter the costs of each exercised or assigned leg; type 0 if there were none.",
      paperCostsHint: "Blank costs follow the default cost model.",
      costsRequired: "The costs of one or more legs are missing. If there were none, type 0.",
      confirm: "Confirm settlement",
      missingFillHint: {
        before:
          "Is a fill missing? Record it and, before confirming, use “Add to operation” in “Fills”, on the ",
        link: "Portfolio",
        after: " page.",
      },
      stale:
        "The operation changed since the proposal. Close this window to see how it stands now.",
      outcomes: {
        exercised: "Exercised",
        assigned: "Assigned",
        expired_worthless: "Expired worthless",
        kept: "Kept",
      },
    },
    operations: {
      title: "Operations",
      empty: "Group fills into an operation to track it as one structure.",
      underlying: "Underlying",
      status: "Status",
      expiry: "Expiry",
      legs: "Open legs",
      unrealizedPnl: "Unrealized P&L",
      opened: "Opened",
      statuses: {
        open: "open",
        closed: "closed",
        expired: "expired",
        notAdjusted: "not adjusted",
      },
      pendingSettlement: "settlement pending",
      ungroup: "Ungroup",
      closedButStillOpen:
        "A corporate action recorded after the close changed this operation's quantities: by the recorded fills, a position is still open.",
      corporateActionNotNormalized:
        "A split, reverse split or bonus affects this underlying but could not be applied; figures below are shown as recorded.",
      corporateActionClosedByFills:
        "By the recorded fills this operation is closed: a corporate action recorded later changed its quantities. Open “Correct fills” and confirm to close it.",
      corporateActionDissolved:
        "A corporate action left less than one unit of each leg of this operation, so there is nothing left to value.",
    },
    fills: {
      title: "Fills",
      empty: "No fills yet. Import the B3 spreadsheet or record one by hand.",
      date: "Date",
      side: "Side",
      instrument: "Instrument",
      quantity: "Quantity",
      price: "Price",
      costs: "Costs",
      source: "Source",
      operation: "Operation",
      buy: "Buy",
      sell: "Sell",
      sources: {
        manual: "manual",
        b3_import: "B3",
        settlement: "settlement",
        paper: "simulated",
        paper_backdated: "backdated",
      },
      select: "Select fill",
      actions: "Actions",
      groupNew: "Group into new operation",
      addTo: "Add to operation",
      pickOperation: "Pick an open operation",
      delete: "Delete",
      deleteTitle: "Delete this fill?",
      deleteDescription: (side: string, quantity: string, ticker: string, date: string) =>
        `${side} of ${quantity} ${ticker} on ${date}. This cannot be undone.`,
      cancel: "Cancel",
      confirmDelete: "Delete fill",
      selected: (count: number) => `${String(count)} selected`,
      costsUnknown: "costs not informed",
      unassigned: "—",
    },
    distributions: {
      title: "Distributions",
      empty: "No dividend, JCP or FII income credited to this portfolio yet.",
      month: "Month",
      instrument: "Instrument",
      kind: "Kind",
      amount: "Amount",
      kinds: {
        dividend: "Dividend",
        jcp: "JCP",
        income: "FII income",
        fraction: "Fraction auction",
      },
      paperFractionNote:
        "Fraction amounts use the close of the first session with trades from the event date, not B3's auction price.",
    },
    importDialog: {
      title: "Import B3 spreadsheet",
      description:
        "The Negotiation export (.xlsx) from B3's investor area. What was already imported does not come in again, and Fetha asks first when a row looks like a fill you recorded by hand.",
      file: "Spreadsheet",
      submit: "Import",
      result: (inserted: number, already: number) =>
        `${String(inserted)} ${inserted === 1 ? "fill" : "fills"} imported, ${String(already)} already imported.`,
      skipped: (exercise: number, unsupported: number, indexStockLeg: number) => {
        const parts = [
          exercise === 1
            ? "1 exercise row (confirm it as a settlement)"
            : exercise > 1 && `${String(exercise)} exercise rows (confirm them as settlements)`,
          unsupported === 1
            ? "1 row from another market"
            : unsupported > 1 && `${String(unsupported)} rows from other markets`,
          indexStockLeg > 0 &&
            `${String(indexStockLeg)} market-index ${indexStockLeg === 1 ? "row" : "rows"} (a market index has no shares to hold)`,
        ].filter(Boolean);
        return `Skipped: ${parts.join(", ")}.`;
      },
      reviewTitle: (count: number) =>
        count === 1
          ? "1 fill in the file looks like one already in the portfolio"
          : `${String(count)} fills in the file look like ones already in the portfolio`,
      reviewDescription: (count: number): string =>
        count === 1
          ? "It was recorded by hand. Nothing has been imported yet."
          : "They were recorded by hand. Nothing has been imported yet.",
      reviewHelp:
        "Leave it checked if it is the same one: only the one already in the portfolio stays, with its costs and operation. Uncheck it if they are two: both stay.",
      reviewChanged: "The portfolio changed and the list was updated.",
      sameFill: "Same fill",
      sameFillOf: (position: number, ticker: string, date: string) =>
        `Same fill, item ${String(position)}: ${ticker} on ${date}`,
      inPortfolio: "In the portfolio",
      inFile: "In the spreadsheet",
      at: "at",
      costs: "costs",
      priceDiffers: "The price is different.",
      done: "Done",
      back: "Back",
      matched: (count: number) =>
        count === 1
          ? "1 row confirmed as a fill already recorded by hand."
          : `${String(count)} rows confirmed as fills already recorded by hand.`,
      deletedTitle: (count: number) =>
        count === 1
          ? "1 row of a fill you deleted was left out"
          : `${String(count)} rows of fills you deleted were left out`,
      restore: "Import the checked ones",
    },
    importCashDialog: {
      title: "Import proventos",
      description:
        "The Movimentação export (.xlsx) from B3's investor area: dividends, JCP, FII income and fraction auctions credited to your account. Re-importing the same file adds nothing twice.",
      file: "Spreadsheet",
      submit: "Import",
      result: (inserted: number, already: number) =>
        `${String(inserted)} entries imported, ${String(already)} already imported.`,
      skipped: (debit: number, unsupported: number) =>
        `Skipped: ${String(debit)} debit rows, ${String(unsupported)} rows that are not dividends, JCP, FII income or fraction auctions.`,
      errors: {
        no_file: "Pick a spreadsheet to import.",
        too_large: "The file is larger than 1 MB; export a shorter period.",
        not_xlsx: "This file is not an .xlsx workbook.",
        missing_columns: "The spreadsheet does not have the Movimentação export's columns.",
        invalid_row: (row: number) => `Row ${String(row)} could not be read; nothing was imported.`,
        rate_limited: "Too many changes in a short time. Try again in a moment.",
      },
    },
    recordRepeats: {
      title: (count: number) =>
        count === 1
          ? "1 fill seems to have come in the B3 spreadsheet already"
          : `${String(count)} fills seem to have come in the B3 spreadsheet already`,
      description: "Nothing has been recorded yet.",
      helpOperation:
        "Leave it checked if it is the same one: only one is kept, with the price, costs and operation you are recording. Uncheck if they are two: both are kept.",
      helpTyped:
        "Leave it checked if it is the same one: only one is kept, with the price and costs you typed. Uncheck if they are two: both are kept.",
      helpGrouped:
        "Leave it checked if it is the same one. Uncheck if they are two: both are kept.",
      stored: "In the portfolio, from B3",
      incoming: "What you are recording",
      noteLead: "It is already in the",
      noteOperation: (underlying: string, date: string) => `${underlying} operation of ${date}`,
      noteStays:
        " and stays there, unchanged: what you typed here will not be recorded. To add the costs, correct the operation.",
      noteTakeOut: ". To use it here, take it out of there first. If they are two, uncheck.",
      gone: "The portfolio changed and there is no similar fill anymore. Nothing was recorded: check and send again.",
    },
    recordDialog: {
      title: "Record fill",
      instrument: "Instrument",
      side: "Side",
      quantity: "Quantity",
      price: "Price",
      date: "Date",
      costs: "Costs (R$)",
      costsHint: "Enter the costs; type 0 if there were none.",
      costsRequired: "The costs of this fill are missing. If there were none, type 0.",
      submit: "Record fill",
    },
    errors: {
      no_file: "Pick a spreadsheet to import.",
      too_large: "The file is larger than 1 MB; export a shorter period.",
      not_xlsx: "This file is not an .xlsx workbook.",
      missing_columns: "The spreadsheet does not have the Negotiation export's columns.",
      invalid_row: (row: number) => `Row ${String(row)} could not be read; nothing was imported.`,
      invalid_input: "Check the values and try again.",
      invalid_quantity: "Invalid quantity. Use a whole number, such as 1000 or 1.000.",
      unknown_instrument: "Instrument not found in the reference data.",
      not_found: "It is no longer available; refresh the page.",
      conflict: "The operation changed since the proposal; review it again.",
      has_decisions: "This operation has decisions in the journal, so it stays grouped.",
      corporate_action:
        "A split, reverse split or bonus changed this operation's quantities, and the roll cannot close it. Record the orders in “Record fill”, with the quantities you traded. Then add the closing ones to this operation and group the opening ones into a new one. If a position is still left in this one, confirm the remainder as “Expired worthless” at expiry.",
      fills_unavailable: "One of these fills already belongs to an operation.",
      repeat_in_operation:
        "One of these fills is already in another operation. Take it out of there first, or uncheck it if they are two.",
      operation_unavailable: "That operation is no longer open.",
      unknown_series: "An option series is unknown to the reference data.",
      mixed_underlyings: "The selected fills span more than one underlying.",
      mixed_expiries: "The selected options have different expiries.",
      mixed_backdated:
        "Backdated fills can only join an operation that is already a backdated study.",
      empty: "Pick at least one fill.",
      no_proposal: "There is no settlement to confirm for this operation.",
      invalid_choice: "Pick an allowed outcome for every leg.",
      rate_limited: "Too many changes in a short time. Try again in a moment.",
      not_a_session: "That date is not a trading session that has already opened.",
      index_stock_leg: "A market index cannot be the underlying of a stock leg.",
      unavailable: "Something went wrong; try again.",
      no_option_legs: "This operation has no option leg to roll.",
      no_expiry: "This operation has no expiry to roll against.",
      no_data: "Missing market data for this underlying's latest close.",
      no_next_expiry: (ticker: string) => `No later monthly expiry found for ${ticker}.`,
      no_traded_series: (ticker: string) =>
        `No traded series at the next monthly expiry for ${ticker}.`,
      duplicate_ticker: (ticker: string) =>
        `Rolling would put two legs on the same series (${ticker}).`,
      strike_width_changed: "Rolling would change the strike width between the legs.",
      unpriceable: "Could not price the roll with the current data.",
      costs_required: "The costs of one or more orders are missing. If there were none, type 0.",
      unpriced: "No reference close to start from for this instrument.",
      not_paper_session:
        "A simulated portfolio only takes fills on today's session once it has opened, otherwise on the latest closed session. Refresh the page and try again.",
      cap_reached: "You already have 10 active simulated portfolios; archive or delete one first.",
      no_session: "No closed trading session yet to take a reference close from.",
      price_required:
        "Type the price: there is no current close for this instrument to stand for it.",
    },
  },
  roll: {
    action: "Roll",
    dialog: {
      title: "Roll",
      subtitle: (underlying: string) => `Close and reopen the option legs of ${underlying}`,
      toClose: "Orders to close",
      toOpen: "Orders to open",
      netCredit: "Net credit",
      netDebit: "Net debit",
      netBeforeCosts: "Before costs",
      session: "Execution date",
      price: "Price",
      costs: "Costs (R$)",
      costsHint: "Enter the costs of each order; type 0 if there were none.",
      paperCostsHint: "Blank costs follow the default cost model.",
      confirm: "Record roll",
      building: "Building the roll proposal…",
      recorded: "Roll recorded.",
      stale: (session: string) => `Price as of ${session}, may be out of date`,
    },
    agenda: {
      title: "Roll agenda",
      subtitle: "Open option operations with a decision coming up",
      empty: "Nothing needs a decision in the next sessions.",
      sessionsToExpiry: (count: number) =>
        count === 0
          ? "expires today"
          : count === 1
            ? "expires in 1 session"
            : `expires in ${String(count)} sessions`,
      actions: {
        roll: "Roll",
        let_expire: "Let it expire",
        watch: "Watch",
        close_early_assignment_risk: "Close now — assignment risk",
      },
    },
    chain: {
      title: "Roll history",
      empty: "This operation was never rolled.",
      month: "Month",
      net: "Net credit/debit",
      runningTotal: "Running total",
      download: "Download CSV",
      open: "Open",
    },
  },
  portfolios: {
    switcherLabel: "Portfolio",
    real: "Real",
    paperMarker: "Simulated",
    paperNotice:
      "Simulated portfolio: its fills never reach the real portfolio, and its decisions stay out of your track record.",
    archivedGroup: "Archived",
    startingCash: "Starting cash",
    create: "New simulated portfolio",
    createTitle: "New simulated portfolio",
    createDescription:
      "A ledger of its own for trying an idea out: same fills, operations and settlement as the real one, marked against the same closes.",
    name: "Name",
    namePlaceholder: "e.g. Covered calls on banks",
    startingCashHint: "In reais. The risk profile's limits apply as fractions of this amount.",
    submitCreate: "Create",
    rename: "Rename",
    renameTitle: "Rename simulated portfolio",
    submitRename: "Save name",
    archive: "Archive",
    restore: "Restore",
    delete: "Delete",
    deleteTitle: (name: string) => `Delete ${name}?`,
    deleteDescription:
      "Every fill, operation and journal decision of this simulated portfolio goes too. This cannot be undone; archive it instead to keep it.",
    confirmDelete: "Delete for good",
    cancel: "Cancel",
    settleAll: "Confirm all",
    settleAllResult: (settled: number, failed: number) =>
      failed === 0
        ? `${String(settled)} settlements confirmed.`
        : `${String(settled)} settlements confirmed; ${String(failed)} need review one by one.`,
    paperFillHint:
      "Blank price and costs take the latest closed session's reference close and the default cost model.",
    referenceClose: (price: string, session: string) => `Reference close ${price} on ${session}`,
    estimatedCosts: (costs: string) => `estimated costs ${costs}`,
    priceRequiredHint:
      "No current close to stand for the price (today's session has opened, or the series did not trade at the latest close): type the price you would trade at; blank costs still come from the default cost model.",
    lastClose: (price: string, session: string) => `Last close ${price} on ${session}`,
    simulate: {
      action: "Simulate",
      title: "Simulate this operation",
      pricesRequired:
        "Type each leg's price: today's session has opened, or a leg did not trade at the latest close, so there is no current close to stand for it.",
      legPrice: (side: "buy" | "sell", quantity: number, ticker: string) =>
        `${side === "buy" ? "Buy" : "Sell"} ${formatQuantity(quantity)} ${ticker}: price`,
      description:
        "Records every leg as a simulated fill at the latest closed session's reference close (once today's session has opened, at the price you type), with the default cost model's costs, grouped into one operation.",
      target: "Simulated portfolio",
      newTarget: "New simulated portfolio",
      submit: "Simulate",
      done: "Simulated.",
      open: "Open the portfolio",
      errors: {
        invalid_input: "Check the name and the starting cash.",
        not_found: "That simulated portfolio is no longer available.",
        cap_reached:
          "You already have 10 active simulated portfolios; archive or delete one first.",
        no_session: "No closed trading session yet to take a reference close from.",
        unpriced: "One of the legs has no reference close to start from.",
        rate_limited: "Too many simulations in a short time. Try again in a moment.",
        other: "Could not record this simulation with the current data.",
      },
    },
  },
  backdated: {
    action: "Simulate in the past",
    builderAction: "Simulate from…",
    title: "Backdated simulation",
    builderTitle: "Simulate from a past session",
    description:
      "Books the trade at a past session's reference close, with the default cost model's costs. Without an exit session, the operation stays open through today.",
    builderDescription:
      "Books this structure's legs at a past session's reference prices, with the default cost model's costs. Without an exit session, the operation stays open through today.",
    asset: "Asset",
    assetPlaceholder: "Pick a ticker or series",
    assetSearch: "Ticker or series",
    searching: "Searching…",
    searchEmpty: "Nothing found.",
    searchError: "The search failed. Try again.",
    searchRateLimited: "Too many searches. Wait a moment.",
    stocks: "Assets",
    options: "Options",
    side: "Side",
    buy: "Buy",
    sell: "Sell",
    quantity: "Quantity",
    entry: "Entry session",
    exit: "Exit session",
    exitHint: "Optional. Empty keeps the operation open.",
    range: (first: string, last: string) => `From ${first} to ${last}.`,
    legs: "Legs",
    submit: "Simulate",
    done: "Backdated simulation recorded.",
    entryPrice: "Entry",
    exitPrice: "Exit",
    atClose: "at the close",
    atFairValue: "no trade that day; priced at fair value",
    open: "Open the portfolio",
    errors: {
      invalid_quantity: "Invalid quantity. Use a whole number, such as 1000 or 1.000.",
      invalid_input:
        "Check the asset, the quantity, the dates and, for a new portfolio, the name and starting cash.",
      not_found: "That simulated portfolio is no longer available.",
      cap_reached: "You already have 10 active simulated portfolios; archive or delete one first.",
      rate_limited: "Too many simulations in a short time. Try again in a moment.",
      no_session: "No closed trading session in the reference data yet.",
      before_history: "There is no market data before the first session; pick a later date.",
      not_a_session: "That date was not a trading session. Pick a B3 business day.",
      not_in_past:
        "The date must be before today's session. To trade from today on, record a fill in the simulated portfolio.",
      exit_not_after_entry: "The exit must come after the entry.",
      exit_after_expiry: "The exit falls after the option's expiry; pick a date up to the expiry.",
      unpriced:
        "One of the legs has no reference price on that date, neither a close nor a fair value.",
      unknown_instrument: "This asset is not in the reference data on that date.",
      mixed_underlyings: "Every leg must share the same underlying.",
      mixed_expiries: "Every option leg must share the same expiry.",
      fractional_exit:
        "A corporate action between entry and exit would leave one of the legs with less than one unit to sell; adjust the quantity.",
      index_stock_leg: "A market index cannot be traded as a stock leg.",
      other: "Could not record this simulation with the current data.",
    },
  },
  equityCurve: {
    title: "Equity curve",
    subtitle: "Per session, marked with the data as they stood at each close.",
    equity: "Equity",
    cdi: "CDI",
    ibov: "Ibovespa",
    drawdown: "Drawdown",
    cash: "Cash",
    pnl: "P&L",
    maxDrawdown: "Max drawdown",
    asOf: (date: string) => `on ${date}`,
    sessions: (count: number) => `${String(count)} ${count === 1 ? "session" : "sessions"}`,
    missing: {
      cdi: "CDI is left out: no rate on record for part of the period.",
      ibov: "Ibovespa is left out: no close on record for the first session.",
    },
    splitWarning: "Possible split with no factor on record",
    pendingSettlement: (date: string) =>
      `Settlement pending since ${date}: confirm it on the Carteira. Until then the expired option is out of the curve.`,
    splitWarningItem: (ticker: string, date: string) => `${ticker} on ${date}`,
    empty: "The curve appears once the portfolio has a fill on a closed session.",
    chartLabel: "Equity curve with CDI and Ibovespa",
    drawdownLabel: "Drawdown from the running peak",
    retry: "Try again",
    errors: {
      unpriced: (date: string) =>
        `Could not mark the portfolio on ${date}: a position has no reference price.`,
      unavailable: "The market data for this curve is not available right now.",
      too_large:
        "This portfolio spans more than 20 assets, too many for one curve. Split it across simulated portfolios.",
      rate_limited: "Too many curve requests in a short time. Try again in a moment.",
      not_found: "This simulated portfolio is no longer available.",
      other: "Could not load the equity curve.",
    },
  },
  retroactive: "Backdated",
  correction: {
    reopen: "Reopen",
    correct: "Correct fills",
    reopenTitle: "Reopen operation",
    correctTitle: "Correct fills",
    description: "Change what was recorded wrong. Nothing is saved until you confirm.",
    fillLabel: (field: string, ticker: string, date: string, position: number) =>
      `${field} ${ticker} ${date}, fill ${String(position)}`,
    takeOut: "Take out of the operation",
    willBeUndone: "will be undone",
    check: "Check changes",
    changes: "What will change",
    edited: "Corrected fills",
    status: "Status",
    result: "Realized result",
    cash: "Cash change",
    settlementUndone: "The settlement is undone and must be confirmed again.",
    takenOut: "Fills taken out go back to the list, without an operation.",
    rollSource: "This operation was closed by a roll: the next operation does not change.",
    importedEdited:
      "You changed an imported fill. Importing the same file again does not bring the old value back.",
    scores:
      "If decisions on this operation already have a score, it is recalculated on the next nightly run.",
    positionLeft: "Position left open:",
    back: "Back",
    confirmReopenAndCorrect: "Reopen and correct",
    confirmReopen: "Reopen",
    confirmCorrect: "Correct",
    errors: {
      conflict: "The operation changed; check again.",
      no_changes: "Nothing would change: edit a fill first.",
      roll_source_open:
        "With these quantities the operation closed by the roll would hold a position again. Make buys and sells cancel out.",
      empty: "The operation has to keep at least one fill.",
    },
  },
  operationPage: {
    opened: (date: string) => `opened on ${date}`,
    expires: (date: string) => `expires on ${date}`,
    expiry: (date: string) => `expiry ${date}`,
    sessionsLeft: (count: number) =>
      count === 0 ? "today" : count === 1 ? "1 session" : `${String(count)} sessions`,
    closed: (date: string) => `closed on ${date}`,
    legs: "Legs",
    columns: {
      side: "Side",
      quantity: "Quantity",
      instrument: "Instrument",
      type: "Type",
      strike: "Strike",
      expiry: "Expiry",
      entryPrice: "Entry price",
      price: "Current price",
      delta: "Delta",
      impliedVolatility: "IV",
    },
    adjustedEntry:
      "A split, reverse split or bonus changed this operation: quantities and entry prices are shown as of today.",
    payoff: "At expiry",
    result: "Result",
    unrealized: "Unrealized result",
    realized: "Realized result",
    realizedNote: "Fills and costs only; distributions and income tax are not included.",
    sharesRemain:
      "Shares from this operation remain, and its result depends on their sale, which is not part of it.",
    greeks: "Greeks",
  },
  list: {
    title: "Contemplated operations",
    newOperation: "New operation",
    empty: "No contemplated operations yet.",
    hide: "Remove from list",
    hideNamed: (underlying: string) => `Remove from list: ${underlying}`,
    hideTitle: (underlying: string) => `Remove ${underlying} from the list?`,
    hideDescription:
      "Decisions already in the journal stay, and an operation you have already executed is not affected.",
    hideConfirm: "Remove",
    hideCancel: "Cancel",
    columns: {
      underlying: "Underlying",
      date: "Date",
      netPremium: "Net premium",
      maxLoss: "Max loss",
      breach: "Breach",
      actions: "Actions",
    },
  },
  riskProfileForm: {
    overline: "Risk profile",
    title: "Declared capital and limits",
    subtitle: "Fetha never reads your balance from a bank or broker; you declare it here.",
    declaredCapital: "Declared capital",
    maxLossPerOperation: "Max loss per operation",
    maxExposurePerOperation: "Max exposure per operation",
    maxOpenOperations: "Max open operations",
    maxPremiumBought: "Max option premium bought",
    asPercentOfCapital: "% of declared capital",
    submit: "Save risk profile",
    saved: "Risk profile saved.",
    errors: {
      invalid: "Check the values: capital must be positive and limits between 0 and 100%.",
      invalidCapital: "Invalid capital. Use a value such as 50.000,00.",
      rate_limited: "Too many saves in a row. Wait a minute and try again.",
      unavailable: "Could not save now. Try again.",
    },
  },
};

const ptBR = {
  tabs: { positions: "Posições e operações", target: "Carteira-alvo" },
  chip: { noRiskProfile: "sem perfil de risco" },
  builder: {
    overline: "Nova operação",
    title: "Montador de operações",
    structure: "Estrutura",
    underlying: "Ativo-objeto",
    underlyingPlaceholder: "ex.: PETR4",
    price: "Precificar",
    pricing: "Precificando…",
    priceError: "Não foi possível precificar esta operação com os dados atuais.",
    invalidQuantity: "Quantidade inválida. Use um número inteiro, como 1000 ou 1.000.",
    save: "Salvar operação",
    saving: "Salvando…",
    saved: "Operação salva.",
    saveError: "Não foi possível salvar esta operação.",
    saveUnconfirmed:
      "Não deu para confirmar se a operação foi salva. Confira a carteira antes de tentar de novo.",
    chain: {
      loading: (underlying: string) => `Carregando séries de ${underlying}…`,
      error: (underlying: string) => `Não foi possível carregar as séries de ${underlying}.`,
      retry: "Tentar de novo",
      rateLimited: "Muitas consultas de séries seguidas. Espere alguns segundos e tente de novo.",
      empty: (underlying: string) => `Nenhuma série de opções encontrada para ${underlying}.`,
    },
    saveErrorNoMarketPrice:
      "Uma ou mais pernas perderam o preço de mercado; precifique novamente antes de salvar.",
    notes: {
      no_market_price:
        "Faltou preço de mercado para uma ou mais pernas; usando a estimativa de valor justo.",
      risk_free_rate_defaulted: "CDI não encontrado; foi usada uma taxa livre de risco padrão.",
      dividend_yield_defaulted:
        "Sem dividend yield: a B3 desconta cada provento do strike das opções, então os dividendos não mudam estes preços.",
      iv_not_converged: "A volatilidade implícita não convergiu para uma ou mais pernas.",
      stale_price: "O preço de mercado usado é de uma sessão anterior.",
    },
    legsTable: {
      title: "Pernas",
      side: "Lado",
      quantity: "Quantidade",
      instrument: "Instrumento",
      type: "Tipo",
      strike: "Strike",
      expiry: "Vencimento",
      price: "Preço",
      delta: "Delta",
      iv: "Vol. implícita",
      buy: "Compra",
      sell: "Venda",
      call: "Call",
      put: "Put",
      stock: "Ação",
      pickInstrument: "Escolha um instrumento",
      stale: "atrasado",
      noTrades: "sem negócios",
      tradedAtStrike: (strike: string) => `negociado no strike ${strike}`,
    },
    seriesPicker: {
      search: "Buscar por série ou strike",
      searchLabel: "Buscar série",
      minStrike: "Strike de",
      maxStrike: "Strike até",
      invalidStrike: "Use números com vírgula, como 9,50",
      expiry: "Vencimento",
      allExpiries: "Todos",
      clearsOtherLegs: "Escolher uma série de outro vencimento limpa as outras pernas",
      includeUntraded: (count: number) => `Mostrar séries sem negócios (${String(count)})`,
      columns: {
        series: "Série",
        strike: "Strike",
        distance: "Distância",
        moneyness: "Situação",
        lastPrice: "Último preço",
        lastSession: "Último negócio",
        trades: "Negócios",
      },
      moneyness: { in: "dentro do dinheiro", at: "no dinheiro", out: "fora do dinheiro" },
      trades: (count: number) => `${String(count)} ${count === 1 ? "negócio" : "negócios"}`,
      spot: (underlying: string, price: string, session: string) =>
        `${underlying} fechou a ${price} em ${session}. A distância mostra quanto o strike está acima (+) ou abaixo (−) desse preço.`,
      noSpot:
        "Não há um fechamento recente do ativo-objeto comparável aos strikes atuais (ainda não saiu, faltou carga ou é de antes de um evento corporativo), então distância e situação não aparecem.",
      shown: (shown: number, total: number) => `${String(shown)} de ${String(total)} séries`,
      empty: "Nenhuma série com esses filtros.",
      expiryGroup: (expiry: string) => `Vencimento ${expiry}`,
      emptyChain: "Digite um ativo-objeto para carregar as séries.",
    },
    statBlocks: {
      title: "Resultado",
      netPremium: "Prêmio líquido",
      maxLoss: "Perda máxima",
      maxGain: "Ganho máximo",
      breakEvens: "Pontos de equilíbrio",
      unbounded: "Ilimitado",
      unboundedLoss: "Ilimitada",
    },
    greeksPanel: {
      title: "Gregas",
      delta: "Delta",
      gamma: "Gama",
      theta: "Theta",
      vega: "Vega",
      thetaUnit: "/ sessão",
      vegaUnit: "/ ponto",
    },
    riskNotice: {
      title: "Limite excedido",
      recordAnyway: "Registrar mesmo assim",
      limits: {
        maxLossPerOperation: "Perda máxima por operação",
        maxExposurePerOperation: "Exposição máxima por operação",
        maxOpenOperations: "Máximo de operações abertas",
        maxPremiumBought: "Prêmio máximo comprado em opções",
      },
    },
    payoffChart: {
      underlying: "Preço do ativo-objeto",
      pnl: "Resultado no vencimento",
      pnlWithToday: "Resultado no vencimento e hoje",
      maxGain: (value: string) => `Ganho máx. ${value}`,
      maxLoss: (value: string) => `Perda máx. ${value}`,
      at: (price: string) => `Se fechar a ${price} no vencimento`,
      today: "Hoje:",
      legend: {
        line: "Resultado no vencimento",
        today: "Resultado hoje",
        breakEven: "Break-even",
      },
    },
  },
  dashboard: {
    title: "Posições e operações",
    openPayoffs: {
      title: "Operações abertas no vencimento",
      subtitle: "A posição aberta no vencimento, contra os seus preços médios de entrada",
      cardLabel: (underlying: string, opened: string) => `${underlying}, aberta em ${opened}`,
      opened: (date: string) => `aberta em ${date}`,
      spot: (price: string) => `Último fechamento ${price}`,
      maxGain: "Ganho máx.",
      maxLoss: "Perda máx.",
      breakEvens: "Break-even",
      unbounded: "Ilimitado",
      adjusted:
        "sem gráfico, porque um desdobramento, grupamento ou bonificação depois da abertura mudou strikes e quantidades.",
      unpriced: "sem gráfico, porque faltam dados de mercado para precificar.",
    },
    markedAt: "marcada em",
    importSpreadsheet: "Importar planilha da B3",
    importCashSpreadsheet: "Importar proventos",
    recordFill: "Registrar execução",
    moreActions: "Mais ações",
    emptyState: {
      realTitle: "Sua carteira está vazia",
      realSentence:
        "Registre uma execução ou importe a planilha da B3 para ver aqui posições, resultados e risco.",
      paperHint: "Na carteira simulada você treina sem dinheiro de verdade.",
      paperTitle: "Nenhuma operação nesta carteira simulada",
      paperSentence:
        "Registre uma execução ou simule no passado para ver aqui posições, resultados e risco.",
      archivedTitle: "Nenhuma operação nesta carteira simulada",
      archivedSentence: "Ela está arquivada e não recebe novas execuções.",
    },
    stats: {
      equity: "Patrimônio",
      cash: "Caixa",
      cashSub: "capital declarado mais execuções e proventos",
      cashSubPaper: "caixa inicial mais execuções e proventos",
      unrealizedPnl: "Resultado não realizado",
      delta: "Delta",
      theta: "Theta",
      vega: "Vega",
    },
    equityUnknown: "Não foi possível calcular o patrimônio. O que se sabe é o Caixa.",
    equityExcludes:
      "O patrimônio não inclui posições vencidas ainda não liquidadas nem séries fora dos dados de referência.",
    pendingFractions: (list: string) =>
      `Frações que sobraram de desdobramento, grupamento ou bonificação não entram no patrimônio: ${list}. A B3 as vende em leilão: quando o dinheiro cair, importe o extrato de Movimentação.`,
    pendingFractionsPaper: (list: string) =>
      `Frações que sobraram de desdobramento, grupamento ou bonificação não entram no patrimônio: ${list}. Numa carteira simulada, o valor entra no caixa pelo fechamento do primeiro pregão com negócios a partir da data do evento.`,
    equityNotAdjusted: (tickers: string) =>
      `O patrimônio conta ${tickers} pela quantidade registrada: um desdobramento, grupamento ou bonificação não pôde ser aplicado.`,
    valuationNotes: {
      noRiskProfile: "Sem perfil de risco declarado, nenhum limite foi conferido.",
      noMarketPrice:
        "Falta preço de mercado para parte da carteira; os valores podem estar incompletos.",
      noMarketPriceFor: (tickers: string) =>
        `Falta preço de mercado para ${tickers}; os valores podem estar incompletos.`,
      other: "A carteira foi calculada com uma ressalva; confira os valores.",
    },
    positions: {
      title: "Posições",
      instrument: "Ativo",
      type: "Tipo",
      quantity: "Quantidade",
      averageCost: "Custo médio",
      price: "Preço",
      value: "Valor",
      unrealizedPnl: "Resultado",
      stock: "Ação",
      call: "Call",
      put: "Put",
      option: "Opção",
      fairValue: "valor justo",
      noPrice: "sem preço",
      unknownSeries:
        "Série fora dos dados de referência, sem marcação: agrupe ou liquide depois que ela for ingerida.",
    },
    settlements: {
      title: "Liquidação pendente",
      subtitle: "Séries vencidas; nada é liquidado até você confirmar.",
      review: "Revisar liquidação",
      expiredOn: "venceu em",
      group: "Criar operação",
      ungroupedHint: "Fora de qualquer operação; crie uma para liquidar.",
      ungroupedMayBelong: (underlying: string) =>
        `Fora de qualquer operação. Se for a execução que falta na operação de ${underlying}, adicione-a em “Execuções”.`,
      proposalError: "Sem proposta de liquidação: faltam os dados do pregão de vencimento.",
      factorError:
        "Sem proposta de liquidação: o fator de um evento societário no ativo-objeto gera uma quantidade inválida.",
      dialogTitle: "Liquidação de",
      underlyingClose: "Fechamento do ativo-objeto no vencimento",
      leg: "Perna",
      strike: "Strike",
      intrinsic: "Intrínseco",
      cashSettlement: "Liquidação financeira",
      outcome: "Resultado",
      price: "Preço",
      stockPrice: "Preço da execução na ação",
      costs: "Custos",
      costsHint:
        "Informe os custos de cada perna exercida ou com exercício sofrido; se não houve, digite 0,00.",
      paperCostsHint: "Custos em branco seguem o modelo de custos padrão.",
      costsRequired: "Faltam os custos de uma ou mais pernas. Se não houve, digite 0,00.",
      confirm: "Confirmar liquidação",
      missingFillHint: {
        before:
          "Falta alguma execução? Registre-a e, antes de confirmar, use “Adicionar à operação” em “Execuções”, na ",
        link: "Carteira",
        after: ".",
      },
      stale: "A operação mudou desde a proposta. Feche esta janela para ver como ela ficou.",
      outcomes: {
        exercised: "Exercida",
        assigned: "Exercício sofrido",
        expired_worthless: "Venceu sem valor",
        kept: "Mantida",
      },
    },
    operations: {
      title: "Operações",
      empty: "Agrupe execuções em uma operação para acompanhá-las como uma estrutura.",
      underlying: "Ativo-objeto",
      status: "Situação",
      expiry: "Vencimento",
      legs: "Pernas abertas",
      unrealizedPnl: "Resultado",
      opened: "Aberta em",
      statuses: {
        open: "aberta",
        closed: "encerrada",
        expired: "vencida",
        notAdjusted: "não ajustada",
      },
      pendingSettlement: "liquidação pendente",
      ungroup: "Desagrupar",
      closedButStillOpen:
        "Um evento societário registrado depois do encerramento mudou as quantidades desta operação: pelas execuções registradas, ainda há posição aberta.",
      corporateActionNotNormalized:
        "Houve um desdobramento, grupamento ou bonificação neste ativo-objeto que não pôde ser aplicado; os valores abaixo aparecem como foram registrados.",
      corporateActionClosedByFills:
        "Pelas execuções registradas, esta operação já está encerrada: um evento societário registrado depois mudou as quantidades. Abra “Corrigir execuções” e confirme para encerrá-la.",
      corporateActionDissolved:
        "Um evento societário deixou menos de uma unidade em cada perna desta operação, então não há mais o que avaliar.",
    },
    fills: {
      title: "Execuções",
      empty: "Nenhuma execução ainda. Importe a planilha da B3 ou registre uma à mão.",
      date: "Data",
      side: "Lado",
      instrument: "Ativo",
      quantity: "Quantidade",
      price: "Preço",
      costs: "Custos",
      source: "Origem",
      operation: "Operação",
      buy: "Compra",
      sell: "Venda",
      sources: {
        manual: "manual",
        b3_import: "B3",
        settlement: "liquidação",
        paper: "simulada",
        paper_backdated: "retroativa",
      },
      select: "Selecionar execução",
      actions: "Ações",
      groupNew: "Agrupar em nova operação",
      addTo: "Adicionar à operação",
      pickOperation: "Escolha uma operação aberta",
      delete: "Excluir",
      deleteTitle: "Excluir esta execução?",
      deleteDescription: (side: string, quantity: string, ticker: string, date: string) =>
        `${side} de ${quantity} ${ticker} em ${date}. Não dá para desfazer.`,
      cancel: "Cancelar",
      confirmDelete: "Excluir execução",
      selected: (count: number) =>
        count === 1 ? "1 selecionada" : `${String(count)} selecionadas`,
      costsUnknown: "custos não informados",
      unassigned: "—",
    },
    distributions: {
      title: "Proventos",
      empty: "Ainda não há dividendo, JCP ou rendimento de FII creditado nesta carteira.",
      month: "Mês",
      instrument: "Ativo",
      kind: "Tipo",
      amount: "Valor",
      kinds: {
        dividend: "Dividendo",
        jcp: "JCP",
        income: "Rendimento de FII",
        fraction: "Leilão de fração",
      },
      paperFractionNote:
        "O valor da fração usa o fechamento do primeiro pregão com negócios a partir da data do evento, não o preço do leilão da B3.",
    },
    importDialog: {
      title: "Importar planilha da B3",
      description:
        "O extrato de Negociação (.xlsx) da Área do Investidor da B3. O que já foi importado não entra de novo, e o Fetha pergunta antes quando uma linha parece uma execução que você registrou à mão.",
      file: "Planilha",
      submit: "Importar",
      result: (inserted: number, already: number) =>
        `${String(inserted)} ${inserted === 1 ? "execução importada" : "execuções importadas"}, ${String(already)} já ${already === 1 ? "estava" : "estavam"} na carteira.`,
      skipped: (exercise: number, unsupported: number, indexStockLeg: number) => {
        const parts = [
          exercise === 1
            ? "1 linha de exercício (confirme-a na liquidação pendente)"
            : exercise > 1 &&
              `${String(exercise)} linhas de exercício (confirme-as na liquidação pendente)`,
          unsupported === 1
            ? "1 linha de outro mercado"
            : unsupported > 1 && `${String(unsupported)} linhas de outros mercados`,
          indexStockLeg > 0 &&
            `${String(indexStockLeg)} ${indexStockLeg === 1 ? "linha" : "linhas"} de índice de mercado (um índice não tem ações para ter em carteira)`,
        ].filter((part) => part !== false);
        const last = parts.pop() ?? "";
        const list = parts.length > 0 ? `${parts.join(", ")} e ${last}` : last;
        const total = exercise + unsupported + indexStockLeg;
        return `${total === 1 ? "Ignorada" : "Ignoradas"}: ${list}.`;
      },
      reviewTitle: (count: number) =>
        count === 1
          ? "1 execução do arquivo parece já estar na carteira"
          : `${String(count)} execuções do arquivo parecem já estar na carteira`,
      reviewDescription: (count: number): string =>
        count === 1
          ? "Ela foi registrada à mão. Nada foi importado ainda."
          : "Elas foram registradas à mão. Nada foi importado ainda.",
      reviewHelp:
        "Deixe marcado se for a mesma: fica só a que já está na carteira, com os custos e a operação dela. Desmarque se forem duas: as duas ficam.",
      reviewChanged: "A carteira mudou e a lista foi atualizada.",
      sameFill: "É a mesma execução",
      sameFillOf: (position: number, ticker: string, date: string) =>
        `É a mesma execução, item ${String(position)}: ${ticker} em ${date}`,
      inPortfolio: "Na carteira",
      inFile: "Na planilha",
      at: "a",
      costs: "custos de",
      priceDiffers: "O preço é diferente.",
      done: "Concluir",
      back: "Voltar",
      matched: (count: number) =>
        count === 1
          ? "1 linha confirmada como execução já registrada à mão."
          : `${String(count)} linhas confirmadas como execuções já registradas à mão.`,
      deletedTitle: (count: number) =>
        count === 1
          ? "1 linha de execução que você excluiu ficou de fora"
          : `${String(count)} linhas de execuções que você excluiu ficaram de fora`,
      restore: "Importar as marcadas",
    },
    importCashDialog: {
      title: "Importar proventos",
      description:
        "O extrato de Movimentação (.xlsx) da Área do Investidor da B3: dividendos, JCP, rendimentos de FII e leilões de fração creditados na sua conta. Importar o mesmo arquivo de novo não duplica nada.",
      file: "Planilha",
      submit: "Importar",
      result: (inserted: number, already: number) =>
        `${String(inserted)} lançamentos importados, ${String(already)} já estavam importados.`,
      skipped: (debit: number, unsupported: number) =>
        `Ignoradas: ${String(debit)} linhas de débito e ${String(unsupported)} linhas que não são dividendo, JCP, rendimento de FII ou leilão de fração.`,
      errors: {
        no_file: "Escolha uma planilha para importar.",
        too_large: "O arquivo passa de 1 MB; exporte um período menor.",
        not_xlsx: "Este arquivo não é uma planilha .xlsx.",
        missing_columns: "A planilha não tem as colunas do extrato de Movimentação.",
        invalid_row: (row: number) =>
          `Não foi possível ler a linha ${String(row)}; nada foi importado.`,
        rate_limited: "Muitas alterações em pouco tempo. Tente de novo em um instante.",
      },
    },
    recordRepeats: {
      title: (count: number) =>
        count === 1
          ? "1 execução parece já ter vindo da planilha da B3"
          : `${String(count)} execuções parecem já ter vindo da planilha da B3`,
      description: "Nada foi registrado ainda.",
      helpOperation:
        "Deixe marcado se for a mesma: fica só uma, com o preço, os custos e a operação que você está registrando. Desmarque se forem duas: as duas ficam.",
      helpTyped:
        "Deixe marcado se for a mesma: fica só uma, com o preço e os custos que você digitou. Desmarque se forem duas: as duas ficam.",
      helpGrouped: "Deixe marcado se for a mesma. Desmarque se forem duas: as duas ficam.",
      stored: "Na carteira, vinda da B3",
      incoming: "Que você está registrando",
      noteLead: "Já está na",
      noteOperation: (underlying: string, date: string) => `operação ${underlying} de ${date}`,
      noteStays:
        " e continua lá, sem alteração: o que você digitou aqui não será registrado. Para incluir os custos, corrija a operação.",
      noteTakeOut: ". Para usá-la aqui, tire-a de lá primeiro. Se forem duas, desmarque.",
      gone: "A carteira mudou e não há mais execução parecida. Nada foi registrado: confira e envie de novo.",
    },
    recordDialog: {
      title: "Registrar execução",
      instrument: "Ativo",
      side: "Lado",
      quantity: "Quantidade",
      price: "Preço",
      date: "Data",
      costs: "Custos (R$)",
      costsHint: "Informe os custos; se não houve, digite 0,00.",
      costsRequired: "Faltam os custos desta execução. Se não houve, digite 0,00.",
      submit: "Registrar execução",
    },
    errors: {
      no_file: "Escolha uma planilha para importar.",
      too_large: "O arquivo passa de 1 MB; exporte um período menor.",
      not_xlsx: "Este arquivo não é uma planilha .xlsx.",
      missing_columns: "A planilha não tem as colunas do extrato de Negociação.",
      invalid_row: (row: number) =>
        `Não foi possível ler a linha ${String(row)}; nada foi importado.`,
      invalid_input: "Confira os valores e tente de novo.",
      invalid_quantity: "Quantidade inválida. Use um número inteiro, como 1000 ou 1.000.",
      unknown_instrument: "Ativo não encontrado nos dados de referência.",
      not_found: "Isto não está mais disponível; atualize a página.",
      conflict: "A operação mudou desde a proposta; revise de novo.",
      corporate_action:
        "Um desdobramento, grupamento ou bonificação mudou as quantidades desta operação, e a rolagem não consegue fechá-la. Registre as ordens em “Registrar execução”, com as quantidades que você negociou. Depois adicione as de fechamento a esta operação e agrupe as de abertura em uma nova. Se ainda sobrar posição nesta, confirme a sobra como “Venceu sem valor” no vencimento.",
      has_decisions: "Esta operação tem decisões no diário, por isso continua agrupada.",
      fills_unavailable: "Uma dessas execuções já pertence a uma operação.",
      repeat_in_operation:
        "Uma destas execuções já está em outra operação. Tire-a de lá primeiro ou desmarque, se forem duas.",
      operation_unavailable: "Essa operação não está mais aberta.",
      unknown_series: "Uma série de opção não está nos dados de referência.",
      mixed_underlyings: "As execuções selecionadas têm mais de um ativo-objeto.",
      mixed_expiries: "As opções selecionadas vencem em datas diferentes.",
      mixed_backdated:
        "Execuções retroativas só entram numa operação que já seja um estudo retroativo.",
      empty: "Escolha ao menos uma execução.",
      no_proposal: "Não há liquidação a confirmar nesta operação.",
      invalid_choice: "Escolha um resultado permitido para cada perna.",
      rate_limited: "Muitas alterações em pouco tempo. Tente de novo em instantes.",
      not_a_session: "Essa data não é um pregão que já abriu.",
      index_stock_leg: "Um índice de mercado não pode ser o ativo-objeto de uma perna de ação.",
      unavailable: "Algo deu errado; tente de novo.",
      no_option_legs: "Esta operação não tem perna de opção para rolar.",
      no_expiry: "Esta operação não tem vencimento para rolar.",
      no_data: "Faltam dados de mercado do último fechamento deste ativo-objeto.",
      no_next_expiry: (ticker: string) => `Não há um vencimento mensal posterior para ${ticker}.`,
      no_traded_series: (ticker: string) =>
        `Não há série negociada no próximo vencimento mensal para ${ticker}.`,
      duplicate_ticker: (ticker: string) =>
        `A rolagem colocaria duas pernas na mesma série (${ticker}).`,
      strike_width_changed: "A rolagem mudaria a distância entre os strikes das pernas.",
      unpriceable: "Não foi possível precificar a rolagem com os dados atuais.",
      costs_required: "Faltam os custos de uma ou mais ordens. Se não houve, digite 0,00.",
      unpriced: "Não há fechamento de referência para este ativo.",
      not_paper_session:
        "Uma carteira simulada só aceita execuções no pregão de hoje, depois que ele abre; antes disso, no último pregão fechado. Atualize a página e tente de novo.",
      cap_reached:
        "Você já tem 10 carteiras simuladas ativas; arquive ou exclua uma antes de criar outra.",
      no_session: "Ainda não há um pregão encerrado para servir de referência.",
      price_required:
        "Informe o preço: não há um fechamento atual que sirva de referência para este ativo.",
    },
  },
  roll: {
    action: "Rolar",
    dialog: {
      title: "Rolar",
      subtitle: (underlying: string) => `Encerrar e reabrir as pernas de opção de ${underlying}`,
      toClose: "Ordens de encerramento",
      toOpen: "Ordens de abertura",
      netCredit: "Crédito líquido",
      netDebit: "Débito líquido",
      netBeforeCosts: "Antes de custos",
      session: "Data de execução",
      price: "Preço",
      costs: "Custos (R$)",
      costsHint: "Informe os custos de cada ordem; se não houve, digite 0,00.",
      paperCostsHint: "Custos em branco seguem o modelo de custos padrão.",
      confirm: "Registrar rolagem",
      building: "Montando a proposta de rolagem…",
      recorded: "Rolagem registrada.",
      stale: (session: string) => `Preço de ${session}, pode estar desatualizado`,
    },
    agenda: {
      title: "Agenda de rolagem",
      subtitle: "Operações de opção abertas com decisão se aproximando",
      empty: "Nada precisa de decisão nas próximas sessões.",
      sessionsToExpiry: (count: number) =>
        count === 0
          ? "vence hoje"
          : count === 1
            ? "vence em 1 sessão"
            : `vence em ${String(count)} sessões`,
      actions: {
        roll: "Rolar",
        let_expire: "Deixar virar pó",
        watch: "Acompanhar",
        close_early_assignment_risk: "Encerrar agora — risco de exercício",
      },
    },
    chain: {
      title: "Histórico de rolagens",
      empty: "Esta operação nunca foi rolada.",
      month: "Mês",
      net: "Crédito/débito líquido",
      runningTotal: "Total acumulado",
      download: "Baixar CSV",
      open: "Em aberto",
    },
  },
  portfolios: {
    switcherLabel: "Carteira",
    real: "Real",
    paperMarker: "Simulada",
    paperNotice:
      "Carteira simulada: as execuções daqui nunca entram na carteira real, e as decisões ficam fora do seu histórico de acertos.",
    archivedGroup: "Arquivadas",
    startingCash: "Caixa inicial",
    create: "Nova carteira simulada",
    createTitle: "Nova carteira simulada",
    createDescription:
      "Uma carteira à parte para testar ideias: as mesmas execuções, operações e liquidações da carteira real, marcadas pelos mesmos fechamentos.",
    name: "Nome",
    namePlaceholder: "ex.: Venda coberta em bancos",
    startingCashHint: "Em reais. Os limites do perfil de risco valem como frações deste valor.",
    submitCreate: "Criar",
    rename: "Renomear",
    renameTitle: "Renomear carteira simulada",
    submitRename: "Salvar nome",
    archive: "Arquivar",
    restore: "Reativar",
    delete: "Excluir",
    deleteTitle: (name: string) => `Excluir ${name}?`,
    deleteDescription:
      "Todas as execuções, operações e decisões do diário desta carteira simulada vão junto, sem volta. Para guardá-la, arquive em vez de excluir.",
    confirmDelete: "Excluir de vez",
    cancel: "Cancelar",
    settleAll: "Confirmar tudo",
    settleAllResult: (settled: number, failed: number) =>
      failed === 0
        ? `${String(settled)} ${settled === 1 ? "liquidação confirmada" : "liquidações confirmadas"}.`
        : `${String(settled)} confirmadas; ${String(failed)} ${failed === 1 ? "precisa" : "precisam"} de revisão uma a uma.`,
    paperFillHint:
      "Com preço e custos em branco, valem o fechamento de referência do último pregão e o modelo de custos padrão.",
    referenceClose: (price: string, session: string) =>
      `Fechamento de referência ${price} em ${session}`,
    estimatedCosts: (costs: string) => `custos estimados ${costs}`,
    priceRequiredHint:
      "Não há um fechamento atual que sirva de referência (o pregão de hoje já abriu ou a série não negociou no último pregão): informe o preço a que você operaria. Custos em branco seguem o modelo de custos padrão.",
    lastClose: (price: string, session: string) => `Último fechamento ${price} em ${session}`,
    simulate: {
      action: "Simular",
      title: "Simular esta operação",
      pricesRequired:
        "Informe o preço de cada perna: o pregão de hoje já abriu ou alguma perna não negociou no último pregão, então não há um fechamento atual que sirva de referência.",
      legPrice: (side: "buy" | "sell", quantity: number, ticker: string) =>
        `Preço para ${side === "buy" ? "comprar" : "vender"} ${formatQuantity(quantity)} ${ticker}`,
      description:
        "Registra cada perna como execução simulada pelo fechamento de referência do último pregão (com o pregão de hoje aberto, pelo preço que você informar) e com os custos do modelo padrão, tudo agrupado numa operação.",
      target: "Carteira simulada",
      newTarget: "Nova carteira simulada",
      submit: "Simular",
      done: "Simulação registrada.",
      open: "Abrir a carteira",
      errors: {
        invalid_input: "Confira o nome e o caixa inicial.",
        not_found: "Essa carteira simulada não está mais disponível.",
        cap_reached:
          "Você já tem 10 carteiras simuladas ativas; arquive ou exclua uma antes de criar outra.",
        no_session: "Ainda não há um pregão encerrado para servir de referência.",
        unpriced: "Falta o fechamento de referência de uma das pernas.",
        rate_limited: "Muitas simulações em pouco tempo. Tente de novo em instantes.",
        other: "Não foi possível registrar esta simulação com os dados atuais.",
      },
    },
  },
  backdated: {
    action: "Simular no passado",
    builderAction: "Simular a partir de…",
    title: "Simulação retroativa",
    builderTitle: "Simular a partir de uma data passada",
    description:
      "Registra a operação pelo fechamento de referência de um pregão passado, com os custos do modelo padrão. Sem data de saída, ela segue aberta até hoje.",
    builderDescription:
      "Registra as pernas desta estrutura pelos preços de referência de um pregão passado, com os custos do modelo padrão. Sem data de saída, a operação segue aberta até hoje.",
    asset: "Ativo",
    assetPlaceholder: "Escolha um ticker ou série",
    assetSearch: "Ticker ou série",
    searching: "Buscando…",
    searchEmpty: "Nada encontrado.",
    searchError: "A busca falhou. Tente de novo.",
    searchRateLimited: "Muitas buscas seguidas. Aguarde um instante.",
    stocks: "Ativos",
    options: "Opções",
    side: "Lado",
    buy: "Compra",
    sell: "Venda",
    quantity: "Quantidade",
    entry: "Pregão de entrada",
    exit: "Pregão de saída",
    exitHint: "Opcional. Em branco, a operação continua aberta.",
    range: (first: string, last: string) => `De ${first} a ${last}.`,
    legs: "Pernas",
    submit: "Simular",
    done: "Simulação retroativa registrada.",
    entryPrice: "Entrada",
    exitPrice: "Saída",
    atClose: "pelo fechamento",
    atFairValue: "sem negócio no dia; preço pelo valor justo",
    open: "Abrir a carteira",
    errors: {
      invalid_quantity: "Quantidade inválida. Use um número inteiro, como 1000 ou 1.000.",
      invalid_input:
        "Confira o ativo, a quantidade, as datas e, se a carteira for nova, o nome e o caixa inicial.",
      not_found: "Essa carteira simulada não está mais disponível.",
      cap_reached:
        "Você já tem 10 carteiras simuladas ativas; arquive ou exclua uma antes de criar outra.",
      rate_limited: "Muitas simulações em pouco tempo. Tente de novo em instantes.",
      no_session: "Ainda não há pregão encerrado nos dados de referência.",
      before_history:
        "Não há dados de mercado antes do primeiro pregão; escolha uma data posterior.",
      not_a_session: "Não houve pregão nessa data. Escolha um dia útil da B3.",
      not_in_past:
        "A data precisa ser anterior ao pregão de hoje. Para operar a partir de hoje, registre a execução na carteira simulada.",
      exit_not_after_entry: "A saída precisa ser depois da entrada.",
      exit_after_expiry:
        "A saída cai depois do vencimento da opção; escolha uma data até o vencimento.",
      unpriced:
        "Uma das pernas não tem preço de referência nessa data: nem fechamento, nem valor justo.",
      unknown_instrument: "Esse ativo não aparece nos dados de referência nessa data.",
      mixed_underlyings: "Todas as pernas precisam ter o mesmo ativo-objeto.",
      mixed_expiries: "Todas as opções precisam ter o mesmo vencimento.",
      fractional_exit:
        "Um evento societário entre a entrada e a saída deixaria uma das pernas com menos de uma unidade para vender; ajuste a quantidade.",
      index_stock_leg: "Um índice de mercado não pode ser negociado como perna de ação.",
      other: "Não foi possível registrar esta simulação com os dados atuais.",
    },
  },
  equityCurve: {
    title: "Curva de patrimônio",
    subtitle: "Pregão a pregão, com os dados como estavam em cada fechamento.",
    equity: "Patrimônio",
    cdi: "CDI",
    ibov: "Ibovespa",
    drawdown: "Drawdown",
    cash: "Caixa",
    pnl: "Resultado",
    maxDrawdown: "Drawdown máximo",
    asOf: (date: string) => `em ${date}`,
    sessions: (count: number) => `${String(count)} ${count === 1 ? "pregão" : "pregões"}`,
    missing: {
      cdi: "O CDI ficou de fora: falta a taxa de parte do período.",
      ibov: "O Ibovespa ficou de fora: falta o fechamento do primeiro pregão.",
    },
    splitWarning: "Possível desdobramento sem fator cadastrado",
    pendingSettlement: (date: string) =>
      `Liquidação pendente desde ${date}: confirme na Carteira. Até lá, a opção vencida fica fora da curva.`,
    splitWarningItem: (ticker: string, date: string) => `${ticker} em ${date}`,
    empty: "A curva aparece assim que a carteira tiver uma execução num pregão encerrado.",
    chartLabel: "Curva de patrimônio com CDI e Ibovespa",
    drawdownLabel: "Drawdown a partir do pico",
    retry: "Tentar de novo",
    errors: {
      unpriced: (date: string) =>
        `Não foi possível marcar a carteira em ${date}: uma posição está sem preço de referência.`,
      unavailable: "Os dados de mercado desta curva não estão disponíveis agora.",
      too_large:
        "Esta carteira reúne mais de 20 ativos, demais para uma só curva. Divida-a entre carteiras simuladas.",
      rate_limited: "Muitas consultas à curva em pouco tempo. Tente de novo em instantes.",
      not_found: "Essa carteira simulada não está mais disponível.",
      other: "Não foi possível carregar a curva de patrimônio.",
    },
  },
  retroactive: "Retroativa",
  correction: {
    reopen: "Reabrir",
    correct: "Corrigir execuções",
    reopenTitle: "Reabrir operação",
    correctTitle: "Corrigir execuções",
    description: "Corrija o que foi registrado errado. Nada é salvo antes da sua confirmação.",
    fillLabel: (field: string, ticker: string, date: string, position: number) =>
      `${field} ${ticker} ${date}, execução ${String(position)}`,
    takeOut: "Tirar da operação",
    willBeUndone: "será desfeita",
    check: "Conferir mudanças",
    changes: "O que vai mudar",
    edited: "Execuções corrigidas",
    status: "Situação",
    result: "Resultado realizado",
    cash: "Efeito no caixa",
    settlementUndone: "A liquidação será desfeita, e você terá de confirmá-la de novo.",
    takenOut: "As execuções retiradas voltam para a lista, fora de qualquer operação.",
    rollSource: "Esta operação foi encerrada por uma rolagem. A operação seguinte não muda.",
    importedEdited:
      "Você alterou uma execução importada. Importar o mesmo arquivo de novo não traz o valor antigo de volta.",
    scores:
      "Se alguma decisão sobre esta operação já tiver nota, ela será recalculada na próxima coleta.",
    positionLeft: "Fica em aberto:",
    back: "Voltar",
    confirmReopenAndCorrect: "Reabrir e corrigir",
    confirmReopen: "Reabrir",
    confirmCorrect: "Corrigir",
    errors: {
      conflict: "A operação mudou. Confira as mudanças de novo.",
      no_changes: "Nada muda. Altere alguma execução.",
      roll_source_open:
        "Com essas quantidades, a operação encerrada pela rolagem voltaria a ter posição. As compras e as vendas precisam se igualar.",
      empty: "A operação precisa ficar com pelo menos uma execução.",
    },
  },
  operationPage: {
    opened: (date: string) => `aberta em ${date}`,
    expires: (date: string) => `vence em ${date}`,
    expiry: (date: string) => `vencimento ${date}`,
    sessionsLeft: (count: number) =>
      count === 0 ? "hoje" : count === 1 ? "1 sessão" : `${String(count)} sessões`,
    closed: (date: string) => `encerrada em ${date}`,
    legs: "Pernas",
    columns: {
      side: "Lado",
      quantity: "Quantidade",
      instrument: "Ativo",
      type: "Tipo",
      strike: "Strike",
      expiry: "Vencimento",
      entryPrice: "Preço de entrada",
      price: "Preço atual",
      delta: "Delta",
      impliedVolatility: "Vol. implícita",
    },
    adjustedEntry:
      "Um desdobramento, grupamento ou bonificação mudou esta operação: as quantidades e os preços de entrada aparecem como estão hoje.",
    payoff: "No vencimento",
    result: "Resultado",
    unrealized: "Resultado não realizado",
    realized: "Resultado realizado",
    realizedNote: "Considera só execuções e custos, sem proventos nem IR.",
    sharesRemain:
      "Restaram ações desta operação, e o resultado dela depende da venda delas, que não faz parte da operação.",
    greeks: "Gregas",
  },
  list: {
    title: "Operações contempladas",
    hide: "Tirar da lista",
    hideNamed: (underlying: string) => `Tirar da lista: ${underlying}`,
    hideTitle: (underlying: string) => `Tirar ${underlying} da lista?`,
    hideDescription:
      "As decisões registradas no Diário continuam lá, e uma operação já executada não é afetada.",
    hideConfirm: "Tirar",
    hideCancel: "Cancelar",
    newOperation: "Nova operação",
    empty: "Nenhuma operação contemplada ainda.",
    columns: {
      underlying: "Ativo-objeto",
      date: "Data",
      netPremium: "Prêmio líquido",
      maxLoss: "Perda máxima",
      breach: "Limite",
      actions: "Ações",
    },
  },
  riskProfileForm: {
    overline: "Perfil de risco",
    title: "Capital declarado e limites",
    subtitle: "O Fetha nunca lê seu saldo de um banco ou corretora; você declara aqui.",
    declaredCapital: "Capital declarado",
    maxLossPerOperation: "Perda máxima por operação",
    maxExposurePerOperation: "Exposição máxima por operação",
    maxOpenOperations: "Máximo de operações abertas",
    maxPremiumBought: "Prêmio máximo comprado em opções",
    asPercentOfCapital: "% do capital declarado",
    submit: "Salvar perfil de risco",
    saved: "Perfil de risco salvo.",
    errors: {
      invalid: "Confira os valores: o capital deve ser positivo e os limites entre 0 e 100%.",
      invalidCapital: "Capital inválido. Use um valor como 50.000,00.",
      rate_limited: "Você salvou muitas vezes seguidas. Espere um minuto e tente de novo.",
      unavailable: "Não foi possível salvar agora. Tente de novo.",
    },
  },
} satisfies typeof en;

export const portfolioStrings = { en, ptBR } as const;

export const t = portfolioStrings.ptBR;
