// 合約一建立，條文就固定：簽署頁與 PDF 都印存下的全文。資料庫、簽名檔與計費全部是假的，合約存在記憶體。
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredContract } from "@/lib/contract-store";

const route = vi.hoisted(() => ({ pathname: "/contracts/demo/sign" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/TopNav", () => ({ TopNav: () => null }));
// 標籤只印代號，不印點開才看得到的法條說明。
vi.mock("@/components/LegalBasisChip", () => ({ LegalBasisChip: ({ code }: { code: string }) => code }));
vi.mock("@/lib/services/signing_service", () => ({
  persistSignaturePng: async () => ({ url: SIG, filename: "fake.png", sha256: "fakehash" }),
}));
vi.mock("@/lib/billing", () => ({
  getBillingStatus: async () => ({ plan: "PRO", quotaExceeded: false, usedThisMonth: 0 }),
  incrementUsage: async () => {},
  newUid: () => "tester",
  readUidFromRequest: () => "tester",
  writeUidCookie: () => {},
}));
// 保留真正的 PDF 文件樹，只把畫圖換成收集文字：每個 Text 一行。
vi.mock("@react-pdf/renderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-pdf/renderer")>()),
  renderToBuffer: async (element: ReactElement) => Buffer.from(collect(element)),
}));

import { POST } from "@/app/api/contracts/route";
import SignPage from "@/app/contracts/[id]/sign/page";
import EnglishSignPage from "@/app/en/contracts/[id]/sign/page";
import { findContractById } from "@/lib/contract-store";
import { pdfInputFor } from "@/lib/pdf/input";
import { renderContractPdf } from "@/lib/pdf/render";
import { buildContractDocument, getTemplate, TEMPLATES, type Values } from "@/lib/templates";

function collect(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collect).join("");
  if (!isValidElement(node)) return "";
  const { type, props } = node as ReactElement<{ children?: ReactNode; src?: string }>;
  if (typeof type === "function") return collect((type as (p: unknown) => ReactNode)(props));
  if (props.src) return `[image ${props.src}]\n`;
  const text = Children.toArray(props.children).map(collect).join("");
  return type === "TEXT" ? `${text}\n` : text;
}

const SIG = "data:image/png;base64,QUFB";
const NAMES = { party_a_name: "王測試", party_b_name: "虛構設計有限公司" };
const SIGN_DATE = "中華民國 115 年 12 月 26 日";
const FOOTERS = [
  "本契約以電子簽章方式簽署，依電子簽章法第 4 條、第 9 條，與紙本簽署具同等法律效力。",
  "本契約以電子簽章方式簽署，依電子簽章法第 5 條，其效力不因屬電子形式而受否認，與紙本簽署具同等法律效力。",
];

/** 用今天的 API 建一份合約，回傳記憶體裡的那一筆（改它就等於換掉存下的內容）。 */
async function create(templateId: string, extra: Values = {}): Promise<StoredContract> {
  const values = { ...getTemplate(templateId)!.defaults, ...NAMES, sign_date: SIGN_DATE, ...extra };
  const response = await POST(new Request("http://localhost/api/contracts", {
    method: "POST",
    body: JSON.stringify({ templateId, values, partyASignature: "sig" }),
  }));
  expect(response.status).toBe(201);
  return (await findContractById((await response.json()).id))!;
}

const pdf = async (c: StoredContract) => (await renderContractPdf(pdfInputFor(c))).toString();
const signPage = async (c: StoredContract, page = SignPage) => renderToStaticMarkup(await page({
  params: Promise.resolve({ id: c.id }),
  searchParams: Promise.resolve({ token: c.signingToken }),
}));

const squash = (text: string) => text.replace(/\s/gu, "");
const unescape = (html: string) => html.replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

type Printed = { heading: string; body: string; ref: string }[];

