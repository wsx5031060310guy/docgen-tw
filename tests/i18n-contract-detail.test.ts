import { describe, expect, it } from "vitest";
import { contractDate, contractDetailStrings, localizeSignUrl, resolveLocalizedSignUrl } from "@/lib/i18n/pages/contract-detail";
import { hasLocalizedRoute, pathForLocale } from "@/lib/i18n/locale-shared";

const cjk = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u;

describe("contract detail English interface", () => {
  it("routes detail, versions and sign pages to English while preserving existing routes", () => {
    for (const path of ["/contracts/c123", "/contracts/c123/versions", "/contracts/c123/sign"]) {
      expect(hasLocalizedRoute("en", path)).toBe(true);
      expect(pathForLocale("en", path)).toBe(`/en${path}`);
    }
    expect(pathForLocale("en", "/contracts/new")).toBe("/en/contracts/new");
    expect(hasLocalizedRoute("en", "/contracts/new/versions")).toBe(false);
    expect(pathForLocale("en", "/cases/c123")).toBe("/cases/c123");
  });
  it("has matching locale keys and English copy without CJK characters", () => {
    expect(Object.keys(contractDetailStrings.en).sort()).toEqual(Object.keys(contractDetailStrings["zh-Hant"]).sort());
    for (const key of ["milestoneStatus", "milestoneKind", "signingStatus"] as const) {
      expect(Object.keys(contractDetailStrings.en[key]).sort()).toEqual(Object.keys(contractDetailStrings["zh-Hant"][key]).sort());
    }
    for (const [key, value] of Object.entries(contractDetailStrings.en)) {
      for (const text of typeof value === "string" ? [value] : Object.values(value)) {
        expect(text.trim(), key).not.toBe("");
        expect(text, key).not.toMatch(cjk);
      }
    }
    expect(contractDetailStrings.en.governingLanguage).toBe("The contract is generated in Traditional Chinese, which is the governing language. English text on this page is for reference only.");
  });

  it("localizes only same-origin recipient signing URLs without changing the token bytes", () => {
    const origin = "https://docgen.example";
    const url = `${origin}/contracts/c123/sign?token=a%2Bb%26c+%E4%B8%AD&next=x%3Dy#part`;
    expect(localizeSignUrl("en", url, origin)).toBe(`${origin}/en/contracts/c123/sign?token=a%2Bb%26c+%E4%B8%AD&next=x%3Dy#part`);
    expect(localizeSignUrl("zh-Hant", url, origin)).toBe(url);
    expect(localizeSignUrl("en", "https://other.example/contracts/c123/sign?token=x", origin)).toBe("https://other.example/contracts/c123/sign?token=x");
    expect(localizeSignUrl("en", "", origin)).toBe("");
    const explicitPort = "https://DOCGEN.example:443/contracts/c123/sign?token=%2F%3F%23";
    expect(localizeSignUrl("en", explicitPort, origin)).toBe("https://DOCGEN.example:443/en/contracts/c123/sign?token=%2F%3F%23");
    expect(localizeSignUrl("en", `${origin}/contracts/c123/versions?token=x`, origin)).toBe(`${origin}/contracts/c123/versions?token=x`);
  });
  it("keeps the original signing link until the English signing route responds", async () => {
    const origin = "https://docgen.example";
    const original = `${origin}/contracts/c123/sign?token=a%2Bb%26c+%E4%B8%AD`;
    const localized = `${origin}/en/contracts/c123/sign?token=a%2Bb%26c+%E4%B8%AD`;
    const unavailable = async (url: string, init?: RequestInit) => {
      expect(url).toBe(localized);
      expect(init?.method).toBe("HEAD");
      return { ok: false } as Response;
    };
    const available = async (url: string, init?: RequestInit) => {
      expect(url).toBe(localized);
      expect(init?.method).toBe("HEAD");
      return { ok: true } as Response;
    };

    expect(await resolveLocalizedSignUrl("en", original, origin, unavailable)).toBe(original);
    expect(await resolveLocalizedSignUrl("en", original, origin, available)).toBe(localized);
    expect(await resolveLocalizedSignUrl("en", original, origin, async () => { throw new Error("offline"); })).toBe(original);
    expect(await resolveLocalizedSignUrl("zh-Hant", original, origin, async () => { throw new Error("must not fetch"); })).toBe(original);
  });
  it("formats English dates in Taipei time while preserving the original Chinese formatter", () => {
    const input = "2025-12-31T17:30:00.000Z";
    expect(contractDate(input, "en")).toBe("Jan 1, 2026");
    expect(contractDate(input, "en", true)).toContain("1:30 AM");
    expect(contractDate(input, "zh-Hant")).toBe(new Date(input).toLocaleDateString("zh-Hant"));
    expect(contractDate("", "en")).toBe("—");
    expect(contractDate("not-a-date", "en")).toBe("—");
  });
});
