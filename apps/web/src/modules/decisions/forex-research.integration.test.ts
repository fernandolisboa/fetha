import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ForexResearchOutput } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";
import { buildFixtureIdea } from "@/modules/forex/forex-idea-test-support";
import { ForexIdeasRepository } from "@/modules/forex/forex-ideas-repository";
import { loadForexResearchFacts } from "@/modules/forex";

import { AnalysesRepository } from "./analyses-repository";
import type { AnalysisModelClient, AnalysisModelReply } from "./analysis-model";
import { ForexResearchRepository } from "./forex-research-repository";
import { requestForexResearch } from "./forex-research-service";
import { analysisRequests, forexIdeaVerdicts } from "./schema";

const immutable: unknown = expect.stringMatching(/immutable/);

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function insertBareUser(label: string): Promise<CurrentUser> {
  const email = `fetha-forex-research-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Forex Research Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

async function seedForexIdea(owner: CurrentUser): Promise<string> {
  const repository = new ForexIdeasRepository(getDb(), owner);
  const fixture = await buildFixtureIdea();
  const stored = await repository.storeIfNew(fixture);
  if (stored.status === "unreadable") throw new Error("test setup: idea unreadable");
  return stored.idea.id;
}

function clientReplying(output: unknown): AnalysisModelClient {
  const reply: AnalysisModelReply = {
    kind: "parsed",
    output,
    model: "claude-opus-5-5",
    usage: { inputTokens: 500, outputTokens: 200 },
  };
  return { analyze: vi.fn().mockResolvedValue(reply) };
}

function goodOutputFor(): ForexResearchOutput {
  return {
    overview: "A ideia está alinhada com a tendência do par.",
    ideas: [
      {
        idea: "ideas.0",
        verdict: "enter",
        justification: "O par EUR/USD está alinhado com a tendência.",
        alerts: [],
        inputsCited: ["ideas.0.pair"],
      },
    ],
  };
}

describe("requestForexResearch (end to end)", () => {
  it("stores the accepted opinion's result and verdict in one transaction", async () => {
    const owner = await insertBareUser("accepted");
    const ideaId = await seedForexIdea(owner);

    const result = await requestForexResearch(
      {
        db: getDb(),
        user: owner,
        client: clientReplying(goodOutputFor()),
        model: "claude-opus-5-5",
        family: "opus",
        loadFacts: (ids) => loadForexResearchFacts(owner, ids),
      },
      { ideaIds: [ideaId] },
    );

    expect(result).toMatchObject({ status: "accepted" });
    if (result.status !== "accepted") throw new Error("expected accepted");
    expect(result.verdicts).toHaveLength(1);
    expect(result.verdicts[0]).toMatchObject({ ideaId, verdict: "enter" });
    expect(result.overview).toBe(goodOutputFor().overview);

    const repository = new ForexResearchRepository(getDb(), owner);
    const stored = await repository.latestPerIdea([ideaId]);
    expect(stored.get(ideaId)).toMatchObject({ ideaId, verdict: "enter" });
  });

  it("stores no verdict when the reply is rejected, but still counts it toward the cap", async () => {
    const owner = await insertBareUser("rejected");
    const ideaId = await seedForexIdea(owner);

    const badOutput: ForexResearchOutput = {
      overview: "Resposta inválida.",
      ideas: [
        {
          idea: "ideas.7",
          verdict: "enter",
          justification: "Ideia inexistente.",
          alerts: [],
          inputsCited: ["ideas.7.pair"],
        },
      ],
    };

    const repository = new ForexResearchRepository(getDb(), owner);
    const before = await repository.latestPerIdea([ideaId]);
    expect(before.size).toBe(0);

    const result = await requestForexResearch(
      {
        db: getDb(),
        user: owner,
        client: clientReplying(badOutput),
        model: "claude-opus-5-5",
        family: "opus",
        loadFacts: (ids) => loadForexResearchFacts(owner, ids),
      },
      { ideaIds: [ideaId] },
    );

    expect(result).toEqual({ status: "rejected" });
    const after = await repository.latestPerIdea([ideaId]);
    expect(after.size).toBe(0);

    const usage = await new AnalysesRepository(getDb(), owner).usageThisMonth();
    expect(usage.used).toBeGreaterThanOrEqual(1);
  });
});

describe("ForexResearchRepository isolation", () => {
  it("user A cannot read user B's verdicts", async () => {
    const owner = await insertBareUser("iso-read-owner");
    const other = await insertBareUser("iso-read-other");
    const ideaId = await seedForexIdea(owner);

    const ownerRepository = new ForexResearchRepository(getDb(), owner);
    await requestForexResearch(
      {
        db: getDb(),
        user: owner,
        client: clientReplying(goodOutputFor()),
        model: "claude-opus-5-5",
        family: "opus",
        loadFacts: (ids) => loadForexResearchFacts(owner, ids),
      },
      { ideaIds: [ideaId] },
    );

    const ownerVerdicts = await ownerRepository.latestPerIdea([ideaId]);
    expect(ownerVerdicts.size).toBe(1);

    const otherRepository = new ForexResearchRepository(getDb(), other);
    const otherVerdicts = await otherRepository.latestPerIdea([ideaId]);
    expect(otherVerdicts.size).toBe(0);
  });

  it("cannot attach a verdict to another user's idea: the composite foreign key rejects it", async () => {
    const owner = await insertBareUser("iso-write-owner");
    const other = await insertBareUser("iso-write-other");
    const ideaId = await seedForexIdea(owner);

    const [request] = await getDb()
      .insert(analysisRequests)
      .values({
        userId: other.id,
        subjectKind: "forex_research",
        subjectId: crypto.randomUUID(),
        inputs: { subject: "forex_research", facts: { ideas: [] } },
        promptVersion: "forex-research@1",
        model: "footprint",
      })
      .returning({ id: analysisRequests.id });
    if (!request) throw new Error("test setup: no request row");

    const repository = new ForexResearchRepository(getDb(), other);
    await expect(
      repository.storeAccepted({
        requestId: request.id,
        completion: {
          outcome: "accepted",
          output: { overview: "x", ideas: [] },
          reason: null,
          model: "footprint",
          inputTokens: 1,
          outputTokens: 1,
        },
        verdicts: [
          {
            ideaId,
            position: 0,
            verdict: "enter",
            justification: "x",
            alerts: [],
            inputsCited: ["ideas.0"],
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it("cannot attach a verdict to another user's analysis request: the composite foreign key rejects it", async () => {
    const owner = await insertBareUser("iso-write-request-owner");
    const other = await insertBareUser("iso-write-request-other");
    const ideaId = await seedForexIdea(other);

    const [ownRequest] = await getDb()
      .insert(analysisRequests)
      .values({
        userId: owner.id,
        subjectKind: "forex_research",
        subjectId: crypto.randomUUID(),
        inputs: { subject: "forex_research", facts: { ideas: [] } },
        promptVersion: "forex-research@1",
        model: "footprint",
      })
      .returning({ id: analysisRequests.id });
    if (!ownRequest) throw new Error("test setup: no request row");

    const repository = new ForexResearchRepository(getDb(), other);
    await expect(
      repository.storeAccepted({
        requestId: ownRequest.id,
        completion: {
          outcome: "accepted",
          output: { overview: "x", ideas: [] },
          reason: null,
          model: "footprint",
          inputTokens: 1,
          outputTokens: 1,
        },
        verdicts: [
          {
            ideaId,
            position: 0,
            verdict: "enter",
            justification: "x",
            alerts: [],
            inputsCited: ["ideas.0"],
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it("refuses to edit a stored verdict: the append-only trigger rejects the update", async () => {
    const owner = await insertBareUser("append-only");
    const ideaId = await seedForexIdea(owner);

    const result = await requestForexResearch(
      {
        db: getDb(),
        user: owner,
        client: clientReplying(goodOutputFor()),
        model: "claude-opus-5-5",
        family: "opus",
        loadFacts: (ids) => loadForexResearchFacts(owner, ids),
      },
      { ideaIds: [ideaId] },
    );
    if (result.status !== "accepted") throw new Error("expected accepted");
    const [verdict] = result.verdicts;
    if (!verdict) throw new Error("expected a stored verdict");

    await expect(
      getDb()
        .update(forexIdeaVerdicts)
        .set({ justification: "edited" })
        .where(eq(forexIdeaVerdicts.id, verdict.id)),
    ).rejects.toMatchObject({ cause: { message: immutable } });
  });
});
