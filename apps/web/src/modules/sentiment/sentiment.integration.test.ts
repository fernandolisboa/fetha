import { eq, inArray } from "drizzle-orm";
import type { DecimalString, FilingLabelInputs } from "@fetha/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { seedRadarFinding } from "@/db/test/radar-finding";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { user } from "@/modules/auth/schema";
import { companyFilings, companyTickers } from "@/modules/market-data/schema";
import { watchlistItems } from "@/modules/watchlist/schema";

import type { FilingLabelClient, FilingLabelReply } from "./filing-label-model";
import { labelFilings, MAX_LABEL_CALLS_PER_RUN } from "./label-filings";
import type { NewsSentimentProvider, ProviderArticle } from "./news-sentiment-provider";
import { refreshProviderArticles } from "./provider-articles-job";
import { sentimentForInstrument } from "./queries";
import { recordFinalFilingLabel } from "./repositories/filing-label-repository";
import {
  insertNewsArticles,
  recordSentimentFetch,
  sentimentFetchState,
} from "./repositories/news-repository";
import { runSentimentJob } from "./run-sentiment-job";
import { filingLabels, newsArticles, newsProviderRequests, sentimentFetches } from "./schema";
import { sentimentUniverse } from "./universe";

const DAY_MS = 24 * 60 * 60 * 1000;
const noSleep = () => Promise.resolve();

interface Fixture {
  cnpj: string;
  tickers: string[];
  protocols: string[];
  emails: string[];
}

const fixtures: Fixture[] = [];
const radarCleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  const db = getDb();
  await db.delete(newsProviderRequests);
  for (const cleanup of radarCleanups.splice(0)) {
    await cleanup();
  }
  for (const fixture of fixtures.splice(0)) {
    if (fixture.protocols.length > 0) {
      await db.delete(filingLabels).where(inArray(filingLabels.protocol, fixture.protocols));
      await db.delete(companyFilings).where(inArray(companyFilings.protocol, fixture.protocols));
    }
    await db.delete(companyTickers).where(eq(companyTickers.cnpj, fixture.cnpj));
    await db
      .delete(sentimentFetches)
      .where(inArray(sentimentFetches.subject, [fixture.cnpj, ...fixture.tickers]));
    await db.delete(newsArticles).where(inArray(newsArticles.ticker, fixture.tickers));
    for (const email of fixture.emails) {
      await deleteTestUser(db, email);
    }
  }
});

function randomLetters(length: number): string {
  return Array.from({ length }, () =>
    String.fromCharCode(65 + Math.floor(Math.random() * 26)),
  ).join("");
}

function daysAgo(days: number, from: Date = new Date()): string {
  return new Date(from.getTime() - days * DAY_MS).toISOString().slice(0, 10);
}

async function company(tickerCount = 2): Promise<Fixture> {
  const root = randomLetters(4);
  const fixture: Fixture = {
    cnpj: String(Math.floor(Math.random() * 1e14)).padStart(14, "0"),
    tickers: [`${root}3`, `${root}4`].slice(0, tickerCount),
    protocols: [],
    emails: [],
  };
  fixtures.push(fixture);
  await getDb()
    .insert(companyTickers)
    .values(
      fixture.tickers.map((ticker) => ({ ticker, cnpj: fixture.cnpj, referenceDate: daysAgo(30) })),
    );
  return fixture;
}

let protocolSeq = 0;

async function filing(
  fixture: Fixture,
  options: { deliveredOn: string; version?: number; protocol?: string; subject?: string },
): Promise<{ protocol: string; version: number; documentUrl: string }> {
  protocolSeq += 1;
  const protocol = options.protocol ?? `${fixture.cnpj}-${String(protocolSeq)}`;
  const version = options.version ?? 1;
  const documentUrl = `https://www.rad.cvm.gov.br/ENET/frmDownloadDocumento.aspx?numProtocolo=${protocol}&v=${String(version)}`;
  if (!fixture.protocols.includes(protocol)) {
    fixture.protocols.push(protocol);
  }
  await getDb()
    .insert(companyFilings)
    .values({
      protocol,
      version,
      cnpj: fixture.cnpj,
      companyName: "EMPRESA TESTE S.A. - TESTE",
      category: "material_fact",
      kind: null,
      subject: options.subject ?? "Fato relevante",
      deliveredOn: options.deliveredOn,
      documentUrl,
    });
  return { protocol, version, documentUrl };
}

async function watch(fixture: Fixture, tickers: readonly string[]): Promise<void> {
  const email = `fetha-sentiment-${crypto.randomUUID()}@example.com`;
  fixture.emails.push(email);
  const id = crypto.randomUUID();
  await getDb().insert(user).values({
    id,
    name: "Test User",
    email,
    emailVerified: true,
    termsVersion: "2026-09-09",
    termsAcceptedAt: new Date(),
  });
  await getDb()
    .insert(watchlistItems)
    .values(tickers.map((ticker) => ({ userId: id, ticker })));
}

