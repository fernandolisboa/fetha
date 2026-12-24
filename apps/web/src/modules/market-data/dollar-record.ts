// Measured by the engine's exchange-rate-valuation bench and quoted from ADR-0104: the screen, the
// chat and Aprender say these, and running the study again with another answer changes them.
export const dollarRecord = {
  followed: {
    fromYear: 2004,
    toYear: 2026,
    months: 12,
    higherAfter: { expensive: "43%", middle: "69%", cheap: "47%" },
  },
  lasting: { from: "2019-08", to: "2026-11", expensiveMonths: 85, months: 88 },
  againstCdi: {
    fromYear: 1999,
    toYear: 2026,
    months: 12,
    dollarWonShare: "38%",
    cluster: { fromYear: 2011, toYear: 2014 },
  },
  indexLagAverage: { low: "1%", high: "2%" },
} as const;

export const newYorkFedNotice = {
  beforeDomain: "The EFFR is subject to the Terms of Use posted at ",
  domain: "newyorkfed.org",
  url: "https://www.newyorkfed.org/privacy/termsofuse",
  afterDomain:
    ". The New York Fed is not responsible for publication of the EFFR by Fetha, does not sanction " +
    "or endorse any particular republication, and has no liability for your use.",
} as const;
