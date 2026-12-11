import { describe, expect, it } from "vitest";
import { CONTRACTS_CASES_COPY, formatListDate } from "../lib/i18n/pages/contracts-cases";
import { TEMPLATES } from "../lib/templates";

function flatten(value: object, prefix = ""): Record<string, string> {
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    const name = prefix ? `${prefix}.${key}` : key;
    return typeof item === "string" ? [[name, item]] : Object.entries(flatten(item, name));
  }));
}

describe("contract and case list translations", () => {
  it("has the same keys in both languages and complete English copy", () => {
    const zh = flatten(CONTRACTS_CASES_COPY["zh-Hant"]);
    const en = flatten(CONTRACTS_CASES_COPY.en);
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
    expect(Object.keys(en).length).toBeGreaterThan(40);
    for (const [key, value] of Object.entries(en)) {
      expect(value.trim(), key).not.toBe("");
      expect(value, key).not.toMatch(/[\u3040-\u30ff\u3400-\u9fff]/u);
    }
  });

  it("covers every template and every signing and case status", () => {
    const { contracts, cases } = CONTRACTS_CASES_COPY.en;
    expect(Object.keys(contracts.templateNames).sort()).toEqual(TEMPLATES.map((t) => t.id).sort());
    expect(contracts.templateNames.employ).toBe("Employment Agreement");
    expect(contracts.templateNames.nda).toBe("Non-Disclosure Agreement");
    expect(Object.keys(contracts.status).sort()).toEqual(["all", "AWAITING_RECIPIENT", "FULLY_SIGNED", "SENDER_SIGNED", "UNSIGNED"].sort());
    expect(Object.keys(cases.status).sort()).toEqual(["OPEN", "CLOSED", "ARCHIVED"].sort());
  });

  it("formats English dates in Taipei time, including the UTC day boundary", () => {
    expect(formatListDate("en", "2026-12-10T16:30:00.000Z")).toBe("Dec 11, 2026");
    expect(formatListDate("en", "")).toBe("—");
    expect(formatListDate("en", "   ")).toBe("—");
    expect(formatListDate("en", null)).toBe("—");
    expect(formatListDate("en", Number.NaN)).toBe("—");
  });
});
