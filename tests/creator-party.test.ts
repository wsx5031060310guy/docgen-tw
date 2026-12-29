// 建立者可以是甲方或乙方。資料庫、簽名檔與寄信全部是假的。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredContract } from "@/lib/contract-store";
import type { SignFetchData } from "@/lib/sign-fetch";
import { pdfInputFor } from "@/lib/pdf/input";
import { runRiskCheck } from "@/lib/risk-rules";
import { buildContractDocument, contractTitle, getTemplate, TEMPLATES } from "@/lib/templates";

const route = vi.hoisted(() => ({ pathname: "/", search: "" }));
const states = vi.hoisted(() => ({ queue: [] as unknown[] }));
const fake = vi.hoisted(() => ({
  created: [] as Record<string, unknown>[],
  existing: null as Record<string, unknown> | null,
  updated: null as { values: Record<string, unknown>; content: string } | null,
  snapshot: null as { values: Record<string, unknown> } | null,
  mail: [] as { to: string; text: string; html: string }[],
}));

vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(route.search),
}));
vi.mock("@/components/TopNav", () => ({ TopNav: () => null }));
// states.queue 依序當成元件前幾個 useState 的初始值；undefined 保留原值。
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const queued = states.queue.shift();
      return actual.useState(queued === undefined ? initial : queued);
    },
  };
});
vi.mock("@/lib/prisma", () => ({
  prisma: {
    contract: {
      findUnique: async () => fake.existing,
      update: async ({ data }: { data: typeof fake.updated }) => {
        fake.updated = data;
        return { id: "demo", ...data };
      },
    },
    contractVersion: {
      count: async () => 0,
      create: async ({ data }: { data: typeof fake.snapshot }) => {
        fake.snapshot = data;
      },
    },
    $transaction: (items: Promise<unknown>[]) => Promise.all(items),
  },
}));
vi.mock("@/lib/contract-store", () => ({
  createContract: async (input: Record<string, unknown>) => {
    fake.created.push(input);
    return { id: "demo", signingToken: "fake", signingStatus: "AWAITING_RECIPIENT" };
  },
  findContractById: async () => fake.existing,
  setRecipientEmail: async () => {},
}));
vi.mock("@/lib/services/signing_service", () => ({
  persistSignaturePng: async (_id: string, image: string) => ({ url: `/fake/${image}`, filename: "fake.png", sha256: "fakehash" }),
}));
vi.mock("@/lib/api-keys", () => ({ resolveBearer: async () => ({ uid: "tester", keyId: "key" }) }));
vi.mock("@/lib/billing", () => ({
  getBillingStatus: async () => ({ plan: "PRO", quotaExceeded: false, usedThisMonth: 0 }),
  incrementUsage: async () => {},
  newUid: () => "tester",
  readUidFromRequest: () => "tester",
  writeUidCookie: () => {},
}));
vi.mock("@/lib/mailgun", () => ({
  mailgunConfigured: () => true,
  sendEmail: async (message: (typeof fake.mail)[number]) => {
    fake.mail.push(message);
    return { ok: true };
  },
}));
vi.mock("@/lib/pdf/render", () => ({ renderContractPdf: async () => Buffer.from("pdf") }));

import NewContractPage from "@/app/contracts/new/page";
import ContractViewPage from "@/app/contracts/[id]/page";
import SignClient from "@/app/contracts/[id]/sign/SignClient";
import { ContractComplete } from "@/components/ContractComplete";
import { POST as createInternal } from "@/app/api/contracts/route";
import { POST as createPublic } from "@/app/api/v1/contracts/route";
import { PATCH as editValues } from "@/app/api/contracts/[id]/values/route";
import { POST as sendInvite } from "@/app/api/contracts/[id]/invite/route";
import { notifyFullySigned } from "@/lib/notify";

const CLIENT = "林定作";
const DESIGNER = "陳設計";
const NAMES = { party_a_name: CLIENT, party_b_name: DESIGNER };
const SIGN_DATE = "中華民國 115 年 12 月 26 日";
const SENDER_SIG = "data:image/png;base64,U0VOREVS";
const RECIPIENT_SIG = "data:image/png;base64,UkVDSVBJRU5U";
const SENDER_AUDIT = "2026-12-26 09:00:00 (UTC+8)　IP 192.0.2.1　#sender-hash";
const RECIPIENT_AUDIT = "2026-12-26 10:30:00 (UTC+8)　IP 192.0.2.2　#recipient-hash";

