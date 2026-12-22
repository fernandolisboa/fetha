import { beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const readingsAt = vi.fn();

vi.mock("@/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/modules/auth", () => ({ forCurrentUser: () => Promise.resolve({ list }) }));
vi.mock("@/modules/market-data", () => ({
  isMarketIndex: (ticker: string) => ticker === "IBOV11",
}));
vi.mock("@/modules/watchlist", () => ({ WatchlistRepository: vi.fn() }));
vi.mock("./chart-readings-repository", () => ({
  newestChartSession: () => Promise.resolve("2026-12-21"),
  latestOutcomes: () => Promise.resolve(null),
  readingsAt,
}));

const { getMyChartNotices } = await import("./queries");

const SEEDED = new Date("2026-12-21T23:00:00.000Z");
const before = new Date("2026-12-01T00:00:00.000Z");
const after = new Date("2026-12-22T00:00:00.000Z");

const stored = (ticker: string, session = "2026-12-21") => ({
  reading: { ticker, session, holding: ["breakout_up"], started: [] },
  seededAt: SEEDED,
});

beforeEach(() => {
  list.mockReset();
  readingsAt.mockReset();
});

describe("getMyChartNotices", () => {
  it("counts a stored reading only for a ticker watched before it was seeded", async () => {
    list.mockResolvedValue([
      { ticker: "AAAA3", addedAt: before },
      { ticker: "BBBB3", addedAt: after },
      { ticker: "CCCC3", addedAt: before },
      { ticker: "IBOV11", addedAt: before },
    ]);
    readingsAt.mockResolvedValue([stored("AAAA3"), stored("BBBB3")]);

    const result = await getMyChartNotices();

    expect(result.notices.map((notice) => notice.ticker)).toEqual(["AAAA3"]);
    expect(result.unread).toBe(2);
    expect(result.read).toBe(1);
  });

  it("counts a ticker whose own newest session is older as read", async () => {
    list.mockResolvedValue([{ ticker: "AAAA3", addedAt: before }]);
    readingsAt.mockResolvedValue([stored("AAAA3", "2026-12-18")]);

    expect(await getMyChartNotices()).toMatchObject({ notices: [], unread: 0, read: 1 });
  });
});