const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

function radFetch(bodies: Record<string, "pdf" | "html" | "docx">) {
  return vi.fn<typeof fetch>((input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const kind = Object.entries(bodies).find(([marker]) => url.includes(marker))?.[1] ?? "html";
    const body =
      kind === "pdf"
        ? PDF.slice()
        : kind === "docx"
          ? new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])
          : "<html>Aguarde</html>";
    return Promise.resolve(new Response(body));
  });
}

function labelClient(reply: (inputs: FilingLabelInputs) => FilingLabelReply) {
  const label = vi.fn<FilingLabelClient["label"]>(({ inputs }) => Promise.resolve(reply(inputs)));
  return { client: { label } satisfies FilingLabelClient, label };
}

const usage = { inputTokens: 2100, outputTokens: 55 };
const goodReply = (): FilingLabelReply => ({
  kind: "parsed",
  output: {
    topic: "dividends",
    tone: "positive",
    summary: "A companhia aprovou o pagamento de proventos aos acionistas.",
  },
  model: "claude-haiku-5-5",
  usage,
});

async function labelsOf(protocols: readonly string[]) {
  return getDb()
    .select()
    .from(filingLabels)
    .where(inArray(filingLabels.protocol, [...protocols]))
    .orderBy(filingLabels.protocol, filingLabels.version);
}

function deadline(): number {
  return Date.now() + 10 * 60 * 1000;
}

describe("sentimentUniverse", () => {
  it("lists a company once for all its watched tickers and keeps ETFs as bare tickers", async () => {
    const fixture = await company();
    const etf = `${randomLetters(4)}11`;
    fixture.tickers.push(etf);
    await watch(fixture, fixture.tickers);
    await filing(fixture, { deliveredOn: daysAgo(3) });

    const universe = await sentimentUniverse(getDb());

    expect(universe.tickers).toEqual(expect.arrayContaining(fixture.tickers));
    expect(universe.companies.find((entry) => entry.cnpj === fixture.cnpj)).toEqual({
      cnpj: fixture.cnpj,
      watched: true,
    });
  });

  it("ADR-0062: excludes a market index even when it is on a watchlist", async () => {
    const fixture = await company();
    await watch(fixture, [...fixture.tickers, "IBOV11"]);

    const universe = await sentimentUniverse(getDb());

    expect(universe.tickers).not.toContain("IBOV11");
  });
});

// Far-future sessions: newer than any other read session in the database, so they are the
// radar's window whatever else the suite seeded.
const RADAR_SESSIONS = [
  "2190-03-06",
  "2190-03-05",
  "2190-03-04",
  "2190-03-03",
  "2190-03-02",
  "2190-03-01",
];

async function radarFinding(ticker: string, sessionIndex: number): Promise<void> {
  const session = RADAR_SESSIONS[sessionIndex] ?? "";
  radarCleanups.push(await seedRadarFinding(getDb(), ticker, session));
}

