import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/lib/templates";

const cjk = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u;

describe("contract creation English interface", () => {
  it("provides matching locale keys and nonempty English interface text", async () => {
    const { contractNewStrings } = await import("@/lib/i18n/pages/contract-new");
    expect(Object.keys(contractNewStrings.en).sort()).toEqual(Object.keys(contractNewStrings["zh-Hant"]).sort());
    for (const value of Object.values(contractNewStrings.en)) {
      expect(value.trim()).not.toBe("");
      expect(value).not.toMatch(cjk);
    }
    expect(contractNewStrings.en.governingLanguage).toBe("The contract is generated in Traditional Chinese, which is the governing language. English text on this page is for reference only.");
  });

  it("translates every template form label, group, placeholder and option without changing values", async () => {
    const { getEnglishTemplateField, getEnglishTemplateGroup, getEnglishTemplateOption } = await import("@/lib/i18n/template-fields-en");
    for (const template of TEMPLATES) {
      for (const [key, value] of Object.entries(template.groups)) {
        const translated = getEnglishTemplateGroup(template.id, key, value);
        expect(translated.trim()).not.toBe("");
        expect(translated).not.toMatch(cjk);
      }
      for (const field of template.fields) {
        for (const property of ["label", "placeholder"] as const) {
          const source = field[property];
          if (!source) continue;
          const translated = getEnglishTemplateField(template.id, field.id, property, source);
          expect(translated.trim(), `${template.id}.${field.id}.${property}`).not.toBe("");
          expect(translated, `${template.id}.${field.id}.${property}`).not.toMatch(cjk);
        }
        for (const option of field.options ?? []) {
          const translated = getEnglishTemplateOption(template.id, field.id, option.value, option.label);
          expect(translated.trim()).not.toBe("");
          expect(translated).not.toMatch(cjk);
        }
      }
    }
  });
});

describe("risk findings in the English contract wizard", () => {
  it("provides readable English copy for every risk rule", async () => {
    const { riskFindingEnglish } = await import("@/lib/i18n/pages/contract-new");
    const ids = ["loan-rate-over-16", "loan-rate-high", "penalty-rate-high", "nda-term-unlimited", "nda-term-long", "high-value", "employ-below-min-wage", "employ-over-8h", "unilateral-termination", "waive-all-claims", "perpetual-confidentiality", "non-compete-no-comp", "foreign-jurisdiction"];
    expect(Object.keys(riskFindingEnglish).sort()).toEqual(ids.sort());
    for (const copy of Object.values(riskFindingEnglish)) {
      for (const value of Object.values(copy)) {
        expect(value.trim()).not.toBe("");
        expect(value).not.toMatch(cjk);
      }
    }
  });
});
