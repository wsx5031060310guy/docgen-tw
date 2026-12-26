// 小視窗的條文要跟全國法規資料庫一字不差。官方原文存在 fixture，測試不連網路。
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LegalBasisChip } from "@/components/LegalBasisChip";
import { LEGAL, LEGAL_CHECKED } from "@/lib/legal";
import { buildContractDocument, TEMPLATES } from "@/lib/templates";
import official from "./fixtures/legal-official.json";

const route = vi.hoisted(() => ({ pathname: "/templates/freelance" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

type Official = { pcode: string; flno: string; url: string; checked: string; paragraphs: string[] };
const OFFICIAL: Record<string, Official> = official;
const PCODES: Record<string, string> = {
  民法: "B0000001", 著作權法: "J0070017", 營業秘密法: "J0080028", 土地法: "D0060001",
  個資法: "I0050021", 勞基法: "N0030001", 電子簽章法: "J0080037",
};
const flat = (text: string) => text.replace(/\n/g, "");

afterEach(() => { route.pathname = "/templates/freelance"; });

describe("法條文字", () => {
  it("民法 §506 是現行條文", () => {
    expect(flat(LEGAL["民法 §506"].body)).toContain("因非可歸責於定作人之事由");
    expect(LEGAL["民法 §506"].body).not.toContain("設計變更");
  });

  it("fixture 與 LEGAL 的法條代號一致", () => {
    expect(Object.keys(LEGAL).sort()).toEqual(Object.keys(OFFICIAL).sort());
  });

  it.each(Object.keys(OFFICIAL))("%s 是全文，或是有標示的完整項次", (code) => {
    const { title, body, excerpt } = LEGAL[code];
    const { paragraphs } = OFFICIAL[code];
    if (!excerpt) {
      expect(body).toBe(paragraphs.join("\n"));
      expect(title).not.toContain("節錄");
      return;
    }
    const numbers = excerpt.zh.match(/^節錄第 ([\d、]+) 項$/)![1].split("、").map(Number);
    expect(numbers.length).toBeLessThan(paragraphs.length);
    expect(body).toBe(numbers.map((n) => paragraphs[n - 1]).join("\n"));
    expect(title).toContain(excerpt.zh);
    expect(excerpt.en.match(/\d+/g)!.map(Number)).toEqual(numbers);
  });

  it("會影響權利判斷的條文一律放全文", () => {
    for (const code of ["著作權法 §12", "民法 §439", "民法 §506", "民法 §259", "電子簽章法 §5", "電子簽章法 §6"]) {
      expect(LEGAL[code].excerpt, code).toBeUndefined();
    }
  });

  it("官方網址的法規代號與條號跟代號一致，核對年月跟 fixture 一致", () => {
    for (const [code, entry] of Object.entries(LEGAL)) {
      const [law, article] = code.split(" §");
      const url = `https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=${PCODES[law]}&flno=${article}`;
      expect(entry.url, code).toBe(url);
      expect(OFFICIAL[code], code).toMatchObject({ pcode: PCODES[law], flno: article, url });
      const [year, month] = OFFICIAL[code].checked.split("-");
      expect(LEGAL_CHECKED.zh, code).toBe(`${year} 年 ${Number(month)} 月核對`);
    }
  });

  it("沒有改寫的痕跡，條名不寫結論", () => {
    expect(JSON.stringify(LEGAL)).not.toMatch(/verbatim|未經竄改|…|\.\.\./);
    expect(LEGAL["電子簽章法 §5"].title).not.toContain("功能等同");
    expect(LEGAL["著作權法 §21"].title).not.toContain("不可讓與");
  });

  it("個資法 §27 仍有效，不顯示成已刪除", () => {
    expect(LEGAL["個資法 §27"].body).toContain("應採行適當之安全措施");
    expect(LEGAL["個資法 §27"].body).not.toContain("刪除");
    expect(LEGAL["個資法 §27"].note?.zh).toContain("仍然有效");
  });
});

describe("範本", () => {
  it("範本引用的法條都在 LEGAL，缺的只有已知的郵政法 §10", () => {
    const used = TEMPLATES.flatMap((t) => [...t.legal, ...t.clauses(t.defaults).flatMap((c) => c.ref)]);
    expect([...new Set(used)].filter((code) => !LEGAL[code])).toEqual(["郵政法 §10"]);
  });

  it("合約全文不受法條說明影響：抽掉整份 LEGAL 仍逐字相同", async () => {
    const texts = (templates: typeof TEMPLATES, build: typeof buildContractDocument) =>
      templates.map((t) => ({ ...build(t.id, t.defaults), generatedAt: "" }));
    const current = texts(TEMPLATES, buildContractDocument);
    vi.resetModules();
    vi.doMock("@/lib/legal", () => ({ LEGAL: {} }));
    const without = await import("@/lib/templates");
    vi.doUnmock("@/lib/legal");
    expect(current.length).toBeGreaterThan(0);
    expect(texts(without.TEMPLATES, without.buildContractDocument)).toEqual(current);
  });
});

describe("小視窗", () => {
  const render = (code: string) => renderToStaticMarkup(createElement(LegalBasisChip, { code }));

  it("中文頁：項與款分行，有官方連結與核對年月", () => {
    const html = render("民法 §259");
    for (const line of LEGAL["民法 §259"].body.split("\n")) expect(html).toContain(`>${line}</span>`);
    expect(html).toContain('href="https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=B0000001&amp;flno=259" target="_blank"');
    expect(html).toContain("看官方條文");
    expect(html).toContain("2026 年 12 月核對");
    expect(html).not.toContain("白話說明");
  });

  it("節錄與說明都有標示", () => {
    expect(render("著作權法 §37")).toContain("節錄第 1、2、3、4 項");
    expect(render("個資法 §27")).toContain("白話說明");
  });

  it("英文頁：標示用英文，條文維持中文", () => {
    route.pathname = "/en/templates/freelance";
    const html = render("著作權法 §37");
    expect(html).toContain("Excerpt: paragraphs 1, 2, 3, 4");
    expect(html).toContain("View official text");
    expect(html).toContain("Checked December 2026");
    expect(html).toContain("著作財產權人得授權他人利用著作");
    expect(html).not.toContain("看官方條文");
    expect(render("個資法 §27")).toContain("Plain-language note");
  });
});
