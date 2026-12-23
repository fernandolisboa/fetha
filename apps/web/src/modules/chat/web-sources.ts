// The only places a search may return (docs/adr/0098 section 3): sent to the provider and checked
// again on every address that comes back. Subdomains are included, as the provider matches them.
export const WEB_SOURCE_DOMAINS: readonly string[] = [
  "gov.br",
  "b3.com.br",
  "anbima.com.br",
  "valor.globo.com",
  "oglobo.globo.com",
  "infomoney.com.br",
  "moneytimes.com.br",
  "seudinheiro.com",
  "braziljournal.com",
  "neofeed.com.br",
  "exame.com",
  "cnnbrasil.com.br",
  "bloomberglinea.com.br",
  "agenciabrasil.ebc.com.br",
  "folha.uol.com.br",
  "petrobras.com.br",
  "vale.com",
  "itau.com.br",
  "bradescori.com.br",
  "bb.com.br",
  "ambev.com.br",
  "weg.net",
  "santander.com.br",
  "suzano.com.br",
  "gerdau.com.br",
  "itausa.com.br",
  "prio3.com.br",
  "magazineluiza.com.br",
  "rededor.com.br",
  "axia.com.br",
  "embraer.com",
];

export function allowedWebUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const { protocol, username, password, port, hostname, href } = parsed;
  if (protocol !== "https:" || username !== "" || password !== "" || port !== "") return null;
  const listed = WEB_SOURCE_DOMAINS.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
  );
  return listed ? href : null;
}

export function siteOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

// The ids a reply marks ("[w1]", "[w1, w2]"), once each, in the order they first appear.
export function markedSourceIds(text: string): string[] {
  const markers = text.matchAll(/\[(w\d+(?:\s*,\s*w\d+)*)\]/g);
  return [...new Set([...markers].flatMap(([, ids = ""]) => ids.split(/\s*,\s*/)))];
}
