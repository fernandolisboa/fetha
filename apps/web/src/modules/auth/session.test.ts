import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.hoisted(() => vi.fn());
const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
const redirect = vi.hoisted(() =>
  vi.fn((href: string): never => {
    throw new Error(`redirect ${href}`);
  }),
);

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(requestHeaders.current) }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("./auth", () => ({ getAuth: () => ({ api: { getSession } }) }));

import {
  requirePageUser,
  requireUser,
  UnauthenticatedError,
  withAuthenticatedAction,
} from "./session";

const user = { id: "u1", name: "Nova", email: "nova@example.com", emailVerified: true };

beforeEach(() => {
  vi.clearAllMocks();
  requestHeaders.current = new Headers();
  getSession.mockResolvedValue(null);
});

describe("requirePageUser", () => {
  it("returns the session's user without renewing the session", async () => {
    getSession.mockResolvedValue({ user });

    await expect(requirePageUser()).resolves.toEqual(user);
    expect(getSession).toHaveBeenCalledWith({
      headers: requestHeaders.current,
      query: { disableRefresh: true },
    });
  });

  it("sends a visitor to sign in, keeping the requested page", async () => {
    requestHeaders.current = new Headers({ "x-fetha-path": "/carteira?carteira=1" });

    await expect(requirePageUser()).rejects.toThrow(
      "redirect /entrar?voltar=%2Fcarteira%3Fcarteira%3D1",
    );
  });

  it.each([
    ["absent", new Headers()],
    ["refused", new Headers({ "x-fetha-path": "//evil.example" })],
  ])("sends to the plain sign-in screen when the path is %s", async (_label, headers) => {
    requestHeaders.current = headers;

    await requirePageUser().catch(() => undefined);

    expect(redirect).toHaveBeenCalledWith("/entrar");
  });
});

describe("requireUser", () => {
  it("keeps the typed error for actions and routes", async () => {
    await expect(requireUser()).rejects.toBeInstanceOf(UnauthenticatedError);
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("withAuthenticatedAction", () => {
  const ended = () => Promise.reject(new UnauthenticatedError());

  it("returns what the action returns", async () => {
    await expect(withAuthenticatedAction(() => Promise.resolve("done"))).resolves.toBe("done");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("sends an ended session to sign in, keeping the page the action was posted from", async () => {
    requestHeaders.current = new Headers({ "x-fetha-path": "/carteira?carteira=1" });

    await expect(withAuthenticatedAction(ended)).rejects.toThrow(
      "redirect /entrar?voltar=%2Fcarteira%3Fcarteira%3D1",
    );
  });

  it.each([
    ["absent", new Headers()],
    ["refused", new Headers({ "x-fetha-path": "//evil.example" })],
  ])("sends to the plain sign-in screen when the path is %s", async (_label, headers) => {
    requestHeaders.current = headers;

    await withAuthenticatedAction(ended).catch(() => undefined);

    expect(redirect).toHaveBeenCalledWith("/entrar");
  });

  it("lets any other failure through", async () => {
    await expect(withAuthenticatedAction(() => Promise.reject(new Error("boom")))).rejects.toThrow(
      "boom",
    );
    expect(redirect).not.toHaveBeenCalled();
  });
});