describe("sentimentUniverse with the radar's findings (docs/adr/0065)", () => {
  it("adds the underlyings found in the last five read sessions and drops older ones", async () => {
    const inside = await company();
    const outside = await company();
    await radarFinding(inside.tickers[0] ?? "", 4);
    await radarFinding(outside.tickers[0] ?? "", 5);
    for (const [index, filler] of ["ZZAA3", "ZZAB3", "ZZAC3", "ZZAD3"].entries()) {
      await radarFinding(filler, index);
    }

    const universe = await sentimentUniverse(getDb());

    expect(universe.tickers).toContain(inside.tickers[0]);
    expect(universe.tickers).not.toContain(outside.tickers[0]);
    expect(universe.companies.find((entry) => entry.cnpj === outside.cnpj)).toBeUndefined();
  });

  it("excludes a market index the radar found, next to a normal ticker of the same session", async () => {
    const found = await company();
    await radarFinding("IBOV11", 0);
    await radarFinding(found.tickers[0] ?? "", 0);

    const universe = await sentimentUniverse(getDb());

    expect(universe.tickers).toContain(found.tickers[0]);
    expect(universe.tickers).not.toContain("IBOV11");
  });

  it("lists the watchlist first and never twice, in tickers and in companies", async () => {
    const watched = await company();
    const found = await company();
    await watch(watched, watched.tickers);
    await radarFinding(found.tickers[0] ?? "", 0);
    await radarFinding(watched.tickers[0] ?? "", 0);

    const universe = await sentimentUniverse(getDb());

    expect(universe.tickers.filter((ticker) => ticker === watched.tickers[0])).toHaveLength(1);
    const watchedAt = Math.max(
      ...watched.tickers.map((ticker) => universe.tickers.indexOf(ticker)),
    );
    expect(watchedAt).toBeLessThan(universe.tickers.indexOf(found.tickers[0] ?? ""));
    expect(universe.watchedTickers).toEqual(expect.arrayContaining(watched.tickers));
    expect(universe.watchedTickers).not.toContain(found.tickers[0]);
    const cnpjs = universe.companies.map((entry) => entry.cnpj);
    expect(cnpjs.filter((cnpj) => cnpj === watched.cnpj)).toHaveLength(1);
    expect(cnpjs.indexOf(watched.cnpj)).toBeLessThan(cnpjs.indexOf(found.cnpj));
    const flagOf = (cnpj: string) => universe.companies.find((entry) => entry.cnpj === cnpj);
    expect(flagOf(watched.cnpj)?.watched).toBe(true);
    expect(flagOf(found.cnpj)?.watched).toBe(false);
  });

  it("adds at most 40 radar underlyings, newest session first, on top of the watchlist", async () => {
    const watched = await company();
    await watch(watched, watched.tickers);
    const older = Array.from({ length: 10 }, (_, index) => `ZY${String(index).padStart(2, "0")}3`);
    const newest = Array.from({ length: 45 }, (_, index) => `ZX${String(index).padStart(2, "0")}3`);
    for (const ticker of older) await radarFinding(ticker, 1);
    for (const ticker of newest) await radarFinding(ticker, 0);
    for (const sessionIndex of [1, 2]) await radarFinding("ZX443", sessionIndex);

    const universe = await sentimentUniverse(getDb());

    const found = universe.tickers.filter((ticker) => /^Z[XY]\d\d3$/.test(ticker));
    expect(found).toHaveLength(40);
    expect(found.every((ticker) => newest.includes(ticker))).toBe(true);
    expect(found).toContain("ZX443");
    const firstFound = universe.tickers.indexOf(found[0] ?? "");
    for (const ticker of watched.tickers) {
      expect(universe.tickers.indexOf(ticker)).toBeLessThan(firstFound);
    }
  });

  it("groups radar tickers by company and keeps one with no company as a bare ticker", async () => {
    const found = await company();
    const bare = `${randomLetters(4)}11`;
    await radarFinding(found.tickers[0] ?? "", 0);
    await radarFinding(found.tickers[1] ?? "", 0);
    await radarFinding(bare, 0);

    const universe = await sentimentUniverse(getDb());

    expect(universe.tickers).toContain(bare);
    expect(universe.tickers).toEqual(expect.arrayContaining(found.tickers));
    expect(universe.companies.filter((entry) => entry.cnpj === found.cnpj)).toHaveLength(1);
  });
});