const contract = (creator: "a" | "b", both = false): StoredContract => ({
  id: "demo", templateId: "freelance",
  values: { ...NAMES, sign_date: SIGN_DATE, ...(creator === "b" ? { creator_party: "b" } : {}) },
  client: CLIENT, content: "",
  senderSignatureUrl: SENDER_SIG, senderSignedAt: new Date("2026-12-26T01:00:00Z"), senderSignatureHash: "sender-hash", senderIp: "192.0.2.1",
  recipientName: creator === "b" ? CLIENT : DESIGNER, recipientEmail: "signer@example.com",
  recipientSignatureUrl: both ? RECIPIENT_SIG : null,
  recipientSignedAt: both ? new Date("2026-12-26T02:30:00Z") : null,
  recipientSignatureHash: both ? "recipient-hash" : null, recipientIp: both ? "192.0.2.2" : null,
  signingToken: "fake", signingStatus: both ? "FULLY_SIGNED" : "AWAITING_RECIPIENT",
  expiryDate: null, uid: "tester", createdAt: new Date("2026-12-26T01:00:00Z"), updatedAt: new Date("2026-12-26T02:30:00Z"),
});

/** 預覽簽名區每一欄的 [標題, 簽名圖, 姓名]。 */
const previewCells = (html: string) =>
  html.slice(html.indexOf("dg-contract-sigs")).split(/(?=>[甲乙]方(?:（[^）]*）)?<)/u).slice(1).map((cell) => [
    cell.match(/^>([甲乙]方)/u)![1],
    cell.match(/<img src="([^"]+)" alt="signature"/)?.[1] ?? null,
    cell.match(/<div style="font-size:13px">([^<]*)/)![1],
  ]);

beforeEach(() => {
  states.queue = [];
  route.pathname = "/";
  route.search = "";
  Object.assign(fake, { created: [], existing: null, updated: null, snapshot: null, mail: [] });
  vi.stubEnv("DATABASE_URL", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("PDF 簽名欄", () => {
  it("乙方陳設計建立並簽名：甲方簽名是空的，乙方是陳設計的簽名與稽核", () => {
    const input = pdfInputFor(contract("b"));
    // PDF 把 sender 印在甲方欄、recipient 印在乙方欄。
    expect(input.senderSignatureUrl).toBeNull();
    expect(input.senderAudit).toBeNull();
    expect(input.recipientSignatureUrl).toBe(SENDER_SIG);
    expect(input.recipientAudit).toBe(SENDER_AUDIT);
    expect(input.values).toEqual({ ...NAMES, sign_date: SIGN_DATE });
  });

  it("沒有 creator_party 的舊合約逐欄不變", () => {
    const base = { contractId: "demo", templateId: "freelance", values: { ...NAMES, sign_date: SIGN_DATE } };
    expect(pdfInputFor(contract("a"))).toStrictEqual({
      ...base, senderSignatureUrl: SENDER_SIG, recipientSignatureUrl: null, senderAudit: SENDER_AUDIT, recipientAudit: null,
    });
    expect(pdfInputFor(contract("a", true))).toStrictEqual({
      ...base, senderSignatureUrl: SENDER_SIG, recipientSignatureUrl: RECIPIENT_SIG, senderAudit: SENDER_AUDIT, recipientAudit: RECIPIENT_AUDIT,
    });
  });

  it("雙方簽完，乙方建立時簽名、時間、IP、雜湊都跟著同一個人", () => {
    expect(pdfInputFor(contract("b", true))).toStrictEqual({
      contractId: "demo", templateId: "freelance", values: { ...NAMES, sign_date: SIGN_DATE },
      senderSignatureUrl: RECIPIENT_SIG, senderAudit: RECIPIENT_AUDIT,
      recipientSignatureUrl: SENDER_SIG, recipientAudit: SENDER_AUDIT,
    });
  });
});

describe.each([
  ["POST /api/contracts", createInternal],
  ["POST /api/v1/contracts", createPublic],
])("%s", (_name, post) => {
  const create = (templateId: string, extra: Record<string, unknown>) => post(new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer fake" },
    body: JSON.stringify({ templateId, values: { ...NAMES, ...extra }, partyASignature: "sig", autoMilestones: false }),
  }));

  it.each([
    ["b", "freelance", { creator_party: "b" }, "b"],
    ["a", "freelance", { creator_party: "a" }, undefined],
    ["沒有", "freelance", {}, undefined],
    ["單方文件加 b", "dunning", { creator_party: "b" }, undefined],
  ])("creator_party：%s", async (_case, templateId, extra, stored) => {
    const response = await create(templateId, extra);
    expect(response.status).toBe(201);
    expect(fake.created).toHaveLength(1);
    expect(fake.created[0].values).toStrictEqual({ ...NAMES, ...(stored ? { creator_party: stored } : {}) });
    // 清單顯示「建立者 → 簽署人」
    expect(fake.created[0].client).toBe(stored ? DESIGNER : CLIENT);
    expect(fake.created[0].senderSignatureUrl).toBe("/fake/sig");
    expect(fake.created[0].content).not.toContain("creator_party");
  });

  it.each([["c"], ["B"], [""], [1], [null], [["b"]]])("creator_party：%j 回 400 而且不建立", async (value) => {
    const response = await create("freelance", { creator_party: value });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/甲方或乙方|creator_party/);
    expect(fake.created).toHaveLength(0);
  });
});

