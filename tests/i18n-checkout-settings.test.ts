import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import CheckoutPage from "../app/checkout/page";
import SettingsPage from "../app/settings/page";
import { SettingsProfileFields } from "../components/SettingsProfileFields";
import { LocalizedSettingsProfileFields } from "../app/settings/LocalizedSettingsProfileFields";
import { SettingsApiKeys } from "../components/SettingsApiKeys";
import { LocalizedSettingsApiKeys } from "../app/settings/LocalizedSettingsApiKeys";
import { LineLinkPanel } from "../components/LineLinkPanel";
import { LocalizedLineLinkPanel } from "../app/settings/LocalizedLineLinkPanel";

const route = vi.hoisted(() => ({ pathname: "/en/checkout" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname, useRouter: () => ({ push: () => {} }), useSearchParams: () => new URLSearchParams() }));
import { checkoutSettingsText, settingsError } from "../lib/i18n/pages/checkout-settings";

describe("checkout and settings translations", () => {
  it("has matching keys for both locales", () => {
    expect(Object.keys(checkoutSettingsText.en).sort()).toEqual(Object.keys(checkoutSettingsText["zh-Hant"]).sort());
  });

  it("has nonempty English copy without CJK characters", () => {
    for (const [key, value] of Object.entries(checkoutSettingsText.en)) {
      expect(value.trim(), key).not.toBe("");
      expect(value, key).not.toMatch(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/u);
    }
  });

  it("renders English checkout copy with unchanged NT$ prices on the English route", () => {
    route.pathname = "/en/checkout";
    const html = renderToStaticMarkup(createElement(CheckoutPage));
    expect(html).toContain("Choose the right plan");
    expect(html).toContain("NT$");
    expect(html).toContain("299");
    expect(html).toContain("499");
    expect(html).not.toContain("挑一個適合的方案");
  });

  it("renders the original Traditional Chinese title on the unprefixed route", () => {
    route.pathname = "/checkout";
    const html = renderToStaticMarkup(createElement(CheckoutPage));
    expect(html).toContain("挑一個適合的方案");
    expect(html).toContain("比月繳省 NT$398");
  });

  it("renders the account heading in the route language", () => {
    route.pathname = "/en/settings";
    expect(renderToStaticMarkup(createElement(SettingsPage))).toContain("Account &amp; integrations");
    route.pathname = "/settings";
    expect(renderToStaticMarkup(createElement(SettingsPage))).toContain("帳號 &amp; 整合");
  });

  it("keeps the original profile field values and Traditional Chinese copy", () => {
    const props = {
      profile: { uid: "user-123", email: "person@example.com", plan: "PRO", periodEnd: "2026-12-31T00:00:00.000Z", webhookUrl: null, webhookSecret: null },
      email: "person@example.com", webhookUrl: "", webhookSecret: "", busy: false,
      saveMessage: null, saveError: null, testResult: null, magicEmail: "", magicBusy: false,
      magicSent: null, magicError: null, onEmailChange: () => {}, onWebhookUrlChange: () => {},
      onWebhookSecretChange: () => {}, onRandomiseSecret: () => {}, onSave: () => {},
      onMagicEmailChange: () => {}, onSendMagic: () => {},
    };
    const original = renderToStaticMarkup(createElement(SettingsProfileFields, props));
    const localized = renderToStaticMarkup(createElement(LocalizedSettingsProfileFields, { ...props, locale: "zh-Hant" }));
    const a = localized.replace(/\s+/g, " ");
    const b = original.replace(/\s+/g, " ");
    const difference = [...a].findIndex((char, index) => char !== b[index]);
    expect({ difference, got: a.slice(difference, difference + 100) }).toEqual({ difference: -1, got: "" });
  });

  it("keeps the original API key interface and key values in Traditional Chinese", () => {
    const props = {
      keys: [{ id: "key-1", prefix: "dk_abcd", label: "production", lastUsedAt: null, revokedAt: null, createdAt: "2026-12-01T00:00:00.000Z" }],
      loadState: "ready" as const, loadError: null, newKeyLabel: "", issued: null,
      busy: false, actionError: null, copyStatus: null, onLabelChange: () => {},
      onIssue: () => {}, onRevoke: () => {}, onCopy: () => {}, onRetry: () => {},
    };
    const original = renderToStaticMarkup(createElement(SettingsApiKeys, props));
    const localized = renderToStaticMarkup(createElement(LocalizedSettingsApiKeys, { ...props, locale: "zh-Hant" }));
    expect(localized.replace(/\s+/g, " ")).toBe(original.replace(/\s+/g, " "));
  });

  it("keeps the original LINE panel loading copy in Traditional Chinese", () => {
    const original = renderToStaticMarkup(createElement(LineLinkPanel));
    const localized = renderToStaticMarkup(createElement(LocalizedLineLinkPanel, { locale: "zh-Hant" }));
    expect(localized.replace(/\s+/g, " ")).toBe(original.replace(/\s+/g, " "));
  });

  it("translates known server error messages without changing the default-locale message", () => {
    expect(settingsError("en", "資料庫尚未設定")).toBe("Database not configured.");
    expect(settingsError("zh-Hant", "資料庫尚未設定")).toBe("資料庫尚未設定");
    expect(settingsError("en", "  ")).toBe("The request could not be completed. Please try again.");
    expect(settingsError("en", null)).toBe("The request could not be completed. Please try again.");
    expect(settingsError("en", "DATABASE NOT CONFIGURED")).toBe("Database not configured.");
  });

  it("keeps checkout prices in New Taiwan dollars and explains that plans do not renew", () => {
    expect(checkoutSettingsText.en["checkout.introProvider"]).toBe("NewebPay");
    expect(checkoutSettingsText.en["checkout.noRenewal"]).toContain("do not renew automatically");
    expect(checkoutSettingsText.en["checkout.packFeature3"]).toContain("NT$398");
  });
});