describe("labelFilings", () => {
  it("labels each filing's latest version once and gives up on unreadable ones", async () => {
    const db = getDb();
    const fixture = await company();
    const now = new Date();
    const fresh = await filing(fixture, { deliveredOn: daysAgo(2), subject: "Dividendos" });
    const throttled = await filing(fixture, { deliveredOn: daysAgo(5) });
    const docx = await filing(fixture, { deliveredOn: daysAgo(6) });
    const old = await filing(fixture, { deliveredOn: daysAgo(120) });
    const revised = await filing(fixture, { deliveredOn: daysAgo(10) });
    await filing(fixture, { deliveredOn: daysAgo(9), protocol: revised.protocol, version: 2 });
    const fetchImpl = radFetch({
      [`${fresh.protocol}&`]: "pdf",
      [`${throttled.protocol}&`]: "html",
      [`${docx.protocol}&`]: "docx",
      [`${old.protocol}&`]: "pdf",
      [`${revised.protocol}&v=2`]: "pdf",
      [`${revised.protocol}&v=1`]: "pdf",
    });
    const { client, label } = labelClient(goodReply);
    const options = {
      client,
      cnpjs: [fixture.cnpj],
      watchedCnpjs: [fixture.cnpj],
      fetchImpl,
      now,
      sleep: noSleep,
    };

    const first = await labelFilings(db, { ...options, deadlineAt: deadline() });

    expect(first).toEqual({
      status: "ran",
      labelled: 2,
      rejected: 0,
      unreadable: 1,
      retryLater: 1,
      deferred: 0,
    });
    expect(label).toHaveBeenCalledTimes(2);
    expect(label.mock.calls[0]?.[0].inputs).toEqual({
      companyName: "EMPRESA TESTE S.A. - TESTE",
      category: "material_fact",
      kind: null,
      subject: "Dividendos",
      deliveredOn: daysAgo(2),
    });
    const stored = await labelsOf(fixture.protocols);
    expect(
      stored.map((row) => [row.protocol, row.version, row.outcome, row.reason, row.attempts]),
    ).toEqual(
      [
        [fresh.protocol, 1, "labelled", null, 0],
        [throttled.protocol, 1, "pending", null, 1],
        [docx.protocol, 1, "unreadable", "not_pdf", 0],
        [revised.protocol, 2, "labelled", null, 0],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
    expect(stored.find((row) => row.protocol === fresh.protocol)).toMatchObject({
      topic: "dividends",
      tone: "positive",
      model: "claude-haiku-5-5",
      promptVersion: "filing-label@1",
      inputTokens: 2100,
      outputTokens: 55,
    });

    const fetchesBefore = fetchImpl.mock.calls.length;
    const sameNight = await labelFilings(db, { ...options, deadlineAt: deadline() });
    expect(sameNight).toMatchObject({ labelled: 0, unreadable: 0, retryLater: 0 });
    expect(fetchImpl.mock.calls.length).toBe(fetchesBefore);

    const nextNight = (nights: number) => new Date(now.getTime() + nights * 21 * 60 * 60 * 1000);
    await labelFilings(db, { ...options, now: nextNight(1), deadlineAt: deadline() });
    const third = await labelFilings(db, {
      ...options,
      now: nextNight(2),
      deadlineAt: deadline(),
    });

    expect(label).toHaveBeenCalledTimes(2);
    expect(third).toMatchObject({ labelled: 0, unreadable: 1, retryLater: 0 });
    const [givenUp] = await labelsOf([throttled.protocol]);
    expect(givenUp).toMatchObject({ outcome: "unreadable", reason: "unavailable", attempts: 3 });
  });

  it("stores a reply that breaks the contract as rejected and never asks again", async () => {
    const db = getDb();
    const fixture = await company();
    const target = await filing(fixture, { deliveredOn: daysAgo(1) });
    const { client, label } = labelClient(() => ({
      kind: "parsed",
      output: { topic: "results", tone: "positive", summary: "Lucro de R$ 3 bilhões." },
      model: "claude-haiku-5-5",
      usage,
    }));
    const options = {
      client,
      cnpjs: [fixture.cnpj],
      watchedCnpjs: [fixture.cnpj],
      fetchImpl: radFetch({ [target.protocol]: "pdf" }),
      now: new Date(),
      sleep: noSleep,
    };

    expect(await labelFilings(db, { ...options, deadlineAt: deadline() })).toMatchObject({
      rejected: 1,
    });
    await labelFilings(db, { ...options, deadlineAt: deadline() });

    expect(label).toHaveBeenCalledTimes(1);
    const [row] = await labelsOf([target.protocol]);
    expect(row).toMatchObject({ outcome: "rejected", reason: "figure", summary: null });
  });

  it("stops at an API outage and leaves the remaining filings untouched", async () => {
    const db = getDb();
    const fixture = await company();
    await filing(fixture, { deliveredOn: daysAgo(1) });
    await filing(fixture, { deliveredOn: daysAgo(2) });
    const { client, label } = labelClient(() => ({ kind: "api_error" }));

    const outcome = await labelFilings(db, {
      client,
      cnpjs: [fixture.cnpj],
      watchedCnpjs: [fixture.cnpj],
      fetchImpl: radFetch({ [fixture.cnpj]: "pdf" }),
      now: new Date(),
      deadlineAt: deadline(),
      sleep: noSleep,
    });

    expect(outcome).toMatchObject({ labelled: 0, retryLater: 2 });
    expect(label).toHaveBeenCalledTimes(1);
    expect(await labelsOf(fixture.protocols)).toEqual([]);
  });

  it("labels a watched company's filing before a newer radar company's under a one-call outage", async () => {
    const db = getDb();
    const watched = await company(1);
    const found = await company(1);
    await filing(watched, { deliveredOn: daysAgo(20), subject: "Do vigiado" });
    await filing(found, { deliveredOn: daysAgo(1), subject: "Do radar" });
    const { client, label } = labelClient(() => ({ kind: "api_error" }));

    await labelFilings(db, {
      client,
      cnpjs: [found.cnpj, watched.cnpj],
      watchedCnpjs: [watched.cnpj],
      fetchImpl: radFetch({ ENET: "pdf" }),
      now: new Date(),
      deadlineAt: deadline(),
      sleep: noSleep,
    });

    expect(label).toHaveBeenCalledTimes(1);
    expect(label.mock.calls[0]?.[0].inputs.subject).toBe("Do vigiado");
  });

  async function twoFilings() {
    const fixture = await company();
    await filing(fixture, { deliveredOn: daysAgo(1) });
    await filing(fixture, { deliveredOn: daysAgo(2) });
    return {
      fixture,
      options: {
        cnpjs: [fixture.cnpj],
        watchedCnpjs: [fixture.cnpj],
        fetchImpl: radFetch({ [fixture.cnpj]: "pdf" }),
        now: new Date(),
        sleep: noSleep,
      },
    };
  }

  it("keeps starting filings with 100 s left and hands the run's deadline to the model", async () => {
    const { options } = await twoFilings();
    const { client, label } = labelClient(goodReply);
    const deadlineAt = Date.now() + 100_000;

    const outcome = await labelFilings(getDb(), { ...options, client, deadlineAt });

    expect(outcome).toMatchObject({ labelled: 2, deferred: 0 });
    expect(label.mock.calls.map((call) => call[0].deadlineAt)).toEqual([deadlineAt, deadlineAt]);
  });

  it("starts no filing with less than the minimum left and defers them all", async () => {
    const { options } = await twoFilings();
    const { client } = labelClient(goodReply);

    const outcome = await labelFilings(getDb(), {
      ...options,
      client,
      deadlineAt: Date.now() + 29_000,
    });

    expect(outcome).toMatchObject({ labelled: 0, retryLater: 0, deferred: 2 });
    expect(options.fetchImpl).not.toHaveBeenCalled();
  });

  it("counts the spacing before the next filing against the time left", async () => {
    const { options } = await twoFilings();
    const { client } = labelClient(goodReply);

    const outcome = await labelFilings(getDb(), {
      ...options,
      client,
      deadlineAt: Date.now() + 33_000,
    });

    expect(outcome).toMatchObject({ labelled: 1, deferred: 1 });
  });

  it("stops at the cap of calls a run however much time is left", async () => {
    const { fixture, options } = await twoFilings();
    for (let extra = 2; extra <= MAX_LABEL_CALLS_PER_RUN; extra += 1) {
      await filing(fixture, { deliveredOn: daysAgo(3) });
    }
    const { client, label } = labelClient(goodReply);

    const outcome = await labelFilings(getDb(), {
      ...options,
      client,
      deadlineAt: Date.now() + 60 * 60 * 1000,
    });

    expect(label).toHaveBeenCalledTimes(MAX_LABEL_CALLS_PER_RUN);
    expect(outcome).toMatchObject({ labelled: MAX_LABEL_CALLS_PER_RUN, deferred: 1 });
  });

  it.each(["pdf", "html"] as const)(
    "defers, storing nothing, when a %s download uses the time up",
    async (kind) => {
      const { fixture, options } = await twoFilings();
      const { client, label } = labelClient(goodReply);
      const realNow = Date.now.bind(Date);
      let elapsed = 0;
      const clock = vi.spyOn(Date, "now").mockImplementation(() => realNow() + elapsed);
      const download = radFetch({ [fixture.cnpj]: kind });

      const outcome = await labelFilings(getDb(), {
        ...options,
        client,
        fetchImpl: (input, init) => {
          elapsed += 90_000;
          return download(input, init);
        },
        deadlineAt: Date.now() + 100_000,
      });
      clock.mockRestore();

      expect(outcome).toMatchObject({ labelled: 0, retryLater: 0, deferred: 2 });
      expect(download).toHaveBeenCalledTimes(1);
      expect(label).not.toHaveBeenCalled();
      expect(await labelsOf(fixture.protocols)).toEqual([]);
    },
  );

  it("stores nothing and defers the rest when the model call runs out of time", async () => {
    const { fixture, options } = await twoFilings();
    const { client, label } = labelClient(() => ({ kind: "out_of_time" }));

    const outcome = await labelFilings(getDb(), { ...options, client, deadlineAt: deadline() });

    expect(outcome).toMatchObject({ labelled: 0, retryLater: 0, deferred: 2 });
    expect(label).toHaveBeenCalledTimes(1);
    expect(await labelsOf(fixture.protocols)).toEqual([]);
  });

  it("never rewrites a final label", async () => {
    const db = getDb();
    const fixture = await company();
    const key = await filing(fixture, { deliveredOn: daysAgo(1) });
    const call = {
      model: "claude-haiku-5-5",
      promptVersion: "filing-label@1",
      inputTokens: 1,
      outputTokens: 1,
    };
    await recordFinalFilingLabel(
      db,
      key,
      { outcome: "labelled", topic: "debt", tone: "neutral", summary: "Debêntures emitidas." },
      call,
    );
    await recordFinalFilingLabel(db, key, { outcome: "rejected", reason: "schema" }, call);

    const [row] = await labelsOf([key.protocol]);
    expect(row).toMatchObject({ outcome: "labelled", topic: "debt", reason: null });
  });
});

function fakeProvider(articles: (ticker: string) => ProviderArticle[]) {
  const latestArticles = vi.fn<NewsSentimentProvider["latestArticles"]>((tickers) =>
    Promise.resolve({ kind: "ok", articles: tickers.flatMap(articles) }),
  );
  return {
    provider: { name: "marketaux", latestArticles } satisfies NewsSentimentProvider,
    latestArticles,
  };
}

function article(ticker: string, id: string, sentiment: string): ProviderArticle {
  return {
    articleId: id,
    ticker,
    title: `Notícia ${id}`,
    url: `https://example.com/${id}`,
    source: "example.com",
    publishedAt: new Date(Date.now() - DAY_MS),
    sentiment: sentiment as ProviderArticle["sentiment"],
  };
}

describe("refreshProviderArticles", () => {
  it("is off without a provider", async () => {
    expect(
      await refreshProviderArticles(getDb(), {
        provider: null,
        tickers: ["PETR4"],
        watchedTickers: ["PETR4"],
        now: new Date(),
        deadlineAt: deadline(),
      }),
    ).toEqual({
      status: "off",
      refreshed: 0,
      articles: 0,
      failed: 0,
      deferred: 0,
      reasons: {},
    });
  });

  it("refreshes a watched ticker ahead of a full run of never-fetched radar ones", async () => {
    const db = getDb();
    const watched = await company(1);
    const radar = Array.from({ length: 30 }, (_, index) => `ZW${String(index).padStart(2, "0")}3`);
    const [watchedTicker = ""] = watched.tickers;
    watched.tickers.push(...radar);
    await db.insert(sentimentFetches).values({
      source: "marketaux",
      subject: watchedTicker,
      query: null,
      status: "ok",
      fetchedAt: new Date(Date.now() - 21 * 60 * 60 * 1000),
    });
    const { provider, latestArticles } = fakeProvider(() => []);

    await refreshProviderArticles(db, {
      provider,
      tickers: [...radar, watchedTicker],
      watchedTickers: [watchedTicker],
      now: new Date(),
      deadlineAt: deadline(),
    });

    expect(latestArticles).toHaveBeenCalledTimes(20);
    expect(latestArticles.mock.calls[0]?.[0]).toEqual([watchedTicker]);
  });

  it("stores each ticker's articles once and asks again only after a day", async () => {
    const db = getDb();
    const fixture = await company();
    const { provider, latestArticles } = fakeProvider((ticker) => [
      article(ticker, `${ticker}-a`, "0.6124"),
    ]);
    const options = {
      provider,
      tickers: fixture.tickers,
      watchedTickers: fixture.tickers,
      deadlineAt: deadline(),
    };

    const outcome = await refreshProviderArticles(db, { ...options, now: new Date() });

    expect(outcome).toEqual({
      status: "ran",
      refreshed: 2,
      articles: 2,
      failed: 0,
      deferred: 0,
      reasons: {},
    });
    expect(latestArticles.mock.calls.map((call) => call[0])).toEqual(
      fixture.tickers.map((t) => [t]),
    );
    await refreshProviderArticles(db, { ...options, now: new Date() });
    expect(latestArticles).toHaveBeenCalledTimes(2);

    const later = await refreshProviderArticles(db, {
      ...options,
      now: new Date(Date.now() + 21 * 60 * 60 * 1000),
    });
    expect(later).toMatchObject({ refreshed: 2, articles: 0 });
  });
});

async function fetchRowsOf(tickers: readonly string[]) {
  const rows = await getDb()
    .select({
      subject: sentimentFetches.subject,
      status: sentimentFetches.status,
      reason: sentimentFetches.reason,
    })
    .from(sentimentFetches)
    .where(inArray(sentimentFetches.subject, [...tickers]));
  return rows.sort((a, b) => a.subject.localeCompare(b.subject));
}

describe("refreshProviderArticles failure reasons (#517)", () => {
  it("stores why each request failed, counts it, and clears it on the next success", async () => {
    const fixture = await company();
    const third = `${randomLetters(4)}3`;
    fixture.tickers.push(third);
    const [first = "", second = ""] = fixture.tickers;
    const latestArticles = vi.fn<NewsSentimentProvider["latestArticles"]>((tickers) =>
      Promise.resolve(
        tickers[0] === third
          ? { kind: "failed", reason: "http_500" }
          : { kind: "failed", reason: "timeout" },
      ),
    );
    const options = {
      tickers: fixture.tickers,
      watchedTickers: fixture.tickers,
      deadlineAt: deadline(),
    };

    const outcome = await refreshProviderArticles(getDb(), {
      ...options,
      provider: { name: "marketaux", latestArticles },
      now: new Date(),
    });

    expect(outcome).toMatchObject({ failed: 3, reasons: { timeout: 2, http_500: 1 } });
    expect(await fetchRowsOf([first, second, third])).toEqual(
      [
        { subject: first, status: "failed", reason: "timeout" },
        { subject: second, status: "failed", reason: "timeout" },
        { subject: third, status: "failed", reason: "http_500" },
      ].sort((a, b) => a.subject.localeCompare(b.subject)),
    );

    await refreshProviderArticles(getDb(), {
      ...options,
      provider: fakeProvider(() => []).provider,
      now: new Date(Date.now() + 21 * 60 * 60 * 1000),
    });
    expect((await fetchRowsOf(fixture.tickers)).map((row) => [row.status, row.reason])).toEqual([
      ["ok", null],
      ["ok", null],
      ["ok", null],
    ]);
  });
});

describe("refreshProviderArticles within the provider's daily quota (docs/adr/0065 addendum)", () => {
  const HOUR_MS = 60 * 60 * 1000;

  async function spentRequests(count: number, hoursAgo: number): Promise<void> {
    await getDb()
      .insert(newsProviderRequests)
      .values(
        Array.from({ length: count }, () => ({
          provider: "marketaux" as const,
          requestedAt: new Date(Date.now() - hoursAgo * HOUR_MS),
        })),
      );
  }

  async function requestsOnRecord(): Promise<number> {
    return (await getDb().select().from(newsProviderRequests)).length;
  }

  it("stops at 20 requests over the last 24 hours and forgets older ones", async () => {
    const fixture = await company();
    fixture.tickers.push(`${randomLetters(4)}3`);
    await spentRequests(19, 23);
    await spentRequests(5, 25);
    const { provider, latestArticles } = fakeProvider(() => []);

    const outcome = await refreshProviderArticles(getDb(), {
      provider,
      tickers: fixture.tickers,
      watchedTickers: fixture.tickers,
      now: new Date(),
      deadlineAt: deadline(),
    });

    expect(latestArticles).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({
      status: "budget_spent",
      refreshed: 1,
      articles: 0,
      failed: 0,
      deferred: 2,
      reasons: {},
    });
    expect(await requestsOnRecord()).toBe(20);
  });

  it("counts a request that came back rate limited", async () => {
    const fixture = await company();
    const latestArticles = vi.fn<NewsSentimentProvider["latestArticles"]>(() =>
      Promise.resolve({ kind: "rate_limited", reason: "usage_limit_reached" }),
    );

    const outcome = await refreshProviderArticles(getDb(), {
      provider: { name: "marketaux", latestArticles },
      tickers: fixture.tickers,
      watchedTickers: fixture.tickers,
      now: new Date(),
      deadlineAt: deadline(),
    });

    expect(outcome).toMatchObject({
      status: "rate_limited",
      deferred: 2,
      reasons: { usage_limit_reached: 1 },
    });
    expect(await requestsOnRecord()).toBe(1);
    expect(await fetchRowsOf(fixture.tickers)).toEqual([]);
  });

  it("gives the last request to only one of two overlapping runs", async () => {
    const first = await company();
    const second = await company(1);
    await spentRequests(19, 1);
    const { provider, latestArticles } = fakeProvider(() => []);
    const run = (tickers: string[]) =>
      refreshProviderArticles(getDb(), {
        provider,
        tickers,
        watchedTickers: tickers,
        now: new Date(),
        deadlineAt: deadline(),
      });

    const outcomes = await Promise.all([run(first.tickers), run(second.tickers)]);

    expect(latestArticles).toHaveBeenCalledTimes(1);
    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual([
      "budget_spent",
      "budget_spent",
    ]);
    expect(await requestsOnRecord()).toBe(20);
  });
});

describe("sentimentForInstrument", () => {
  it("shows the stored labels and articles of the ticker's company", async () => {
    const db = getDb();
    const fixture = await company();
    const [ticker = ""] = fixture.tickers;
    const labelled = await filing(fixture, { deliveredOn: daysAgo(3) });
    await filing(fixture, { deliveredOn: daysAgo(4) });
    await recordFinalFilingLabel(
      db,
      labelled,
      { outcome: "labelled", topic: "buyback", tone: "positive", summary: "Recompra aprovada." },
      null,
    );
    await refreshProviderArticles(db, {
      provider: fakeProvider((t) => [article(t, `${t}-x`, "-0.2500")]).provider,
      tickers: [ticker],
      watchedTickers: [ticker],
      now: new Date(),
      deadlineAt: deadline(),
    });

    const view = await sentimentForInstrument(db, ticker);

    expect(view.mapped).toBe(true);
    expect(view.filings).toEqual({
      enabled: false,
      counts: { positive: 1, neutral: 0, negative: 0 },
      labelled: 1,
      waiting: 1,
      unlabelled: 0,
      latest: [
        {
          protocol: labelled.protocol,
          deliveredOn: daysAgo(3),
          category: "material_fact",
          documentUrl: labelled.documentUrl,
          topic: "buyback",
          tone: "positive",
          summary: "Recompra aprovada.",
        },
      ],
    });
    expect(view.provider.articles).toEqual([
      expect.objectContaining({ ticker, articleId: `${ticker}-x`, sentiment: "-0.2500" }),
    ]);
  });

  it("with knownAt shows only what was known by then: earlier filings and articles (docs/adr/0076)", async () => {
    const db = getDb();
    const fixture = await company();
    const [ticker = ""] = fixture.tickers;
    const knownAt = new Date(Date.now() - 5 * DAY_MS);
    const known = await filing(fixture, { deliveredOn: daysAgo(8) });
    const sameDay = await filing(fixture, { deliveredOn: todaySaoPauloDate(knownAt) });
    const later = await filing(fixture, { deliveredOn: daysAgo(2) });
    const refiled = await filing(fixture, {
      deliveredOn: daysAgo(1),
      protocol: known.protocol,
      version: 2,
    });
    for (const [stored, summary] of [
      [known, "Conhecido."],
      [sameDay, "No mesmo dia."],
      [later, "Depois."],
      [refiled, "Reapresentado."],
    ] as const) {
      await recordFinalFilingLabel(
        db,
        stored,
        { outcome: "labelled", topic: "buyback", tone: "positive", summary },
        null,
      );
    }
    await insertNewsArticles(
      db,
      [
        ["before", new Date(knownAt.getTime() - 60_000)],
        ["after", new Date(knownAt.getTime() + 60_000)],
      ].map(([id, publishedAt]) => ({
        provider: "marketaux" as const,
        articleId: `${ticker}-${String(id)}`,
        ticker,
        title: `Notícia ${String(id)}`,
        url: `https://example.com/${ticker}-${String(id)}`,
        source: "example.com",
        publishedAt: publishedAt as Date,
        sentiment: "0.1000" as DecimalString,
      })),
    );

    const view = await sentimentForInstrument(db, ticker, new Date(), knownAt);

    expect(view.filings.latest.map((entry) => entry.summary)).toEqual(["Conhecido."]);
    expect(view.provider.articles.map((entry) => entry.articleId)).toEqual([`${ticker}-before`]);
  });

  it("says a code with no listed company is not mapped", async () => {
    const view = await sentimentForInstrument(getDb(), `${randomLetters(4)}11`);
    expect(view).toMatchObject({ mapped: false, filings: { latest: [] } });
  });
});

describe("recordSentimentFetch", () => {
  it("dates a success and keeps that date through later failures", async () => {
    const db = getDb();
    const fixture = await company(1);
    const [ticker = ""] = fixture.tickers;

    await recordSentimentFetch(db, "marketaux", ticker, "failed", "http_500");
    const never = await sentimentFetchState(db, "marketaux", ticker);
    await recordSentimentFetch(db, "marketaux", ticker, "ok");
    const succeeded = await sentimentFetchState(db, "marketaux", ticker);
    await recordSentimentFetch(db, "marketaux", ticker, "failed", "http_500");
    const failed = await sentimentFetchState(db, "marketaux", ticker);

    expect(never).toMatchObject({ status: "failed", succeededAt: null });
    expect(succeeded?.succeededAt).toEqual(succeeded?.fetchedAt);
    expect(failed).toMatchObject({ status: "failed", succeededAt: succeeded?.succeededAt });
  });

  it("is what the asset page reads, for a code with no listed company too, never under knownAt", async () => {
    const db = getDb();
    const fixture = await company(1);
    const ticker = `${randomLetters(4)}11`;
    fixture.tickers.push(ticker);

    const before = await sentimentForInstrument(db, ticker);
    await recordSentimentFetch(db, "marketaux", ticker, "ok");
    const after = await sentimentForInstrument(db, ticker);
    const known = await sentimentForInstrument(db, ticker, new Date(), new Date());

    expect(before.provider).toMatchObject({ lastAttempt: null, lastSuccessAt: null });
    expect(after.provider.lastAttempt?.status).toBe("ok");
    expect(after.provider.lastSuccessAt).toEqual(after.provider.lastAttempt?.at);
    expect(known.provider).toMatchObject({ lastAttempt: null, lastSuccessAt: null });
  });
});

describe("runSentimentJob", () => {
  it("runs the two sources for the watched companies and reports each one", async () => {
    const db = getDb();
    const fixture = await company(1);
    await watch(fixture, fixture.tickers);
    const target = await filing(fixture, { deliveredOn: daysAgo(1) });
    const fetchImpl = radFetch({ [target.protocol]: "pdf" });
    const { client } = labelClient(goodReply);
    const { provider } = fakeProvider(() => []);

    const outcome = await runSentimentJob(db, {
      deadlineAt: deadline(),
      fetchImpl,
      labelClient: client,
      provider,
      sleep: noSleep,
    });

    expect(outcome.labels).toMatchObject({ status: "ran" });
    expect(outcome.labels.labelled).toBeGreaterThanOrEqual(1);
    expect(outcome.provider).toMatchObject({ status: "ran" });
    const [row] = await labelsOf([target.protocol]);
    expect(row).toMatchObject({ outcome: "labelled" });
  });

  it("keeps labels off by default, with no Anthropic call", async () => {
    const outcome = await runSentimentJob(getDb(), {
      deadlineAt: Date.now() + 1000,
      fetchImpl: vi.fn<typeof fetch>(() => Promise.reject(new Error("offline"))),
      provider: null,
      sleep: noSleep,
    });
    expect(outcome.labels.status).toBe("off");
    expect(outcome.provider.status).toBe("off");
  });
});
