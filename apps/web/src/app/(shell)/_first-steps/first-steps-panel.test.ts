import { beforeEach, describe, expect, it, vi } from "vitest";

const account = vi.hoisted(() => ({
  dismissed: false,
  tickers: [] as string[],
  dismiss: vi.fn(() => Promise.resolve({ status: "ok" as const })),
}));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useEffect: (effect: () => void) => {
    effect();
  },
}));
vi.mock("@/modules/preferences", () => ({
  getPreferences: () =>
    Promise.resolve({ firstStepsDismissed: account.dismissed, assetTourDismissed: true }),
}));
vi.mock("@/modules/preferences/client", () => ({ dismissFirstStepsAction: account.dismiss }));
vi.mock("@/modules/portfolio", () => ({
  getMyDeclaredCapital: () => Promise.resolve(100_000_00),
  hasMyAnyOperation: () => Promise.resolve(true),
}));
vi.mock("@/modules/decisions", () => ({
  hasMySuggestionOrResearchDecision: () => Promise.resolve(false),
}));
vi.mock("@/modules/radar", () => ({
  getMyTodaySuggestions: () => Promise.resolve({ kind: "none" }),
}));
vi.mock("@/modules/watchlist", () => ({
  AddInstrumentCombobox: () => null,
  getMyWatchlistTickers: () => Promise.resolve(account.tickers),
}));
vi.mock("@/modules/shell", () => ({ Panel: () => null }));

const { FirstSteps } = await import("./first-steps-panel");
const { RecordFirstStepsDone } = await import("./record-first-steps-done");

beforeEach(() => {
  account.dismissed = false;
  account.tickers = [];
  account.dismiss.mockClear();
});

describe("FirstSteps once finished", () => {
  it("records the dismissal when all four are done, and stays hidden with an emptied watchlist", async () => {
    account.tickers = ["PETR4"];
    const finished = await FirstSteps();
    expect(finished?.type).toBe(RecordFirstStepsDone);
    expect(RecordFirstStepsDone()).toBeNull();
    expect(account.dismiss).toHaveBeenCalledOnce();

    account.dismissed = true;
    account.tickers = [];
    expect(await FirstSteps()).toBeNull();
  });

  it("records nothing while a step is pending", async () => {
    const pending = await FirstSteps();
    expect(pending?.type).not.toBe(RecordFirstStepsDone);
    expect(account.dismiss).not.toHaveBeenCalled();
  });
});
