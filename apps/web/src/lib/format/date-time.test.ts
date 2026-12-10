import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatDateTime,
  formatSessionDate,
  formatSessionMonth,
  formatTime,
} from "./date-time";

describe("formatDate", () => {
  it("formats a date as dd/mm/yyyy in America/Sao_Paulo", () => {
    expect(formatDate(new Date("2026-10-17T14:32:00.000Z"))).toBe("17/10/2026");
  });

  it("shifts a UTC midnight boundary into the previous local day", () => {
    expect(formatDate(new Date("2026-10-17T02:00:00.000Z"))).toBe("16/10/2026");
  });
});

describe("formatTime", () => {
  it("formats a time as HH:mm in America/Sao_Paulo", () => {
    expect(formatTime(new Date("2026-10-17T14:32:00.000Z"))).toBe("11:32");
  });
});

describe("formatDateTime", () => {
  it("combines date and time separated by a space", () => {
    expect(formatDateTime(new Date("2026-10-17T14:32:00.000Z"))).toBe("17/10/2026 11:32");
  });
});

describe("formatSessionDate", () => {
  it("formats a session date as dd/mm/yyyy without a time-zone shift", () => {
    expect(formatSessionDate("2026-11-19")).toBe("19/11/2026");
  });
});

describe("formatSessionMonth", () => {
  it("formats a session date as a short pt-BR month and year", () => {
    expect(formatSessionMonth("2026-12-10")).toBe("dez/2026");
    expect(formatSessionMonth("2026-01-05")).toBe("jan/2026");
  });
});
