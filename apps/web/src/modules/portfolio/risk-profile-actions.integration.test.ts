import { afterEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/modules/auth";
import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { RiskProfile } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { user } from "@/modules/auth/schema";
import { deleteTestUser } from "@/db/test/cleanup";

let currentUser: CurrentUser | null = null;

vi.mock("@/modules/auth", async () => {
  const actual = await vi.importActual<typeof import("@/modules/auth")>("@/modules/auth");
  return {
    ...actual,
    forCurrentUser: <T extends UserScopedRepository>(
      db: Database,
      Repository: new (db: Database, user: CurrentUser) => T,
    ): Promise<T> => {
      if (!currentUser) {
        return Promise.reject(new actual.UnauthenticatedError());
      }
      return Promise.resolve(new Repository(db, currentUser));
    },
    requireUser: (): Promise<CurrentUser> => {
      if (!currentUser) {
        return Promise.reject(new actual.UnauthenticatedError());
      }
      return Promise.resolve(currentUser);
    },
  };
});

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { declareRiskProfileAction } = await import("./risk-profile-actions");
const { RiskProfileRepository } = await import("./risk-profile-repository");

function profile(declaredCapital: number): RiskProfile {
  return {
    declaredCapital,
    limits: {
      maxLossPerOperation: "0.02",
      maxExposurePerOperation: "0.1",
      maxOpenOperations: 5,
      maxPremiumBought: "0.05",
    },
  } as RiskProfile;
}

async function signedInUser(label: string): Promise<CurrentUser> {
  const email = uniqueEmail(label);
  createdEmails.push(email);
  currentUser = await insertBareUser(email);
  return currentUser;
}

function uniqueEmail(label: string): string {
  return `fetha-risk-profile-actions-${label}-${crypto.randomUUID()}@example.com`;
}

async function insertBareUser(email: string): Promise<CurrentUser> {
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Test User",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
    });
  if (!row) {
    throw new Error("failed to insert test user");
  }
  return row;
}

const createdEmails: string[] = [];

afterEach(async () => {
  currentUser = null;
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
});

describe("declareRiskProfileAction", () => {
  it("refuses the 21st save in a row and writes nothing for it", async () => {
    const owner = await signedInUser("limit");

    for (let call = 0; call < 20; call += 1) {
      expect(await declareRiskProfileAction(profile(10_000_00))).toEqual({ status: "ok" });
    }
    expect(await declareRiskProfileAction(profile(20_000_00))).toEqual({
      status: "error",
      error: "rate_limited",
    });

    const history = await new RiskProfileRepository(getDb(), owner).history();
    expect(history.map((entry) => entry.profile.declaredCapital)).toEqual([10_000_00]);
  });

  it("keeps one row when the same profile is saved twice", async () => {
    const owner = await signedInUser("twice");

    await declareRiskProfileAction(profile(10_000_00));
    await declareRiskProfileAction(profile(10_000_00));

    expect(await new RiskProfileRepository(getDb(), owner).history()).toHaveLength(1);
  });

  it("refuses an invalid profile", async () => {
    await signedInUser("invalid");

    expect(await declareRiskProfileAction(profile(0))).toEqual({
      status: "error",
      error: "invalid",
    });
  });
});
