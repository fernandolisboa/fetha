import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";
import { analysisObjectKinds, analysisSubjectKinds } from "@fetha/contracts";

import * as analysisV1 from "./analysis/v1";
import * as analysisV2 from "./analysis/v2";
import * as analysisV3 from "./analysis/v3";
import * as chatV1 from "./chat/v1";
import * as chatV2 from "./chat/v2";
import * as chatV3 from "./chat/v3";
import * as chatV4 from "./chat/v4";
import * as chatV5 from "./chat/v5";
import * as chatV6 from "./chat/v6";
import * as chatV7 from "./chat/v7";
import * as chatV8 from "./chat/v8";
import * as chatV9 from "./chat/v9";
import * as chatWebSearchV1 from "./chat-web-search/v1";
import * as filingLabelV1 from "./filing-label/v1";
import * as forexResearchV1 from "./forex-research/v1";
import * as researchV1 from "./research/v1";
import {
  analysisPrompt,
  chatPrompt,
  filingLabelPrompt,
  forexResearchPrompt,
  researchPrompt,
  webSearchFamily,
  webSearchPrompt,
} from "./index";

const releasedBeforeSuggestions = analysisSubjectKinds.filter(
  (subject): subject is analysisV2.ReleasedSubject =>
    subject !== "suggestion" && subject !== "research" && subject !== "forex_research",
);

// A released prompt's text never changes: editing it means adding a new
// version file and pointing `analysisPrompt` there (docs/adr/0057), so a
// stored request's version always names the text that was sent.
function digest(prompt: typeof analysisV1 | typeof analysisV2): string {
  const rendered = releasedBeforeSuggestions.map((subject) =>
    prompt.render({ subject, facts: {} }),
  );
  return createHash("sha256")
    .update([prompt.system, ...rendered].join("\n\u0000\n"))
    .digest("hex");
}

function digestV3(): string {
  const rendered = analysisObjectKinds.map((subject) => analysisV3.render({ subject, facts: {} }));
  return createHash("sha256")
    .update([analysisV3.system, ...rendered].join("\n\u0000\n"))
    .digest("hex");
}