describe("簽署邀請信", () => {
  it.each([["b", DESIGNER, CLIENT], ["a", CLIENT, DESIGNER]] as const)("建立者是 %s：寄件人是建立者，不是收件人自己", async (creator, sender, signer) => {
    fake.existing = { ...contract(creator) };
    const response = await sendInvite(
      new Request("http://localhost/api", { method: "POST", body: JSON.stringify({ email: "signer@example.com" }) }),
      { params: Promise.resolve({ id: "demo" }) },
    );
    expect(response.status).toBe(200);
    expect(fake.mail).toHaveLength(1);
    expect(fake.mail[0].text).toContain(`${sender} 邀請你閱讀並簽署`);
    expect(fake.mail[0].text).toContain(`${signer} 您好`);
    expect(fake.mail[0].text).not.toContain(`${signer} 邀請你`);
  });
});

describe("修改合約內容", () => {
  it("修改條文仍保留建立編號，且不接受請求覆寫編號", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://fake.invalid/fake");
    const original = { id: "first", hash: "original-hash" };
    fake.existing = { id: "demo", uid: "tester", templateId: "freelance", signingStatus: "AWAITING_RECIPIENT", values: { ...NAMES, __submission: original } };
    const response = await editValues(
      new Request("http://localhost/api", { method: "PATCH", body: JSON.stringify({ values: { ...NAMES, amount: "120000", __submission: { id: "stolen", hash: "bad" } } }) }),
      { params: Promise.resolve({ id: "demo" }) },
    );
    expect(response.status).toBe(200);
    expect(fake.updated?.values).toMatchObject({ amount: "120000", __submission: original });
    expect(fake.snapshot?.values).toMatchObject({ __submission: original });
    expect(fake.updated?.content).not.toContain("__submission");
  });

  it.each([
    ["乙方建立，送 a", "b", { creator_party: "a" }],
    ["乙方建立，沒有送", "b", {}],
    ["乙方建立，送不合法的值", "b", { creator_party: 1 }],
    ["甲方建立，送 b", undefined, { creator_party: "b" }],
  ])("%s：保留原本的", async (_case, original, sent) => {
    vi.stubEnv("DATABASE_URL", "postgresql://fake.invalid/fake");
    const before = { ...NAMES, ...(original ? { creator_party: original } : {}) };
    fake.existing = { id: "demo", uid: "tester", templateId: "freelance", signingStatus: "AWAITING_RECIPIENT", values: before };
    const response = await editValues(
      new Request("http://localhost/api", { method: "PATCH", body: JSON.stringify({ values: { ...NAMES, amount: "120000", ...sent } }) }),
      { params: Promise.resolve({ id: "demo" }) },
    );
    expect(response.status).toBe(200);
    expect(fake.updated?.values).toStrictEqual({ ...NAMES, amount: "120000", ...(original ? { creator_party: original } : {}) });
    expect(fake.snapshot?.values).toStrictEqual(before);
    expect(fake.updated?.content).not.toContain("creator_party");
  });
});