/** 每一條印出來的 [條號條名、內文、法條標籤]，去掉空白與自動換行，方便兩邊直接比。 */
function pdfClauses(text: string): Printed {
  const end = text.indexOf("\n甲方（") >= 0 ? text.indexOf("\n甲方（") : text.indexOf("\n甲方\n");
  return text.slice(0, end).split(/\n(?=第 [^\n]+ 條　)/u).slice(1).map((chunk) => {
    const [heading, ...rest] = chunk.split("\n");
    const at = rest.findIndex((line) => line.startsWith("依據　"));
    return {
      heading: squash(heading),
      body: squash(rest.slice(0, at < 0 ? undefined : at).join("")),
      ref: at < 0 ? "" : squash(rest[at].slice(3)).replaceAll("·", ""),
    };
  });
}
function pageClauses(html: string): Printed {
  return html.slice(0, html.indexOf("dg-contract-sigs")).split(/<h2 class="dg-contract-clause-title"/).slice(1).map((chunk) => {
    const [heading, rest] = chunk.split("</h2>");
    const [body, ref = ""] = rest.split('<div class="row"');
    return {
      heading: squash(unescape(`<h2${heading}`)),
      body: squash(unescape(body.replace(/<div[^>]*$/, ""))),
      ref: squash(unescape(`<div${ref}`.replace(/<div[^>]*$/, ""))).replace(/^依據/, ""),
    };
  });
}
const pdfTitle = (text: string) => text.split("DOCGEN TW · 電子契約\n")[1].split("\n")[0];
const pageTitle = (html: string) => unescape(html.match(/<h1 class="dg-sign-preview-title[^>]*>[^<]*/)![0]);

const ZH = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十"];
/** 存下的條文應該印成什麼：底線印成空白，其他一字不差。 */
const expected = (clauses: { n: number; title: string; body: string; ref: string[] }[]): Printed => clauses.map((c) => ({
  heading: squash(`第${ZH[c.n]}條${c.title}`),
  body: squash(c.body.replace(/__+/g, "")),
  ref: squash(c.ref.join("")),
}));

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  route.pathname = "/contracts/demo/sign";
  // 只固定日期，PDF 的「產生時間」才能逐字比對。
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T01:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** 把第一段符合的文字換成舊寫法；沒換到就讓測試失敗。 */
function rewrite(c: StoredContract, now: string, old: string) {
  expect(c.content).toContain(now);
  c.content = c.content.replaceAll(now, old);
}

describe("印建立當時存下的文字", () => {
  it.each([
    ["freelance", "100050", "壹拾萬零伍拾 元整（NT$ 100050）", "壹拾萬伍拾 元整（NT$ 100050）"],
    ["freelance", "35000.5", "參萬伍仟點伍 元整（NT$ 35000.5）", "參拾伍萬伍 元整（NT$ 35000.5）"],
    ["loan", "100050", "壹拾萬零伍拾", "壹拾萬伍拾"],
  ])("%s 金額 %s：PDF 與簽署頁都印舊的國字", async (id, amount, now, old) => {
    const c = await create(id, { amount });
    rewrite(c, now, old);
    const printed = { pdf: pdfClauses(await pdf(c)), page: pageClauses(await signPage(c)) };
    const n = id === "loan" ? 0 : 3;
    for (const clauses of [printed.pdf, printed.page]) {
      expect(clauses[n].body).toContain(squash(old));
      expect(clauses[n].body).not.toContain(squash(now));
    }
    const today = buildContractDocument(id, c.values).clauses;
    const stored = today.map((clause) => ({ ...clause, body: clause.body.replaceAll(now, old) }));
    expect(printed.pdf).toEqual(expected(stored));
    expect(printed.page).toEqual(expected(stored));
  });

  it("英文簽署頁也印存下的中文條文", async () => {
    const c = await create("freelance", { amount: "100050" });
    rewrite(c, "壹拾萬零伍拾", "壹拾萬伍拾");
    route.pathname = "/en/contracts/demo/sign";
    const html = await signPage(c, EnglishSignPage);
    expect(html).toContain("壹拾萬伍拾 元整");
    expect(html).not.toContain("壹拾萬零伍拾");
  });

  it("標題與條名也印存下的；條號或條名跟範本不同就不顯示法條標籤", async () => {
    const c = await create("loan", { amount: "100000" });
    const { title, clauses, footer } = buildContractDocument("loan", c.values);
    const stored = [
      ...clauses.map((clause) => ({ ...clause, title: `舊${clause.title}`, ref: [] })),
      { n: clauses.length + 1, title: "舊條款", body: "今天的範本沒有這一條。", ref: [] },
    ];
    c.content = [`舊${title}`, ...stored.map((s) => `第 ${s.n} 條  ${s.title}\n${s.body}`), footer].join("\n\n");
    const [text, html] = [await pdf(c), await signPage(c)];
    expect(pdfTitle(text)).toBe(`舊${title}`);
    expect(pageTitle(html)).toBe(`舊${title}`);
    expect(pdfClauses(text)).toEqual(expected(stored));
    expect(pageClauses(html)).toEqual(expected(stored));
  });

  it.each(FOOTERS)("存過的頁尾都認得：%s", async (footer) => {
    const c = await create("freelance", { amount: "100050" });
    rewrite(c, "壹拾萬零伍拾", "壹拾萬伍拾");
    rewrite(c, buildContractDocument("freelance", c.values).footer, footer);
    expect(pdfClauses(await pdf(c))).toHaveLength(buildContractDocument("freelance", c.values).clauses.length);
  });

  it("改了範本頁尾，舊頁尾要留在 lib/frozen-document.ts 的 PAST_FOOTERS 與這裡的 FOOTERS", () => {
    expect(FOOTERS).toContain(buildContractDocument("freelance", {}).footer);
  });
});

describe.each(TEMPLATES.map((template) => template.id))("範本 %s", (id) => {
  const extra = { amount: "100000", title: "虛構服務契約", body: "一、範圍\n1. 設計\n　含原始檔\n\n二、付款\n簽約後付款。" };

  it("今天建立的合約：標題、條號、條名、內文、法條標籤都跟照範本產生的相同", async () => {
    const c = await create(id, extra);
    const [text, html] = [await pdf(c), await signPage(c)];
    const today = buildContractDocument(id, c.values);
    expect(pdfTitle(text)).toBe(today.title);
    expect(pageTitle(html)).toBe(today.title);
    expect(pdfClauses(text)).toEqual(expected(today.clauses));
    expect(pageClauses(html)).toEqual(expected(today.clauses));
    // 沒有存全文時就是原本的做法，整份輸出要逐字相同。
    c.content = "";
    expect(text).toBe(await pdf(c));
    expect(html).toBe(await signPage(c));
  });

  it("存下的第一條跟今天不同：其他條與法條標籤不變", async () => {
    const c = await create(id, extra);
    const [first, ...others] = buildContractDocument(id, c.values).clauses;
    rewrite(c, `第 1 條  ${first.title}\n`, `第 1 條  ${first.title}\n舊句子。\n\n`);
    const stored = expected([{ ...first, body: `舊句子。${first.body}` }, ...others]);
    expect(pdfClauses(await pdf(c))).toEqual(stored);
    expect(pageClauses(await signPage(c))).toEqual(stored);
  });
});

describe("自訂合約內文", () => {
  const body = [
    "前言，金額是 {{amount}}，日期 {{sign_date}}。", "", "", "第 1 條  名稱", "內文一", "", "第 2 條  付款", "分兩期。", "",
    "第 3 條  保密", "雙方保密。", "", "第 9 條  其他", "無。",
  ].join("\n");

  it.each([["跟今天相同", false], ["第一條是舊寫法", true]])("有空行、「第 2 條  付款」與 {{amount}}，%s：一字不差", async (_case, old) => {
    const c = await create("custom", { title: "虛構契約", body, amount: "999" });
    if (old) rewrite(c, "雙方同意遵守下列各條規定。", "舊句子。");
    const [text, html] = [await pdf(c), await signPage(c)];
    for (const clauses of [pdfClauses(text), pageClauses(html)]) {
      expect(clauses.map((clause) => clause.heading)).toEqual(["第一條當事人", "第二條契約內容"]);
      expect(clauses[0].body).toContain(old ? "舊句子。" : "雙方同意遵守下列各條規定。");
      expect(clauses[1].body).toBe(squash(body));
    }
    // 每一行都還是自己一行。
    for (const line of body.split("\n").filter(Boolean)) expect(text).toContain(`\n${line}\n`);
    expect(text).not.toContain("999");
    expect(html).not.toContain("999");
  });
});

describe("切不出條文", () => {
  it.each([
    ["條號跳號", (text: string) => text.replace("第 3 條  ", "第 30 條  ")],
    ["少了最前面的條號", (text: string) => text.replace("第 1 條  ", "")],
    ["條號格式不符", (text: string) => text.replaceAll(/第 (\d+) 條 {2}/g, "第$1條 ")],
    ["沒有頁尾", (text: string) => text.slice(0, text.lastIndexOf("\n\n"))],
  ])("%s：整份照原樣印，不改用今天的句子，簽名與存證還在", async (_case, damage) => {
    const c = await create("freelance", { amount: "100050" });
    rewrite(c, "壹拾萬零伍拾", "壹拾萬伍拾");
    c.content = damage(c.content);
    const [text, html] = [await pdf(c), await signPage(c)];
    expect(squash(text)).toContain(squash(c.content));
    expect(unescape(html)).toContain(c.content);
    for (const output of [text, html]) expect(output).not.toContain("壹拾萬零伍拾");
    expect(pdfClauses(text).some((clause) => clause.heading.startsWith("第一條"))).toBe(false);
    expect(html).not.toContain("dg-contract-clause-title");
    expect(text).toContain(`[image ${SIG}]\n王測試\n`);
    expect(text).toContain("電子簽署存證\n");
    expect(text).toContain("甲方簽署　2026-12-26 09:00:00 (UTC+8)");
    expect(html).toContain(`<img src="${SIG}" alt="signature"`);
  });
});

describe("存下的全文是空的", () => {
  it.each(["", " \n "])("%j：照今天的範本產生", async (content) => {
    const c = await create("freelance", { amount: "100050" });
    c.content = content;
    const today = expected(buildContractDocument("freelance", c.values).clauses);
    expect(pdfClauses(await pdf(c))).toEqual(today);
    expect(pageClauses(await signPage(c))).toEqual(today);
  });
});

describe("簽署頁與 PDF 是同一份", () => {
  it.each(["a", "b"])("建立者是 %s", async (creator) => {
    const c = await create("freelance", { amount: "100050", creator_party: creator });
    rewrite(c, "壹拾萬零伍拾", "壹拾萬伍拾");
    const [text, html] = [await pdf(c), await signPage(c)];
    expect(pageClauses(html)).toEqual(pdfClauses(text));
    expect(pageClauses(html)[3].body).toContain("壹拾萬伍拾元整");
    expect(pageTitle(html)).toBe(pdfTitle(text));
    // 簽名仍在建立者那一欄。
    expect(text).toContain(`[image ${SIG}]\n${creator === "b" ? NAMES.party_b_name : NAMES.party_a_name}\n`);
  });

  it("印的時候不改存下的合約", async () => {
    const c = await create("freelance", { amount: "100050" });
    rewrite(c, "壹拾萬零伍拾", "壹拾萬伍拾");
    const before = structuredClone(c);
    await pdf(c);
    await signPage(c);
    expect(c).toEqual(before);
  });
});
