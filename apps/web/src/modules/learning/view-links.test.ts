import { describe, expect, it } from "vitest";

import { lessonsViewOf, lessonsViews, VIEW_PATH } from "./view-links";

describe("lessonsViewOf", () => {
  it("reads back the view of every tab's own path", () => {
    for (const view of lessonsViews) {
      const ver = new URL(VIEW_PATH[view], "https://fetha.test").searchParams.get("ver");
      expect(lessonsViewOf(ver ?? undefined)).toBe(view);
    }
    expect(VIEW_PATH.tecnicas).toBe("/aprender?ver=tecnicas");
  });

  it("falls back to Jornada for an unknown or repeated parameter", () => {
    expect(lessonsViewOf("outra")).toBe("jornada");
    expect(lessonsViewOf("jornada-x")).toBe("jornada");
    expect(lessonsViewOf(["tecnicas", "temas"])).toBe("jornada");
    expect(lessonsViewOf(undefined)).toBe("jornada");
  });
});
