import { describe, expect, it } from "vitest";
import type { DecimalString, MinorUnits } from "@fetha/contracts";

import {
  readStudyAccountForm,
  studyAccountFormValues,
  type StudyAccountFormValues,
} from "./study-account-form";
import { DEFAULT_STUDY_SETTINGS } from "./study-settings";

const pairs = ["EURUSD", "USDJPY"] as const;

const empty: StudyAccountFormValues = {
  currency: "USD",
  capital: "",
  risk: "",
  leverage: "",
  slippage: "",
  spread: "",
  pairSpreads: { EURUSD: "", USDJPY: "" },
};

describe("studyAccountFormValues", () => {
  it("seeds the fields from the stored settings in pt-BR", () => {
    const values = studyAccountFormValues(
      {
        ...DEFAULT_STUDY_SETTINGS,
        accountCurrency: "EUR",
        capitalMinor: 1234567 as MinorUnits,
        riskFraction: "0.015" as DecimalString,
        leverage: "30" as DecimalString,
        slippagePips: "0.5" as DecimalString,
        spreadPips: "1.2" as DecimalString,
        pairOverrides: { USDJPY: { spreadPips: "1.8" as DecimalString } },
      },
      pairs,
    );
    expect(values).toEqual({
      currency: "EUR",
      capital: "12345,67",
      risk: "1,5",
      leverage: "30",
      slippage: "0,5",
      spread: "1,2",
      pairSpreads: { EURUSD: "", USDJPY: "1,8" },
    });
  });
});

describe("readStudyAccountForm", () => {
  it("reads empty fields as each one's default, clearing each pair's own spread", () => {
    expect(readStudyAccountForm(empty, pairs, {})).toEqual({
      ok: true,
      patch: {
        accountCurrency: "USD",
        capitalMinor: null,
        riskFraction: null,
        leverage: null,
        slippagePips: null,
        spreadPips: null,
        pairOverrides: { EURUSD: null, USDJPY: null },
      },
    });
  });

  it("reads filled fields exactly, keeping a pair's swap override", () => {
    const result = readStudyAccountForm(
      {
        ...empty,
        capital: "10.000,00",
        risk: "2",
        leverage: "30",
        slippage: "0",
        spread: "1,4",
        pairSpreads: { EURUSD: "", USDJPY: "1,8" },
      },
      pairs,
      {
        USDJPY: {
          swapPipsPerNight: { long: "-0.5" as DecimalString, short: "0.2" as DecimalString },
        },
      },
    );
    expect(result).toEqual({
      ok: true,
      patch: {
        accountCurrency: "USD",
        capitalMinor: 1000000 as MinorUnits,
        riskFraction: "0.02",
        leverage: "30",
        slippagePips: "0",
        spreadPips: "1.4",
        pairOverrides: {
          EURUSD: null,
          USDJPY: { spreadPips: "1.8", swapPipsPerNight: { long: "-0.5", short: "0.2" } },
        },
      },
    });
  });

  it("names every field out of its bounds with its own message", () => {
    const result = readStudyAccountForm(
      {
        ...empty,
        capital: "10,005",
        risk: "6",
        leverage: "0,5",
        slippage: "11",
        spread: "0",
        pairSpreads: { EURUSD: "101", USDJPY: "" },
      },
      pairs,
      {},
    );
    expect(result).toEqual({
      ok: false,
      errors: {
        capital: "Informe um valor positivo com até duas casas decimais, como 10.000,00.",
        risk: "O risco por operação vai de 0,1% a 5%.",
        leverage: "A alavancagem vai de 1 a 50.",
        slippage: "O deslizamento vai de 0 a 10 pips.",
        spread: "O spread precisa ser maior que 0 e de no máximo 100 pips.",
        "pair:EURUSD": "O spread precisa ser maior que 0 e de no máximo 100 pips.",
      },
    });
  });

  it("asks for a whole amount in a currency without minor digits", () => {
    const result = readStudyAccountForm(
      { ...empty, currency: "JPY", capital: "1000,5" },
      pairs,
      {},
    );
    expect(result).toEqual({
      ok: false,
      errors: { capital: "Informe um valor positivo e inteiro, como 1.000.000." },
    });
  });
});