describe("合約文字不受影響", () => {
  it.each(TEMPLATES.map((template) => template.id))("%s 的條文、標題與風險檢查相同", (id) => {
    const template = getTemplate(id)!;
    const values = { ...template.defaults, ...NAMES, rate: "18", penalty_rate: "0.8", amount: "1250000" };
    const marked = { ...values, creator_party: "b" };
    const text = (input: Record<string, string>) => {
      const document = buildContractDocument(id, input);
      const fullText = document.clauses.map((clause) => clause.body).join("\n");
      return { ...document, generatedAt: "", contractTitle: contractTitle(id, input), risks: runRiskCheck({ templateId: id, values: input, fullText }) };
    };
    expect(text(marked)).toEqual(text(values));
    expect(JSON.stringify(text(marked))).not.toContain("creator_party");
  });
});

describe("完成信", () => {
  it.each(["a", "b"] as const)("建立者是 %s：甲乙方姓名照合約，缺姓名時只補簽署人那一方", async (creator) => {
    await notifyFullySigned(contract(creator, true));
    expect(fake.mail[0].text).toContain(`甲方：${CLIENT}\n乙方：${DESIGNER}\n`);
    expect(fake.mail[0].text + fake.mail[0].html).not.toContain("creator_party");

    fake.mail = [];
    const unnamed = contract(creator, true);
    unnamed.values = creator === "b" ? { creator_party: "b" } : {};
    await notifyFullySigned(unnamed);
    expect(fake.mail[0].text).toContain(creator === "b" ? `甲方：${CLIENT}\n乙方：—\n` : `甲方：—\n乙方：${DESIGNER}\n`);
  });
});

