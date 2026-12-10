import { describe, expect, it, vi, type Mock } from "vitest";
import type { AnalysisFacts, ForexResearchOutput } from "@fetha/contracts";

import { AnalysisCapReachedError } from "./analyses-repository";
import type { AnalysisModelReply } from "./analysis-model";
import {
  requestForexResearch,
  type RequestForexResearchDeps,
  type RequestForexResearchInput,
} from "./forex-research-service";
import type { StoredForexIdeaVerdict } from "./forex-research-repository";

const REQUESTED_AT = new Date("2026-12-03T15:00:00Z");

const facts: AnalysisFacts = {
  ideas: [{ pair: "EUR/USD" }, { pair: "GBP/USD" }],
};

const answer = (position: number, verdict: ForexResearchOutput["ideas"][number]["verdict"]) => ({
  idea: `ideas.${String(position)}`,
  verdict,
  justification: "Operação alinhada com a tendência do par.",
  alerts: [] as ForexResearchOutput["ideas"][number]["alerts"],
  inputsCited: [`ideas.${String(position)}.pair`],
});

const goodOutput: ForexResearchOutput = {
  overview: "Duas ideias, ambas alinhadas com a tendência do par.",
  ideas: [answer(0, "enter"), answer(1, "wait")],
};

const usage = { inputTokens: 500, outputTokens: 200 };

const containing = (value: Record<string, unknown>): unknown => expect.objectContaining(value);

function clientReplying(output: unknown): { analyze: Mock } {
  const reply: AnalysisModelReply = {
    kind: "parsed",
    output,
    model: "claude-opus-5-5",
    usage,
  };
  return { analyze: vi.fn().mockResolvedValue(reply) };
}

function storedVerdict(ideaId: string, position: number): StoredForexIdeaVerdict {
  return {
    id: `verdict-${ideaId}`,
    analysisRequestId: "req-1",
    ideaId,
    position,
    verdict: position === 0 ? "enter" : "wait",
    justification: "Operação alinhada com a tendência do par.",
    alerts: [],
    inputsCited: [`ideas.${String(position)}.pair`],
    createdAt: REQUESTED_AT,
  };
}

function deps(overrides: Partial<RequestForexResearchDeps> = {}): RequestForexResearchDeps {
  return {
    db: {} as unknown as RequestForexResearchDeps["db"],
    user: { id: "user-1" },
    model: "claude-opus-5-5",
    family: "opus",
    client: clientReplying(goodOutput),
    loadFacts: vi.fn().mockResolvedValue({ facts, ideaIds: ["idea-0", "idea-1"] }),
    repository: {
      reserve: vi.fn().mockResolvedValue({ id: "req-1", requestedAt: REQUESTED_AT }),
      complete: vi.fn(),
    },
    store: {
      storeAccepted: vi.fn(),
      latestPerIdea: vi.fn().mockResolvedValue(new Map()),
    },
    newId: () => "req-draft-1",
    ...overrides,
  };
}

const request: RequestForexResearchInput = { ideaIds: ["idea-0", "idea-1"] };

