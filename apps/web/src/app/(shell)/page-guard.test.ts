import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const shell = import.meta.dirname;

const pages = readdirSync(shell, { recursive: true, encoding: "utf8" })
  .filter((file) => path.basename(file) === "page.tsx")
  .map((file) => ({ file, source: readFileSync(path.join(shell, file), "utf8") }));

function onlyRedirects(source: string): boolean {
  return /export default function \w+\(\) \{\s*redirect\([^;]*\);\s*\}/.test(source);
}

describe("the pages of the shell", () => {
  it("are found", () => {
    expect(pages.length).toBeGreaterThan(20);
  });

  it.each(pages.filter(({ source }) => !onlyRedirects(source)))(
    "$file sends a signed-out visitor to sign in instead of throwing",
    ({ source }) => {
      expect(source).toMatch(/await requirePageUser\(\)/);
      expect(source).not.toMatch(/\brequireUser\b/);
    },
  );
});
