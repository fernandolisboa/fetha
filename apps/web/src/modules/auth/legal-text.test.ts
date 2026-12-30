import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import * as databaseSchema from "@/db/schema";
import { ACCESS_LOG_RETENTION_DAYS } from "@/modules/audit";

import { ACCOUNT_BUCKET_RETENTION_SECONDS } from "./account-rate-limit";
import { legalText, termsChangeSummaryFor } from "./legal-text";
import { SESSION_EXPIRES_IN_DAYS } from "./session-lifetime";
import { CURRENT_TERMS_VERSION } from "./terms";
import { UNVERIFIED_ACCOUNT_RETENTION_HOURS } from "./unverified-accounts";

function versionDate(version: string): string {
  const [year, month, day] = version.slice(0, 10).split("-");
  return `${day ?? ""}/${month ?? ""}/${year ?? ""}`;
}

function fullText(language: keyof typeof legalText): string {
  const { terms, privacy } = legalText[language];
  return [terms, privacy]
    .flatMap((document) => document.sections.flatMap((section) => section.paragraphs))
    .join(" ");
}

// Where the privacy policy names what each user-scoped table holds. A new table with a `user_id`
// fails the test below until the policy names it, or the entry says which text already does.
const policyPhraseByTable: Record<string, { en: string; ptBR: string }> = {
  access_log: {
    en: "Access log: each time Fetha reads",
    ptBR: "Registro de acesso: cada vez que o Fetha lê",
  },
  account: { en: "the password you create", ptBR: "a senha que você cria" },
  ai_settings: {
    en: "Your keys, all optional: your own Anthropic API key",
    ptBR: "Suas chaves, todas opcionais: sua própria chave de API da Anthropic",
  },
  analysis_requests: {
    en: "the AI analyses you request",
    ptBR: "as análises por IA que você pedir",
  },
  analysis_results: {
    en: "the AI analyses you request",
    ptBR: "as análises por IA que você pedir",
  },
  analysis_scores: {
    en: "the AI analyses you request, with how each one turned out",
    ptBR: "as análises por IA que você pedir, com o resultado de cada uma",
  },
  backtest_runs: { en: "your backtests", ptBR: "seus backtests" },
  cash_entries: { en: "Movimentação statement", ptBR: "extrato de Movimentação" },
  chat_conversations: {
    en: "Each conversation, with its questions",
    ptBR: "Cada conversa, com as perguntas",
  },
  chat_exchanges: {
    en: "Each conversation, with its questions",
    ptBR: "Cada conversa, com as perguntas",
  },
  chat_usage: { en: "a usage record", ptBR: "um registro de uso" },
  contemplated_operations: { en: "the operations you study", ptBR: "as operações em estudo" },
  decision_scores: { en: "decision scores", ptBR: "pontuações de decisões" },
  decisions: { en: "your decisions with their theses", ptBR: "suas decisões, com as teses" },
  evaluations: { en: "strategy evaluations", ptBR: "avaliações de estratégias" },
  fill_import_links: {
    en: "a code computed from its data",
    ptBR: "um código calculado a partir dos dados dela",
  },
  fills: { en: "the fills you enter by hand", ptBR: "as execuções lançadas manualmente" },
  forex_backfill_state: {
    en: "the prices and trading conditions fetched",
    ptBR: "as cotações e as condições de negociação",
  },
  forex_backtest_summaries: {
    en: "the backtest summaries behind them",
    ptBR: "os resumos de backtest por trás delas",
  },
  forex_candles: {
    en: "the prices and trading conditions fetched",
    ptBR: "as cotações e as condições de negociação",
  },
  forex_idea_scores: {
    en: "with how each one turned out and the backtest",
    ptBR: "com o resultado de cada uma e os resumos",
  },
  forex_idea_verdicts: {
    en: "Fetha's opinions on your forex ideas",
    ptBR: "as opiniões do Fetha sobre as suas ideias de forex",
  },
  forex_ideas: {
    en: "and your forex ideas",
    ptBR: "pontuações de decisões e as suas ideias de forex",
  },
  forex_instrument_specs: {
    en: "the prices and trading conditions fetched",
    ptBR: "as cotações e as condições de negociação",
  },
  forex_provider_calls: {
    en: "how many calls were made to each provider",
    ptBR: "quantas chamadas foram feitas a cada provedor",
  },
  forex_settings: { en: "the study account", ptBR: "a conta de estudo" },
  forex_summary_rate_limit: {
    en: "how many backtest summaries you asked for",
    ptBR: "quantos resumos de backtest você pediu",
  },
  invites: { en: "Invitation: when sign-up", ptBR: "Convite: quando o cadastro" },
  lesson_progress: { en: "Lessons: for each lesson", ptBR: "Lições: para cada lição" },
  operation_plan_rules: {
    en: "the operation plans you save",
    ptBR: "os planos de operação que você salva",
  },
  operations: { en: "the operations they form", ptBR: "as operações que elas formam" },
  plan_signals: {
    en: "the alerts of your operation plans",
    ptBR: "os alertas dos seus planos de operação",
  },
  portfolios: {
    en: "the paper portfolios you create",
    ptBR: "as carteiras simuladas que você cria",
  },
  preferences: { en: "Preferences: your theme", ptBR: "Preferências: seu tema" },
  rebalance_proposals: { en: "rebalancing proposals", ptBR: "as propostas de rebalanceamento" },
  rebalance_targets: {
    en: "the target portfolio you set",
    ptBR: "a carteira-alvo que você define",
  },
  research_idea_scores: {
    en: "once an idea reaches its expiry",
    ptBR: "quando a ideia chega ao vencimento",
  },
  research_ideas: { en: "saved with its ideas", ptBR: "guardada com as suas ideias" },
  risk_profiles: { en: "your risk profile", ptBR: "seu perfil de risco" },
  session: { en: "Sessions: when you signed in", ptBR: "Sessões: quando você entrou" },
  signal_reevaluations: {
    en: "signals, their re-evaluations",
    ptBR: "sinais, as reavaliações deles",
  },
  signals: { en: "signals, their re-evaluations", ptBR: "sinais, as reavaliações deles" },
  strategies: { en: "your strategies and their versions", ptBR: "suas estratégias e versões" },
  suggestion_researches: { en: "the researches you ask for", ptBR: "as pesquisas que você pedir" },
  suggestion_sightings: { en: "Suggestions you have seen", ptBR: "Sugestões que você já viu" },
  terms_acceptances: {
    en: "which version of these terms you accepted",
    ptBR: "qual versão destes termos você aceitou",
  },
  watchlist_items: { en: "your watchlist", ptBR: "sua watchlist" },
};

