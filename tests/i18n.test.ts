import { describe, expect, it } from "vitest";
import {
  COMPONENT_I18N_KEYS,
  getDict,
  LOCALES,
  t,
} from "../lib/i18n/dict";
import { pathForLocale } from "../lib/i18n/locale-shared";
import { TEMPLATE_CATALOG_EN } from "../lib/i18n/template-catalog-en";
import { TEMPLATES } from "../lib/templates";

describe("shared component translations", () => {
  it.each(LOCALES)("has direct, non-empty values for every new key in %s", (locale) => {
    const dict = getDict(locale);

    for (const key of COMPONENT_I18N_KEYS) {
      expect(dict).toHaveProperty(key);
      expect(dict[key].trim()).not.toBe("");
      expect(t(locale, key)).not.toBe(key);
    }
  });

  it("does not mistake the zh-Hant fallback for a completed English translation", () => {
    const zh = getDict("zh-Hant");
    const en = getDict("en");

    for (const key of COMPONENT_I18N_KEYS) {
      expect(en[key]).toBeDefined();
      expect(en[key]).not.toBe(zh[key]);
    }
  });
});

describe("pathForLocale", () => {
  it("maps all four localized route categories", () => {
    expect(pathForLocale("en", "/")).toBe("/en");
    expect(pathForLocale("en", "/check")).toBe("/en/check");
    expect(pathForLocale("en", "/disclaimer")).toBe("/en/disclaimer");
    expect(pathForLocale("en", "/templates/lease")).toBe("/en/templates/lease");
  });

  it("maps the five core functional pages to English URLs", () => {
    expect(pathForLocale("en", "/contracts/new?tpl=lease")).toBe("/en/contracts/new?tpl=lease");
    expect(pathForLocale("en", "/contracts")).toBe("/en/contracts");
    expect(pathForLocale("en", "/cases")).toBe("/en/cases");
    expect(pathForLocale("en", "/checkout#plans")).toBe("/en/checkout#plans");
    expect(pathForLocale("en", "/settings")).toBe("/en/settings");
    expect(pathForLocale("zh-Hant", "/en/contracts/new?tpl=lease")).toBe("/contracts/new?tpl=lease");
  });

  it("keeps contract detail, versions and signing routes in English", () => {
    expect(pathForLocale("en", "/contracts/abc")).toBe("/en/contracts/abc");
    expect(pathForLocale("en", "/contracts/abc/versions")).toBe("/en/contracts/abc/versions");
    expect(pathForLocale("en", "/contracts/abc/sign?token=a%2Bb%26c")).toBe("/en/contracts/abc/sign?token=a%2Bb%26c");
  });

  it("keeps routes without English pages unprefixed", () => {
    expect(pathForLocale("en", "/contracts/new/versions")).toBe("/contracts/new/versions");
    expect(pathForLocale("en", "/contracts/abc/unknown")).toBe("/contracts/abc/unknown");
    expect(pathForLocale("en", "/terms")).toBe("/terms");
    expect(pathForLocale("en", "/cases/abc")).toBe("/cases/abc");
  });

  it("preserves query strings and hashes on localized template links", () => {
    expect(pathForLocale("en", "/templates/lease?from=home#legal")).toBe(
      "/en/templates/lease?from=home#legal",
    );
    expect(pathForLocale("zh-Hant", "/en/templates/lease?from=home#legal")).toBe(
      "/templates/lease?from=home#legal",
    );
  });
});

describe("English template catalog", () => {
  it("has complete, concise copy for all 10 templates", () => {
    expect(TEMPLATES).toHaveLength(10);

    for (const template of TEMPLATES) {
      const entry = TEMPLATE_CATALOG_EN[template.id];

      expect(entry).toBeDefined();
      if (!entry) continue;
      expect(entry.name.trim()).not.toBe("");
      expect(entry.description.trim()).not.toBe("");
      expect(entry.category.trim()).not.toBe("");
      expect(entry.description.length).toBeLessThanOrEqual(110);
    }
  });
});
