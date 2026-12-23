import { describe, expect, it } from "vitest";

import { allowedWebUrl, markedSourceIds, siteOf, WEB_SOURCE_DOMAINS } from "./web-sources";

describe("allowedWebUrl", () => {
  it.each([
    "https://www.gov.br/cvm/pt-br",
    "https://dados.cvm.gov.br/x?y=1",
    "https://www.b3.com.br/pt_br/noticias/",
    "https://valor.globo.com/empresas/",
    "https://braziljournal.com/a",
  ])("accepts %s", (url) => {
    expect(allowedWebUrl(url)).toBe(new URL(url).href);
  });

  it.each([
    "http://www.b3.com.br/",
    "https://user:secret@b3.com.br/",
    "https://user@b3.com.br/",
    "https://b3.com.br:8443/",
    "https://evilb3.com.br/",
    "https://b3.com.br.evil.com/",
    "https://globo.com/",
    "https://example.com/?u=b3.com.br",
    "javascript:alert(1)",
    "not a url",
  ])("refuses %s", (url) => {
    expect(allowedWebUrl(url)).toBeNull();
  });

  it("names the site without www", () => {
    expect(siteOf("https://www.infomoney.com.br/a")).toBe("infomoney.com.br");
    expect(siteOf("https://ri.petrobras.com.br/a")).toBe("ri.petrobras.com.br");
  });

  it("lists bare ASCII domains", () => {
    for (const domain of WEB_SOURCE_DOMAINS) expect(domain).toMatch(/^[a-z0-9.-]+$/);
    expect(new Set(WEB_SOURCE_DOMAINS).size).toBe(WEB_SOURCE_DOMAINS.length);
  });
});

describe("markedSourceIds", () => {
  it("reads single and grouped markers, once each, in order", () => {
    expect(markedSourceIds("a [w2]. b [w1, w2] e [w10,w3].")).toEqual(["w2", "w1", "w10", "w3"]);
    expect(markedSourceIds("nada [sem web] [1] w1 [x1]")).toEqual([]);
  });
});