describe("released prompt versions", () => {
  it("analysis@1 is frozen", () => {
    expect(analysisV1.version).toBe("analysis@1");
    expect(digest(analysisV1)).toBe(
      "6518299b80d13f98631833c0a24d3553bb56ba3319ffe0979905ad78b5289813",
    );
  });

  it("analysis@2 is frozen", () => {
    expect(analysisV2.version).toBe("analysis@2");
    expect(digest(analysisV2)).toBe(
      "4565ff49d9c4601dbb69a7d178f8f425bbedcd1057d7756d2bf4ac0eca315250",
    );
  });

  it("analysis@3 is frozen", () => {
    expect(analysisV3.version).toBe("analysis@3");
    expect(digestV3()).toBe("c1b27e3fc9b49709c63d3c8297f46df2e69d6b61098f20a941befb8bc3748234");
  });

  it("new requests use analysis@3", () => {
    expect(analysisPrompt.version).toBe(analysisV3.version);
    expect(analysisPrompt.system).toBe(analysisV3.system);
  });

  it("research@1 is frozen", () => {
    expect(researchV1.version).toBe("research@1");
    expect(
      createHash("sha256")
        .update(
          [researchV1.system, researchV1.render({ subject: "research", facts: {} })].join(
            "\n\u0000\n",
          ),
        )
        .digest("hex"),
    ).toBe("a11248d197007f9a640542d91a88188c85ad1b15a3f568de6889e4b3363192a2");
  });

  it("new researches use research@1", () => {
    expect(researchPrompt.version).toBe(researchV1.version);
    expect(researchPrompt.system).toBe(researchV1.system);
  });

  it("forex-research@1 is frozen", () => {
    expect(forexResearchV1.version).toBe("forex-research@1");
    expect(
      createHash("sha256")
        .update(
          [
            forexResearchV1.system,
            forexResearchV1.render({ subject: "forex_research", facts: {} }),
          ].join("\n\u0000\n"),
        )
        .digest("hex"),
    ).toBe("03098e5cd66e84fb40858df2c385ec4505fa5f86dbe0398bd66fbbde45350878");
  });

  it("new forex researches use forex-research@1", () => {
    expect(forexResearchPrompt.version).toBe(forexResearchV1.version);
    expect(forexResearchPrompt.system).toBe(forexResearchV1.system);
  });

  it("filing-label@1 is frozen", () => {
    expect(filingLabelV1.version).toBe("filing-label@1");
    const rendered = filingLabelV1.render({
      companyName: "EXEMPLO S.A.",
      category: "material_fact",
      kind: null,
      subject: "Assunto",
      deliveredOn: "2026-10-13",
    });
    expect(
      createHash("sha256")
        .update([filingLabelV1.system, rendered].join("\n\u0000\n"))
        .digest("hex"),
    ).toBe("6c0f3f65e8b4e611b120e865c5e508d57fed05b63304ebe9e240ceca9ac98806");
  });

  it("new filing labels use filing-label@1", () => {
    expect(filingLabelPrompt.version).toBe(filingLabelV1.version);
  });

  it("chat@1 is frozen", () => {
    expect(chatV1.version).toBe("chat@1");
    const subject = { kind: "asset", ticker: "PETR4", underlying: "PETR4" } as const;
    const past = { question: "p", reply: "r", newestClose: "21/12/2026" };
    const rendered = [
      chatV1.renderQuestion({
        question: "q <&>",
        subject,
        today: "22/12/2026",
        newestClose: "21/12/2026",
      }),
      chatV1.renderPastQuestion({ ...past, facts: [{ close: "R$ 1,00" }] }),
      chatV1.renderPastQuestion({ ...past, facts: [] }),
      chatV1.renderPastQuestion({ ...past, facts: null }),
      chatV1.renderToolFacts({ close: "<R$ 1,00>" }),
      chatV1.renderCorrection(["1,00", "<2>"], { canRead: true }),
      chatV1.renderCorrection(["1,00"], { canRead: false }),
    ];
    expect(
      createHash("sha256")
        .update([chatV1.system, ...rendered].join("\n\u0000\n"))
        .digest("hex"),
    ).toBe("c6944057ea1bbdc027c01000cc33f673495e12018a08239aea0900f6e6b6a2ad");
  });

  it("chat@2 is frozen", () => {
    expect(chatV2.version).toBe("chat@2");
    expect(createHash("sha256").update(chatV2.system).digest("hex")).toBe(
      "52d643f41c70aff40f27170498a341d38cbfee0b6c3cb0cc3e3765bec2d579f0",
    );
    expect(chatV2.renderQuestion).toBe(chatV1.renderQuestion);
    expect(chatV2.renderPastQuestion).toBe(chatV1.renderPastQuestion);
    expect(chatV2.renderToolFacts).toBe(chatV1.renderToolFacts);
    expect(chatV2.renderCorrection).toBe(chatV1.renderCorrection);
  });

  it("chat@3 is frozen", () => {
    expect(chatV3.version).toBe("chat@3");
    const subject = { kind: "held_operation", ticker: null, underlying: "PETR4" } as const;
    const past = { question: "p", reply: "r", newestClose: "21/12/2026" };
    const rendered = [
      chatV3.renderQuestion({
        question: "q <&>",
        subject,
        today: "22/12/2026",
        newestClose: "21/12/2026",
      }),
      chatV3.renderPastQuestion({ ...past, facts: [{ close: "R$ 1,00" }] }),
      chatV3.renderPastQuestion({ ...past, facts: [] }),
      chatV3.renderPastQuestion({ ...past, facts: null }),
      chatV3.renderToolFacts({ close: "<R$ 1,00>" }),
      chatV3.renderCorrection(["1,00", "<2>"], { canRead: true }),
      chatV3.renderCorrection(["1,00"], { canRead: false }),
    ];
    expect(
      createHash("sha256")
        .update([chatV3.system, ...rendered].join("\n\u0000\n"))
        .digest("hex"),
    ).toBe("f3501a1a314c5b49d77a290c29604231938978383a4203f976c096a5e4883b6a");
  });

  it("chat@4 is frozen", () => {
    expect(chatV4.version).toBe("chat@4");
    const subject = { kind: "asset", ticker: "PETR4", underlying: "PETR4" } as const;
    const past = { question: "p", reply: "r", newestClose: "21/12/2026" };
    const problems = {
      uncitedFigures: ["1,00", "<2>"],
      needSource: ["3,00"],
      unknownSources: ["w9"],
      noSource: true,
    };
    const rendered = [
      chatV4.renderQuestion({
        question: "q <&>",
        subject,
        today: "22/12/2026",
        newestClose: "21/12/2026",
      }),
      chatV4.renderPastQuestion({ ...past, facts: [{ close: "R$ 1,00" }], web: [{ id: "w1" }] }),
      chatV4.renderPastQuestion({ ...past, facts: [], web: [{ id: "w1" }] }),
      chatV4.renderPastQuestion({ ...past, facts: null, web: [{ id: "w1" }] }),
      chatV4.renderToolFacts({ close: "<R$ 1,00>" }),
      chatV4.renderCorrection(problems, { canRead: true }),
      chatV4.renderCorrection(problems, { canRead: false }),
    ];
    expect(
      createHash("sha256")
        .update([chatV4.system, ...rendered].join("\n\u0000\n"))
        .digest("hex"),
    ).toBe("74e622a72e793ebd6bf469138c04ba4b4765e1964bfb916314961c02445f645b");
  });

  it("chat@5 is frozen", () => {
    expect(chatV5.version).toBe("chat@5");
    expect(createHash("sha256").update(chatV5.system).digest("hex")).toBe(
      "3bef40f8adadffea908b448a4138adb0d92aa9ffa5826aa9af995b86403919ee",
    );
    const subject = { kind: "exchange_rate", ticker: "USDBRL", underlying: "USDBRL" } as const;
    const past = { question: "p", reply: "r", newestClose: "21/12/2026" };
    const problems = {
      uncitedFigures: ["1,00", "<2>"],
      needSource: ["3,00"],
      unknownSources: ["w9"],
      noSource: true,
    };
    const rendered = [
      chatV5.renderQuestion({
        question: "q <&>",
        subject,
        today: "22/12/2026",
        newestClose: "21/12/2026",
      }),
      chatV5.renderPastQuestion({ ...past, facts: [{ rate: "R$ 5,00" }], web: [{ id: "w1" }] }),
      chatV5.renderPastQuestion({ ...past, facts: [], web: [{ id: "w1" }] }),
      chatV5.renderPastQuestion({ ...past, facts: null, web: [{ id: "w1" }] }),
      chatV5.renderToolFacts({ rate: "<R$ 5,00>" }),
      chatV5.renderCorrection(problems, { canRead: true }),
      chatV5.renderCorrection(problems, { canRead: false }),
    ];
    expect(createHash("sha256").update(rendered.join("\n\u0000\n")).digest("hex")).toBe(
      "1af91b7f4f237e9e0f416f86342a939e8aba8defe7c0be0f49f62e5ca8db2998",
    );
  });

  it("chat@6 is frozen", () => {
    expect(chatV6.version).toBe("chat@6");
    expect(createHash("sha256").update(chatV6.system).digest("hex")).toBe(
      "3901fdef08df44ed83bbf021509e5c18ff553f731a0acff56aac48969b802a38",
    );
    const subject = { kind: "exchange_rate", ticker: "USDBRL", underlying: "USDBRL" } as const;
    const past = { question: "p", reply: "r", newestClose: "21/12/2026" };
    const problems = {
      uncitedFigures: ["1,00", "<2>"],
      needSource: ["3,00"],
      unknownSources: ["w9"],
      noSource: true,
    };
    const rendered = [
      chatV6.renderQuestion({
        question: "q <&>",
        subject,
        today: "22/12/2026",
        newestClose: "21/12/2026",
      }),
      chatV6.renderPastQuestion({ ...past, facts: [{ rate: "R$ 5,00" }], web: [{ id: "w1" }] }),
      chatV6.renderPastQuestion({ ...past, facts: [], web: [{ id: "w1" }] }),
      chatV6.renderPastQuestion({ ...past, facts: null, web: [{ id: "w1" }] }),
      chatV6.renderToolFacts({ rate: "<R$ 5,00>" }),
      chatV6.renderCorrection(problems, { canRead: true }),
      chatV6.renderCorrection(problems, { canRead: false }),
    ];
    expect(createHash("sha256").update(rendered.join("\n\u0000\n")).digest("hex")).toBe(
      "1af91b7f4f237e9e0f416f86342a939e8aba8defe7c0be0f49f62e5ca8db2998",
    );
  });

  it("chat@7 is frozen", () => {
    expect(chatV7.version).toBe("chat@7");
    expect(createHash("sha256").update(chatV7.system).digest("hex")).toBe(
      "bd7fdf04f1379dc6832ef270536b64433450f8a25bda90e500a72500db1bc632",
    );
    const subject = { kind: "exchange_rate", ticker: "USDBRL", underlying: "USDBRL" } as const;
    const past = { question: "p", reply: "r", newestClose: "21/12/2026" };
    const problems = {
      uncitedFigures: ["1,00", "<2>"],
      needSource: ["3,00"],
      unknownSources: ["w9"],
      noSource: true,
    };
    const rendered = [
      chatV7.renderQuestion({
        question: "q <&>",
        subject,
        today: "22/12/2026",
        newestClose: "21/12/2026",
      }),
      chatV7.renderPastQuestion({ ...past, facts: [{ rate: "R$ 5,00" }], web: [{ id: "w1" }] }),
      chatV7.renderPastQuestion({ ...past, facts: [], web: [{ id: "w1" }] }),
      chatV7.renderPastQuestion({ ...past, facts: null, web: [{ id: "w1" }] }),
      chatV7.renderToolFacts({ rate: "<R$ 5,00>" }),
      chatV7.renderCorrection(problems, { canRead: true }),
      chatV7.renderCorrection(problems, { canRead: false }),
    ];
    expect(createHash("sha256").update(rendered.join("\n\u0000\n")).digest("hex")).toBe(
      "1af91b7f4f237e9e0f416f86342a939e8aba8defe7c0be0f49f62e5ca8db2998",
    );
  });

  it("chat@8 is frozen", () => {
    expect(chatV8.version).toBe("chat@8");
    expect(createHash("sha256").update(chatV8.system).digest("hex")).toBe(
      "9b3864d8502fd8b020f8ce1101568fb8fd32d25b84c7e663a7d68e58cd5da0a2",
    );
    const subject = { kind: "exchange_rate", ticker: "USDBRL", underlying: "USDBRL" } as const;
    const past = { question: "p", reply: "r", newestClose: "21/12/2026" };
    const problems = {
      uncitedFigures: ["1,00", "<2>"],
      needSource: ["3,00"],
      unknownSources: ["w9"],
      noSource: true,
    };
    const rendered = [
      chatV8.renderQuestion({
        question: "q <&>",
        subject,
        today: "22/12/2026",
        newestClose: "21/12/2026",
      }),
      chatV8.renderPastQuestion({ ...past, facts: [{ rate: "R$ 5,00" }], web: [{ id: "w1" }] }),
      chatV8.renderPastQuestion({ ...past, facts: [], web: [{ id: "w1" }] }),
      chatV8.renderPastQuestion({ ...past, facts: null, web: [{ id: "w1" }] }),
      chatV8.renderToolFacts({ rate: "<R$ 5,00>" }),
      chatV8.renderCorrection(problems, { canRead: true }),
      chatV8.renderCorrection(problems, { canRead: false }),
    ];
    expect(createHash("sha256").update(rendered.join("\n\u0000\n")).digest("hex")).toBe(
      "1af91b7f4f237e9e0f416f86342a939e8aba8defe7c0be0f49f62e5ca8db2998",
    );
  });

  it("chat@9 is frozen", () => {
    expect(chatV9.version).toBe("chat@9");
    expect(createHash("sha256").update(chatV9.system).digest("hex")).toBe(
      "31173530778da7b0ec7f9c0fef6c562fdc09743827ee17cfbf76ba9445bc29ef",
    );
    const subject = { kind: "exchange_rate", ticker: "USDBRL", underlying: "USDBRL" } as const;
    const past = { question: "p", reply: "r", newestClose: "21/12/2026" };
    const problems = {
      uncitedFigures: ["1,00", "<2>"],
      needSource: ["3,00"],
      unknownSources: ["w9"],
      noSource: true,
    };
    const rendered = [
      chatV9.renderQuestion({
        question: "q <&>",
        subject,
        today: "22/12/2026",
        newestClose: "21/12/2026",
      }),
      chatV9.renderPastQuestion({ ...past, facts: [{ rate: "R$ 5,00" }], web: [{ id: "w1" }] }),
      chatV9.renderPastQuestion({ ...past, facts: [], web: [{ id: "w1" }] }),
      chatV9.renderPastQuestion({ ...past, facts: null, web: [{ id: "w1" }] }),
      chatV9.renderToolFacts({ rate: "<R$ 5,00>" }),
      chatV9.renderCorrection(problems, { canRead: true }),
      chatV9.renderCorrection(problems, { canRead: false }),
    ];
    expect(createHash("sha256").update(rendered.join("\n\u0000\n")).digest("hex")).toBe(
      "1af91b7f4f237e9e0f416f86342a939e8aba8defe7c0be0f49f62e5ca8db2998",
    );
  });

  it("new chat questions use chat@9", () => {
    expect(chatPrompt.version).toBe(chatV9.version);
    expect(chatPrompt.system).toBe(chatV9.system);
  });

  it("chat-web-search@1 is frozen", () => {
    expect(chatWebSearchV1.version).toBe("chat-web-search@1");
    expect(
      createHash("sha256")
        .update(
          [chatWebSearchV1.system, chatWebSearchV1.render("PETR4 dividendos")].join("\n\u0000\n"),
        )
        .digest("hex"),
    ).toBe("eac2d22e0efbc992b964fdc8cad90970b12c1801629f88513263e9f9aecf5e13");
  });

  it("searches the web with chat-web-search@1 on the cheapest family", () => {
    expect(webSearchPrompt.version).toBe(chatWebSearchV1.version);
    expect(webSearchPrompt.system).toBe(chatWebSearchV1.system);
    expect(webSearchFamily).toBe("haiku");
  });
});