describe("requestForexResearch", () => {
  it("is unavailable, with nothing loaded or reserved, when there is no client", async () => {
    const loadFacts = vi.fn();
    const reserve = vi.fn();
    const latestPerIdea = vi.fn().mockResolvedValue(new Map());
    const result = await requestForexResearch(
      deps({
        client: null,
        loadFacts,
        store: { storeAccepted: vi.fn(), latestPerIdea },
        repository: { reserve, complete: vi.fn() },
      }),
      request,
    );
    expect(result).toEqual({ status: "unavailable" });
    expect(latestPerIdea).not.toHaveBeenCalled();
    expect(loadFacts).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
  });

  it("calls no model and reserves nothing when the facts hold no idea", async () => {
    const reserve = vi.fn();
    const client = clientReplying(goodOutput);
    const result = await requestForexResearch(
      deps({
        client,
        loadFacts: vi.fn().mockResolvedValue({ facts: { ideas: [] }, ideaIds: [] }),
        repository: { reserve, complete: vi.fn() },
      }),
      request,
    );
    expect(result).toEqual({ status: "not_ready" });
    expect(reserve).not.toHaveBeenCalled();
    expect(client.analyze).not.toHaveBeenCalled();
  });

  it("is not ready, reserving nothing, when every given idea already has a verdict", async () => {
    const reserve = vi.fn();
    const loadFacts = vi.fn();
    const latestPerIdea = vi.fn().mockResolvedValue(
      new Map([
        ["idea-0", storedVerdict("idea-0", 0)],
        ["idea-1", storedVerdict("idea-1", 1)],
      ]),
    );
    const result = await requestForexResearch(
      deps({
        loadFacts,
        store: { storeAccepted: vi.fn(), latestPerIdea },
        repository: { reserve, complete: vi.fn() },
      }),
      request,
    );
    expect(result).toEqual({ status: "not_ready" });
    expect(loadFacts).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
  });

  it("loads facts only for the ideas that do not already carry a verdict", async () => {
    const loadFacts = vi.fn().mockResolvedValue({ facts, ideaIds: ["idea-1"] });
    const latestPerIdea = vi
      .fn()
      .mockResolvedValue(new Map([["idea-0", storedVerdict("idea-0", 0)]]));
    await requestForexResearch(
      deps({ loadFacts, store: { storeAccepted: vi.fn(), latestPerIdea } }),
      request,
    );
    expect(latestPerIdea).toHaveBeenCalledWith(["idea-0", "idea-1"]);
    expect(loadFacts).toHaveBeenCalledWith(["idea-1"]);
  });

  it("answers cap_reached when the monthly cap is used", async () => {
    const result = await requestForexResearch(
      deps({
        repository: {
          reserve: vi.fn().mockRejectedValue(new AnalysisCapReachedError()),
          complete: vi.fn(),
        },
      }),
      request,
    );
    expect(result).toEqual({ status: "cap_reached" });
  });

  it("asks the model once, with the forex research prompt, under one subject", async () => {
    const client = clientReplying(goodOutput);
    const reserve = vi.fn().mockResolvedValue({ id: "req-1", requestedAt: REQUESTED_AT });
    await requestForexResearch(
      deps({ client, repository: { reserve, complete: vi.fn() } }),
      request,
    );
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        subjectKind: "forex_research",
        promptVersion: "forex-research@1",
        inputs: { subject: "forex_research", facts },
      }),
    );
    expect(client.analyze).toHaveBeenCalledTimes(1);
  });

  it("stores an accepted opinion with each idea's verdict, in order, and returns the overview", async () => {
    const storeAccepted = vi.fn();
    const latestPerIdea = vi
      .fn()
      .mockResolvedValueOnce(new Map())
      .mockResolvedValueOnce(
        new Map([
          ["idea-0", storedVerdict("idea-0", 0)],
          ["idea-1", storedVerdict("idea-1", 1)],
        ]),
      );
    const result = await requestForexResearch(
      deps({ store: { storeAccepted, latestPerIdea } }),
      request,
    );
    expect(result).toMatchObject({ status: "accepted", requestId: "req-1" });
    if (result.status !== "accepted") throw new Error("expected accepted");
    expect(result.overview).toBe(goodOutput.overview);
    expect(result.verdicts.map((verdict) => [verdict.ideaId, verdict.verdict])).toEqual([
      ["idea-0", "enter"],
      ["idea-1", "wait"],
    ]);
    expect(storeAccepted).toHaveBeenCalledTimes(1);
    const [stored] = storeAccepted.mock.calls[0] as [
      { requestId: string; verdicts: { ideaId: string; position: number }[] },
    ];
    expect(stored.requestId).toBe("req-1");
    expect(stored.verdicts.map((verdict) => [verdict.ideaId, verdict.position])).toEqual([
      ["idea-0", 0],
      ["idea-1", 1],
    ]);
  });

  it.each([
    ["skips an idea", [answer(0, "enter")], "missing"],
    ["answers one twice", [answer(0, "enter"), answer(0, "wait"), answer(1, "wait")], "duplicate"],
    ["answers an idea it was not given", [answer(0, "enter"), answer(7, "wait")], "unknown"],
  ] as const)(
    "rejects a reply that %s, stores nothing but the result and counts it",
    async (_, ideas, problem) => {
      const complete = vi.fn();
      const storeAccepted = vi.fn();
      const result = await requestForexResearch(
        deps({
          client: clientReplying({ ...goodOutput, ideas }),
          repository: {
            reserve: vi.fn().mockResolvedValue({ id: "req-1", requestedAt: REQUESTED_AT }),
            complete,
          },
          store: { storeAccepted, latestPerIdea: vi.fn().mockResolvedValue(new Map()) },
        }),
        request,
      );
      expect(result).toEqual({ status: "rejected" });
      expect(storeAccepted).not.toHaveBeenCalled();
      expect(complete).toHaveBeenCalledWith(
        "req-1",
        expect.objectContaining({
          outcome: "rejected",
          reason: { kind: "research_ideas", problem },
          output: null,
        }),
      );
    },
  );

  it("rejects a citation of a path the facts do not hold", async () => {
    const complete = vi.fn();
    const result = await requestForexResearch(
      deps({
        client: clientReplying({
          ...goodOutput,
          ideas: [
            { ...answer(0, "enter"), inputsCited: ["ideas.0.pair.nothing"] },
            answer(1, "wait"),
          ],
        }),
        repository: {
          reserve: vi.fn().mockResolvedValue({ id: "req-1", requestedAt: REQUESTED_AT }),
          complete,
        },
      }),
      request,
    );
    expect(result).toEqual({ status: "rejected" });
    expect(complete).toHaveBeenCalledWith(
      "req-1",
      expect.objectContaining({
        reason: containing({ unknownPaths: ["ideas.0.pair.nothing"] }),
      }),
    );
  });

  it("settles a reply it could not store as rejected, so it still counts", async () => {
    const complete = vi.fn();
    const result = await requestForexResearch(
      deps({
        repository: {
          reserve: vi.fn().mockResolvedValue({ id: "req-1", requestedAt: REQUESTED_AT }),
          complete,
        },
        store: {
          storeAccepted: vi.fn().mockRejectedValue(new Error("boom")),
          latestPerIdea: vi.fn().mockResolvedValue(new Map()),
        },
      }),
      request,
    );
    expect(result).toEqual({ status: "rejected" });
    expect(complete).toHaveBeenCalledWith(
      "req-1",
      expect.objectContaining({ outcome: "rejected", reason: { kind: "storage" } }),
    );
  });

  it("fails, without counting, when the API gives no reply", async () => {
    const complete = vi.fn();
    const result = await requestForexResearch(
      deps({
        client: { analyze: vi.fn().mockResolvedValue({ kind: "api_error", status: 529 }) },
        repository: {
          reserve: vi.fn().mockResolvedValue({ id: "req-1", requestedAt: REQUESTED_AT }),
          complete,
        },
      }),
      request,
    );
    expect(result).toEqual({ status: "failed" });
    expect(complete).toHaveBeenCalledWith(
      "req-1",
      expect.objectContaining({ outcome: "failed", reason: { kind: "api_error", status: 529 } }),
    );
  });
});
