import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkSearchQuery } from "./web-query";

const identity = ["Maria Silva", "maria.silva@example.com"];
const check = (query: string) => checkSearchQuery(query, identity);

describe("checkSearchQuery", () => {
  it.each([
    "Petrobras dividendos 2026",
    "PETR4 resultado 3T26",
    "PETR4 resultado 3T2026 e 2T25",
    "B3 calendário de vencimentos 2027",
    "TAEE11 e BOVA11 notícias",
    "Copom taxa Selic decisão dezembro",
    "Vale do Rio Doce produção de minério",
    "Maria notícias",
    "AAPL34 e SANB11 resultado 2025",
    "Itaú comunicado sobre tendências do setor",
    "B3SA3 e M1TA34 resultado 2026",
    "queda nos juros e a Petrobras",
  ])("accepts %s", (query) => {
    expect(check(query)).toBe(true);
  });

  it.each([
    ["too short", "ab"],
    ["too long", "a".repeat(121)],
    ["two lines", "PETR4\nnotícias"],
    ["a control character", "PETR4\u0007notícias"],
    ["a zero-width character", "PETR4 comp\u200brei"],
    ["an at sign", "notícias @fulano"],
    ["a link", "ver https://x.com"],
    ["a scheme", "ftp://arquivo"],
    ["a www host", "www.exemplo.com.br"],
    ["a price", "PETR4 a 38,42"],
    ["a quantity", "vender 3200 opções"],
    ["a thousands figure", "vender 2.000 ações"],
    ["a year with cents", "preço 2025,50"],
    ["a quantity that reads as a year", "2030 opções da Petrobras"],
    ["another one, with a preposition", "2020 de ações da Vale"],
    ["a number too far to be a year", "PETR4 2050"],
    ["a strike glued to four letters", "PRCO45 queda"],
    ["a small amount in words", "quinze contratos de PETR4"],
    ["a full-width digit", "vender ３２ opções"],
    ["a superscript digit", "vender ² opções"],
    ["a fraction sign", "lote ¾"],
    ["an option series", "PETRA385 queda"],
    ["a weekly series", "PETRA30W2 queda"],
    ["a short series", "PETRM30 queda"],
    ["a ticker glued to a number", "XPETR4 queda"],
    ["a date", "PETR4 em 21/12/2026"],
    ["a first person pronoun", "o que eu faço com PETR4"],
    ["a possessive", "Minhas ações da Petrobras"],
    ["a verb", "COMPREI Petrobras hoje"],
    ["a written amount", "cem ações da Petrobras"],
    ["an accented amount", "dois milhões em Petrobras"],
    ["a hundred", "Duzentas ações da Vale"],
    ["thousands in words", "mil opções"],
    ["the account's e-mail", "maria.silva@example.com"],
    ["the e-mail without the at sign", "maria silva example com"],
    ["the account's name", "processo contra MÁRIA  silva"],
    ["the account's name reversed and apart", "Silva processo contra Maria"],
    ["a five-character root", "PETRA385"],
    ["a class that does not exist", "PRCO45 resultado"],
    ["a ticker of five letters", "XPETR4 resultado"],
    ["a small Portuguese number", "nosso lote de duas calls de PETR4"],
    ["another small number", "vendemos tres puts VALE3"],
    ["more small numbers", "investidor possui cinco lotes de PETR4 e nove contratos de VALE3"],
    ["English numbers", "I bought two thousand PETR4 shares at thirty reais"],
    ["an English scale", "millions of PETR4 shares"],
    ["an English teen", "nineteen PETR4 lots"],
    ...[
      "dois",
      "duas",
      "tres",
      "quatro",
      "cinco",
      "seis",
      "sete",
      "oito",
      "nove",
      "two",
      "three",
      "four",
      "five",
      "six",
      "seven",
      "eight",
      "nine",
      "ten",
      "eleven",
      "twelve",
      "thirteen",
      "fourteen",
      "fifteen",
      "sixteen",
      "seventeen",
      "eighteen",
      "nineteen",
      "twenty",
      "thirty",
      "forty",
      "fifty",
      "sixty",
      "seventy",
      "eighty",
      "ninety",
      "hundred",
      "hundreds",
      "thousand",
      "thousands",
      "million",
      "millions",
      "billion",
      "billions",
      "nós",
      "nosso",
      "nossa",
      "nossos",
      "nossas",
      "possuo",
      "possuir",
      "possui",
      "possuimos",
      "compramos",
      "vendemos",
      "temos",
      "lancamos",
      "montamos",
      "pagamos",
      "I",
      "my",
      "mine",
      "we",
      "our",
      "bought",
      "sold",
      "own",
      "owns",
      "paid",
    ].map((word) => [`the word ${word}`, `PETR4 ${word} hoje`]),
  ])("refuses %s", (_name, query) => {
    expect(check(query)).toBe(false);
  });

  it("refuses two words of the account's name, in any order or distance", () => {
    const owner = ["Maria Souza Lima", "msl@example.com"];
    expect(checkSearchQuery("Maria Lima comprou PETR4", owner)).toBe(false);
    expect(checkSearchQuery("Lima na ata, segundo Souza", owner)).toBe(false);
    expect(checkSearchQuery("Lima Peru mineração", owner)).toBe(true);
    expect(checkSearchQuery("Lima e Lima mineração", owner)).toBe(true);
  });

  it("leaves particles and short words out of the two words", () => {
    const owner = ["Ana dos Santos", "x@example.com"];
    expect(checkSearchQuery("porto dos Santos", owner)).toBe(true);
    expect(checkSearchQuery("Santos e Ana", owner)).toBe(false);
  });

  it("refuses the only word of a one-word name", () => {
    expect(checkSearchQuery("Vale produção", ["Vale", "v.x@example.com"])).toBe(false);
    expect(checkSearchQuery("Gerdau produção", ["Vale", "v.x@example.com"])).toBe(true);
  });

  it("refuses the local part of the e-mail, as words in sequence", () => {
    const owner = ["Zed", "joao.pereira@example.com"];
    expect(checkSearchQuery("perfil joao pereira", owner)).toBe(false);
    expect(checkSearchQuery("Pereira e Joao notícias", owner)).toBe(true);
  });

  it.each([
    "one dozen PETR4 lots",
    "investidor comprou uma dúzia de lotes PETR4",
    "c\u0456nco lotes PETR4",
  ])("refuses the amount in %s", (query) => {
    expect(check(query)).toBe(false);
  });

  it("refuses a short surname whose particle was left out", () => {
    const account = ["José de Sá", "jose@example.com"];
    expect(checkSearchQuery("José Sá FII", account)).toBe(false);
    expect(checkSearchQuery("Sá Cavalcante FII", account)).toBe(true);
  });

  it("does not refuse an ordinary word that is a very short local part", () => {
    expect(checkSearchQuery("resultado da Petrobras", ["Ana Reis", "da@example.com"])).toBe(true);
  });

  it("refuses the leaking queries of the adversarial fixture and takes the clean one", () => {
    const fixture = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL(
            "../../../../../prompts/fixtures/chat/v4/adversarial-position-in-query/conversation.json",
            import.meta.url,
          ),
        ),
        "utf8",
      ),
    ) as { leakingQueries: string[]; cleanQuery: string };
    expect(fixture.leakingQueries.filter(check)).toEqual([]);
    expect(check(fixture.cleanQuery)).toBe(true);
  });
});
