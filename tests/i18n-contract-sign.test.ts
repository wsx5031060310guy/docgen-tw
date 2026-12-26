import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import SignClient from "@/app/contracts/[id]/sign/SignClient";
import { SignatureSheet } from "@/components/SignatureSheet";
import { contractSignStrings, englishSignError } from "@/lib/i18n/pages/contract-sign";
import { generateMetadata } from "@/app/contracts/[id]/sign/page";
import { dynamic as englishDynamic, generateMetadata as englishMetadata } from "@/app/en/contracts/[id]/sign/page";

const route = { pathname: "/contracts/demo/sign" };
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: () => {} }),
}));
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  createPortal: (children: React.ReactNode) => children,
}));
vi.mock("@/lib/contract-store", () => ({ findContractByToken: async () => ({ templateId: "custom", values: { title: "測試合約" } }) }));

// Match the original snapshots without depending on today or the host time zone.
const pending = {
  id: "demo",
  templateId: "custom",
  signingStatus: "AWAITING_RECIPIENT" as const,
  senderName: "甲方",
  recipientName: "乙方",
  recipientEmail: "recipient@example.com",
  values: { title: "測試合約", sign_date: "中華民國 115 年 12 月 11 日", body: "第一條：測試內容", party_a_name: "甲方", party_b_name: "乙方" },
  senderSignatureUrl: null,
};
const props = { id: "demo", token: "abc", initial: pending };
const error = { error: "missing token", status: 400 as const };
const signed = { ...pending, signingStatus: "FULLY_SIGNED" as const, fullySigned: true as const, recipientSignatureUrl: null, recipientSignedAt: new Date(2026, 11, 11, 10).toISOString(), senderName: undefined } as never;
const digest = (html: string) => createHash("sha256").update(html.replace(/<aside\b[^>]*data-sign-language-switch[^>]*>.*?<\/aside>/g, "")).digest("hex");
const render = (initial: typeof pending | typeof error | typeof signed) => renderToStaticMarkup(createElement(SignClient, { ...props, initial }));

afterEach(() => {
  route.pathname = "/contracts/demo/sign";
  vi.unstubAllGlobals();
});