describe.each(["zh-Hant", "en"] as const)("畫面 %s", (locale) => {
  const en = locale === "en";
  const prefix = en ? "/en" : "";
  const values = (creator: "a" | "b") => contract(creator).values;
  const expected = (creator: "a" | "b", sender: string | null, recipient: string | null) =>
    creator === "b" ? [["甲方", recipient, CLIENT], ["乙方", sender, DESIGNER]] : [["甲方", sender, CLIENT], ["乙方", recipient, DESIGNER]];

  const step3 = (id: string, stepValues: Record<string, string>) => {
    route.pathname = `${prefix}/contracts/new`;
    route.search = `tpl=${id}`;
    // tplId, step, values, prefillBanner, prefillFailed, errors, showLegal, 建立者簽名
    states.queue = [undefined, 3, stepValues, undefined, undefined, undefined, undefined, SENDER_SIG];
    return renderToStaticMarkup(createElement(NewContractPage));
  };

  it.each(["a", "b"] as const)("建立頁第 3 步，建立者是 %s", (creator) => {
    const html = step3("freelance", values(creator));
    expect(previewCells(html)).toEqual(expected(creator, SENDER_SIG, null));
    expect(html.match(/<input type="radio"[^>]*checked=""[^>]*>/g)).toHaveLength(1);
    expect(html).toMatch(new RegExp(`<input type="radio"[^>]*checked=""[^>]*value="${creator}"`));
    const radioText = html.replace(/<[^>]+>/g, "");
    expect(radioText).toContain(en ? `Party B (Contractor): ${DESIGNER}` : `乙方（承攬人）${DESIGNER}`);
    const pad = html.match(/<span class="field-label" id="[^"]*">([^<]*)/)![1].trim();
    expect(pad).toBe(creator === "b"
      ? (en ? `Party B (Contractor): ${DESIGNER}` : `乙方（承攬人）　${DESIGNER}`)
      : (en ? `Party A (Client): ${CLIENT}` : `甲方（定作人）　${CLIENT}`));
  });

  it("單方文件沒有「我是」選項，即使草稿帶了 b 也算甲方", () => {
    const html = step3("dunning", values("b"));
    expect(html).not.toContain('type="radio"');
    expect(previewCells(html)).toEqual([["甲方", SENDER_SIG, CLIENT]]);
  });

  it.each(["a", "b"] as const)("完成頁，建立者是 %s", (creator) => {
    const html = renderToStaticMarkup(createElement(ContractComplete, {
      locale, template: getTemplate("freelance")!, values: values(creator), sigA: SENDER_SIG,
      contractId: "demo", recipientUrl: "https://docgen.example/x", signingToken: "fake", onHome: () => {},
    }));
    expect(previewCells(html)).toEqual(expected(creator, SENDER_SIG, null));
    const [done, waiting] = creator === "b" ? ["乙", "甲"] : ["甲", "乙"];
    const [doneEn, waitingEn] = creator === "b" ? ["B", "A"] : ["A", "B"];
    expect(html).toContain(en
      ? `Party ${doneEn}&#x27;s details were submitted. Party ${waitingEn} still needs to sign`
      : `${done}方資料已送出，${waiting}方仍需透過下方連結完成簽署。`);
    expect(html).toContain(en ? `Copy Party ${waitingEn} signing link` : `複製${waiting}方待簽連結`);
    expect(html).not.toContain(en ? `Copy Party ${doneEn} signing link` : `複製${done}方待簽連結`);
  });

  it.each(["a", "b"] as const)("合約詳細頁，建立者是 %s", (creator) => {
    route.pathname = `${prefix}/contracts/demo`;
    const c = contract(creator);
    states.queue = [{
      // senderName 照 GET /api/contracts/[id] 的算法，永遠是甲方姓名。
      contract: { ...c, senderName: CLIENT, senderHashShort: "sender-h", recipientHashShort: null, createdAt: "2026-12-26T01:00:00Z", senderSignedAt: "2026-12-26T01:00:00Z" },
      milestones: [], case: null,
    }];
    const params = Object.assign(Promise.resolve({ id: "demo" }), { status: "fulfilled", value: { id: "demo" } });
    const html = renderToStaticMarkup(createElement(ContractViewPage, { params }));
    expect(html).toContain(en ? `Party A: ${CLIENT}` : `甲方：${CLIENT}`);
    expect(html).toContain(en ? `Party B: ${DESIGNER}` : `乙方：${DESIGNER}`);
    const waiting = creator === "b" ? ["待甲方簽", "Awaiting Party A"] : ["待乙方簽", "Awaiting Party B"];
    expect(html).toContain(waiting[en ? 1 : 0]);
    const cards = html.split("dg-signature-summary-card__title").slice(1);
    expect(cards.map((card) => card.slice(0, card.indexOf("</article>")).includes("sender-h"))).toEqual(creator === "b" ? [false, true] : [true, false]);
  });

  it.each(["a", "b"] as const)("對方簽署頁，建立者是 %s", (creator) => {
    route.pathname = `${prefix}/contracts/demo/sign`;
    const initial: SignFetchData = {
      id: "demo", templateId: "freelance", signingStatus: "AWAITING_RECIPIENT", senderName: CLIENT,
      recipientName: creator === "b" ? null : DESIGNER, recipientEmail: null, values: values(creator), senderSignatureUrl: SENDER_SIG,
    };
    // readProgress, data, 簽署人的簽名
    states.queue = [undefined, undefined, RECIPIENT_SIG];
    const html = renderToStaticMarkup(createElement(SignClient, { id: "demo", token: "fake", initial }));
    expect(previewCells(html)).toEqual(expected(creator, SENDER_SIG, RECIPIENT_SIG));
    const [sender, signer] = creator === "b" ? [DESIGNER, CLIENT] : [CLIENT, DESIGNER];
    expect(html).toContain(en ? `Sent by ${sender}` : `由 ${sender} 寄送`);
    expect(html).toMatch(new RegExp(`<input id="recipient-name"[^>]*value="${signer}"`));
    expect(html).toContain(en
      ? `Shown in Party ${creator === "b" ? "A" : "B"}&#x27;s signature field`
      : `將顯示於合約${creator === "b" ? "甲" : "乙"}方簽署欄`);
  });
});
