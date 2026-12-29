import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchSignedIn } from "./fetch-signed-in";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stub(status: number) {
  const assign = vi.fn<(href: string) => void>();
  vi.stubGlobal("window", {
    location: { pathname: "/ativos/PETR4", search: "?aba=opcoes", assign },
  });
  vi.stubGlobal("fetch", () => Promise.resolve(new Response("{}", { status })));
  return assign;
}

describe("fetchSignedIn", () => {
  it("hands back any answer but 401", async () => {
    const assign = stub(404);
    await expect(fetchSignedIn("/api/x")).resolves.toMatchObject({ status: 404 });
    expect(assign).not.toHaveBeenCalled();
  });

  it("sends an ended session to sign-in with the way back and never settles", async () => {
    const assign = stub(401);
    const settled = vi.fn();
    void fetchSignedIn("/api/x").then(settled, settled);
    await vi.waitFor(() => {
      expect(assign).toHaveBeenCalledWith("/entrar?voltar=%2Fativos%2FPETR4%3Faba%3Dopcoes");
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).not.toHaveBeenCalled();
  });
});