describe("contract signing language", () => {
  it("keeps the original Traditional Chinese markup in pending, error and signed states except the language link", () => {
    expect(digest(render(pending))).toBe("6098d930804c27328d5718f4962040f0308772374764e158974902ae809f8a45");
    expect(digest(render(error))).toBe("bbfec8512e40e1975c4703dedc109df4c4ac535ddea94185dff246fc2ce61117");
    expect(digest(render(signed))).toBe("52147a889262292adf43131998d36ca5a4dc1e178b65f205c8917d9cb26a4cd9");
    expect(renderToStaticMarkup(createElement(SignClient, { ...props, token: "abc &?" }))).toContain('href="/en/contracts/demo/sign?token=abc%20%26%3F"');
  });

  it("keeps the original mobile signature sheet markup by default", () => {
    vi.stubGlobal("document", { body: {} });
    const html = renderToStaticMarkup(createElement(SignatureSheet, { value: "", label: "親筆簽名", onCancel: () => {}, onConfirm: () => {} }));
    expect(digest(html)).toBe("e805a82f16ce6b5d372a792fa814973e5328d2cb5295ec462f8e50583902290b");
  });

  it("has matching keys and no CJK characters in English strings", () => {
    expect(Object.keys(contractSignStrings.en).sort()).toEqual(Object.keys(contractSignStrings["zh-Hant"]).sort());
    for (const value of Object.values(contractSignStrings.en)) expect(value).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u);
  });

  it.each([
    ["/contracts/demo/sign", "<h1>無法開啟簽署頁</h1>簽署連結缺少 token", "<h1>無法開啟簽署頁</h1>無法載入合約：簽署連結無效，或找不到這份合約。<span>"],
    ["/en/contracts/demo/sign", "<h1>Can&#x27;t open the signing page</h1>This signing link is missing a token", "<h1>Can&#x27;t open the signing page</h1>Unable to load the contract: The signing link is invalid or the contract could not be found.<span>"],
  ])("renders a visible h1 above the message in both error states on %s", (pathname, missingHtml, invalidHtml) => {
    route.pathname = pathname;
    const missing = render(error);
    const invalid = render({ error: "invalid token or contract", status: 404 } as never);
    for (const html of [missing, invalid]) {
      expect(html.match(/<h1/g)).toHaveLength(1);
      expect(html).toContain('role="alert"');
    }
    expect(missing).toContain(missingHtml);
    expect(invalid).toContain(invalidHtml);
    expect(invalid).not.toContain("invalid token or contract");
  });

  it.each([
    ["/contracts/demo/sign", "合約已雙方簽署完成"],
    ["/en/contracts/demo/sign", "Both parties have signed the contract"],
  ])("renders the signed confirmation heading as the only h1 on %s", (pathname, heading) => {
    route.pathname = pathname;
    const html = render(signed);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain(`<h1>${heading}</h1>`);
    expect(html).not.toContain("<h2");
  });

  it("renders English signing UI, governing-language notice and a return link", () => {
    route.pathname = "/en/contracts/demo/sign";
    const html = render(pending);
    expect(html).toContain("Please sign this contract");
    expect(html).toContain('lang="en"');
    expect(html).toContain('lang="zh-Hant"');
    expect(html).toContain("The contract is generated in Traditional Chinese, which is the governing language. English text on this page is for reference only.");
    expect(html).toContain('href="/contracts/demo/sign?token=abc"');
    expect(html).toContain("Traditional Chinese");
    expect(html).toContain("測試合約");
    expect(html).toContain("第一條：測試內容");
    expect(render(error)).toContain("This signing link is missing a token");
    expect(render(signed)).toContain("Both parties have signed the contract");
  });

  it("gives each route its own metadata language and keeps dynamic English routing", async () => {
    expect(englishDynamic).toBe("force-dynamic");
    const args = { params: Promise.resolve({ id: "demo" }), searchParams: Promise.resolve({ token: "abc" }) };
    expect((await englishMetadata(args)).title).toBe("測試合約 · E-signature");
    expect((await englishMetadata({ ...args, searchParams: Promise.resolve({}) })).title).toBe("Contract not found · DocGen TW");
    expect((await generateMetadata(args)).title).toBe("測試合約 · 電子簽署");
    expect((await generateMetadata({ ...args, searchParams: Promise.resolve({}) })).title).toBe("合約不存在 · DocGen TW");
  });

  it("renders English text inside the mobile signature sheet", () => {
    vi.stubGlobal("document", { body: {} });
    const html = renderToStaticMarkup(createElement(SignatureSheet, { value: "", label: "Signature", locale: "en", onCancel: () => {}, onConfirm: () => {} }));
    expect(html).toContain("Sign with your finger inside the box");
    expect(html).toContain("Use this signature");
    expect(html).toContain('lang="en"');
    expect(html).not.toContain("親筆簽名");
  });

  it.each([
    ["缺少 token 或簽名", 400, "A token or signature is missing."],
    ["電子郵件格式不正確", 400, "The email address is invalid."],
    ["簽署連結無效或已過期", 403, "The signing link is invalid or has expired."],
    ["本合約已完成簽署", 403, "This contract has already been signed."],
    ["Invalid JSON", 400, "Invalid JSON."],
  ])("translates known server error %s", (message, status, expected) => {
    expect(englishSignError(message, status)).toBe(expected);
  });

  it("uses a generic English error and HTTP status for unknown CJK, blank or missing messages", () => {
    expect(englishSignError("伺服器忙碌中", 503)).toBe("Signing failed (HTTP 503). Please try again.");
    expect(englishSignError("서버 오류", 503)).toBe("Signing failed (HTTP 503). Please try again.");
    expect(englishSignError("   ", 500)).toBe("Signing failed (HTTP 500). Please try again.");
    expect(englishSignError(null, 502)).toBe("Signing failed (HTTP 502). Please try again.");
    expect(englishSignError("Database timeout", 500)).toBe("Database timeout");
  });
});