function userScopedTables(): string[] {
  return Object.values(databaseSchema)
    .filter((value) => is(value, PgTable))
    .map((table) => getTableConfig(table))
    .filter(({ columns }) =>
      columns.some(({ name }) => name === "user_id" || name.endsWith("_user_id")),
    )
    .map(({ name }) => name)
    .sort();
}

describe("legal text", () => {
  it("names in the privacy policy what every user-scoped table holds", () => {
    expect(Object.keys(policyPhraseByTable).sort()).toEqual(userScopedTables());
    for (const language of ["en", "ptBR"] as const) {
      const policy = legalText[language].privacy.sections
        .flatMap((section) => section.paragraphs)
        .join(" ");
      for (const [table, phrase] of Object.entries(policyPhraseByTable)) {
        expect(policy, table).toContain(phrase[language]);
      }
    }
  });

  it("dates both documents with the terms version users accept", () => {
    for (const language of ["en", "ptBR"] as const) {
      const { terms, privacy } = legalText[language];
      expect(terms.updated).toContain(versionDate(CURRENT_TERMS_VERSION));
      expect(privacy.updated).toContain(versionDate(CURRENT_TERMS_VERSION));
    }
  });

  it("says in both documents what a web search sends (docs/adr/0098)", () => {
    for (const [language, phrases] of [
      [
        "en",
        [
          "a short query written by the AI goes to Anthropic's search",
          "Fetha refuses a query with amounts, option series or the name or e-mail of your account",
          "can still name the assets and people the conversation is about",
        ],
      ],
      [
        "ptBR",
        [
          "uma consulta curta escrita pela IA vai para a busca da Anthropic",
          "O Fetha recusa consultas com valores, séries de opção ou o nome ou o e-mail da sua conta",
          "ainda pode citar os ativos e as pessoas de que a conversa trata",
        ],
      ],
    ] as const) {
      const { terms, privacy } = legalText[language];
      const summary = termsChangeSummaryFor("2026-12-22.3")[language];
      const texts = [terms, privacy].map((document) =>
        document.sections.flatMap((section) => section.paragraphs).join(" "),
      );
      for (const text of [...texts, summary]) {
        for (const phrase of phrases) expect(text).toContain(phrase);
        expect(text).not.toMatch(/no amounts|sem valores/);
      }
    }
  });

  it("ships the same structure in both languages", () => {
    for (const key of ["terms", "privacy"] as const) {
      const en = legalText.en[key].sections.map((section) => section.paragraphs.length);
      const ptBR = legalText.ptBR[key].sections.map((section) => section.paragraphs.length);
      expect(ptBR).toEqual(en);
    }
  });

  it("states that every decision is the user's own and who answers for a provider token", () => {
    const text = fullText("ptBR");
    expect(text).toContain("Toda decisão que você tomar");
    expect(text).toContain("token de um provedor de dados");
  });

  it("says Fetha suggests operations and never places orders, without the old disclaimer (docs/adr/0067)", () => {
    const ptBR = fullText("ptBR");
    expect(ptBR).toContain("O Fetha sugere operações");
    expect(ptBR).toContain("Uma sugestão ou uma análise pode estar errada");
    expect(ptBR).toContain("não envia nem automatiza ordens");
    expect(ptBR).toContain("toda ordem que você enviar à sua corretora");
    expect(ptBR).not.toMatch(
      /não é recomendação|recomendação de investimento|valores mobiliários|(normas da|[Rr]esolução) CVM/,
    );

    const en = fullText("en");
    expect(en).toContain("Fetha suggests operations");
    expect(en).toContain("does not place or automate orders");
    expect(en).not.toMatch(
      /not a recommendation|investment advice|securities analysis|CVM (rules|regulations|Resolution)/,
    );
  });

  it("gives a private email as the data-request contact", () => {
    for (const language of ["en", "ptBR"] as const) {
      const text = fullText(language);
      expect(text).toContain("fetha@filx.app");
      expect(text).not.toContain("miolos.app");
      expect(text).not.toContain("github.com");
    }
  });

  it("states the retention the code enforces", () => {
    const text = fullText("ptBR");
    expect(text).toContain(`${String(ACCESS_LOG_RETENTION_DAYS)} dias`);
    expect(text).toContain(
      `não for confirmado em ${String(UNVERIFIED_ACCOUNT_RETENTION_HOURS)} horas é apagada`,
    );
    expect(text).toContain("SHA-256");
    expect(text).toContain("Cada e-mail digitado no cadastro");
    expect(ACCOUNT_BUCKET_RETENTION_SECONDS).toBe(60);
    expect(text).toContain("depois de passado um minuto");
    expect(text).toContain(`no máximo, ${String(SESSION_EXPIRES_IN_DAYS)} dias sem uso`);
  });

  it("states the same retention numbers in English", () => {
    const text = fullText("en");
    expect(text).toContain(`after ${String(ACCESS_LOG_RETENTION_DAYS)} days`);
    expect(text).toContain(`within ${String(UNVERIFIED_ACCOUNT_RETENTION_HOURS)} hours is deleted`);
    expect(text).toContain(`at most ${String(SESSION_EXPIRES_IN_DAYS)} days without use`);
  });
});

describe("termsChangeSummaryFor", () => {
  it("has a recorded summary for CURRENT_TERMS_VERSION, in both languages", () => {
    const summary = termsChangeSummaryFor(CURRENT_TERMS_VERSION);
    expect(summary.en.length).toBeGreaterThan(0);
    expect(summary.ptBR.length).toBeGreaterThan(0);
  });

  it("throws for a version with no recorded summary", () => {
    expect(() => termsChangeSummaryFor("1999-01-01.1")).toThrow(/no terms change summary/);
  });
});
