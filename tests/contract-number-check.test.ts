// 不可能成立的數字在簽名前擋下；付款比例合計不是 100% 只提醒。資料庫、簽名檔與次數全部是假的，姓名是虛構的。
import { createHash } from "node:crypto";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/dict";
import { TEMPLATES, getTemplate, type Clause, type Values } from "@/lib/templates";

const fake = vi.hoisted(() => ({
  created: [] as Record<string, unknown>[], signatures: 0, usage: 0, claimed: 0,
  pathname: "/contracts/new", search: "", props: {} as Record<string, Record<string, unknown>>,
}));
const stub = vi.hoisted(() => (name: string) => () => ({ [name]: (props: Record<string, unknown>) => { fake.props[name] = props; return null; } }));
vi.mock("next/navigation", () => {
  const router = { push: () => {} };
  return { useRouter: () => router, usePathname: () => fake.pathname, useSearchParams: () => new URLSearchParams(fake.search) };
});
vi.mock("@/components/TopNav", stub("TopNav"));
vi.mock("@/components/Stepper", stub("Stepper"));
vi.mock("@/components/ContractPreview", stub("ContractPreview"));
vi.mock("@/components/SignaturePad", stub("SignaturePad"));
vi.mock("@/components/RiskCheckPanel", stub("RiskCheckPanel"));
vi.mock("@/components/BillingBanner", stub("BillingBanner"));
vi.mock("@/components/ContractTemplatePicker", stub("ContractTemplatePicker"));
vi.mock("@/components/ContractComplete", stub("ContractComplete"));
vi.mock("@/components/AiContractBox", stub("AiContractBox"));
// 頁面測試只看交給欄位元件的 errors；元件本身另外用 importActual 畫出來。
vi.mock("@/components/ContractFormFields", stub("ContractFormFields"));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/contract-store", () => ({
  createContract: async (input: Record<string, unknown>) => {
    fake.created.push(input);
    return { id: "demo", signingToken: "fake", signingStatus: "AWAITING_RECIPIENT" };
  },
}));
vi.mock("@/lib/services/signing_service", () => ({
  persistSignaturePng: async () => { fake.signatures += 1; return { url: "/fake.png", filename: "fake.png", sha256: "fakehash" }; },
}));
vi.mock("@/lib/api-keys", () => ({ resolveBearer: async () => ({ uid: "tester", keyId: "number-check" }) }));
vi.mock("@/lib/billing", () => ({
  getBillingStatus: async () => ({ plan: "PRO", quotaExceeded: false, usedThisMonth: 0 }),
  incrementUsage: async () => { fake.usage += 1; },
  newUid: () => "tester", readUidFromRequest: () => "tester", writeUidCookie: () => {},
}));
vi.mock("@/lib/contract-bot", () => ({
  claimDraft: async () => { fake.claimed += 1; return { id: "d1", uid: "tester" }; },
  markDraftContract: async () => {}, releaseDraft: async () => {},
}));

import { POST as createInternal } from "@/app/api/contracts/route";
import { POST as createPublic } from "@/app/api/v1/contracts/route";
import NewContractPage from "@/app/contracts/new/page";
import { contractNewStrings, englishSubmitError } from "@/lib/i18n/pages/contract-new";

const NAMES = { party_a_name: "測試甲", party_b_name: "測試乙" };
const SIGN_DATE = "中華民國 115 年 12 月 27 日";
const NORMAL: Record<string, Values> = {
  freelance: { scope: "測試設計", deadline: "2027/06/30", amount: "100000" },
  nda: { purpose: "測試合作" },
  loan: { amount: "50000" },
  consign: { task: "測試代辦", fee: "3000" },
  employ: { position: "測試職務", start_date: "2027/01/04", salary: "40000" },
  lease: { address: "虛構市測試路 1 號", rent: "20000", deposit: "40000" },
  sale: { item: "測試商品", price: "9000" },
  custom: { body: "第一條 測試內容" },
  dunning: { contract_subject: "測試契約", original_due_date: "2026/11/30", amount_owed: "5000" },
  "cert-mail": { party_a_address: "虛構市測試路 1 號", party_b_address: "虛構市測試路 2 號", subject: "測試主旨", facts: "測試事實", request: "測試請求", deadline_days: "7" },
};
const valuesFor = (id: string, extra: Values = {}): Values => ({
  ...getTemplate(id)!.defaults, ...NAMES, sign_date: SIGN_DATE, ...NORMAL[id], ...extra,
});

const PLAIN = "請直接填數字，例如 100000";
// [範本, 欄位, 值, 中文, 英文, v1 英文, 網頁 API 的欄位名稱]
const BAD: [string, string, string, string, string, string, string][] = [
  ["loan", "amount", "-50000", "要大於 0", "Must be greater than 0", "must be greater than 0", "借款金額"],
  ["loan", "rate", "-3", "不可以是負數", "Cannot be negative", "must not be negative", "年利率"],
  ["loan", "term_months", "0", "至少要 1 個月", "Must be at least 1 month", "must be at least 1", "借款期間"],
  ["loan", "repay_day", "35", "要填 1 到 31 的整數", "Enter a whole number from 1 to 31", "must be an integer from 1 to 31", "每月還款日"],
  ["freelance", "amount", "1e5", PLAIN, "Enter digits only, for example 100000", "must be a plain number, e.g. 100000", "報酬金額"],
  ["lease", "deposit", "-1", "不可以是負數", "Cannot be negative", "must not be negative", "押金"],
];
const FOUR = Object.fromEntries(BAD.slice(0, 4).map(([, field, value]) => [field, value]));

const APIS = [["網頁 API", createInternal, "/api/contracts"], ["v1 API", createPublic, "/api/v1/contracts"]] as const;
const send = async (post: (req: Request) => Promise<Response>, path: string, templateId: string, values: unknown, extra = {}) => {
  const res = await post(new Request(`http://localhost${path}`, {
    method: "POST", headers: { authorization: "Bearer dk_test" },
    body: JSON.stringify({ templateId, values, partyASignature: "sig", ...extra }),
  }));
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  Object.assign(fake, { created: [], signatures: 0, usage: 0, claimed: 0, pathname: "/contracts/new", search: "", props: {} });
  vi.stubEnv("DATABASE_URL", "");
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("checkContractNumbers", () => {
  const check = async (id: string, values: Record<string, unknown>) =>
    (await import("@/lib/contract-number-check")).checkContractNumbers(id, values);

  it("每一種範本的每一個數字欄位都不收負數與 1e5；0 只有金額必填、期間與還款日不收", async () => {
    const zeroBlocked: string[] = [];
    for (const { id, fields } of TEMPLATES) {
      for (const { id: field } of fields.filter((f) => f.type === "number")) {
        for (const value of ["-1", "－１", "−1", "NT$-1", "-NT$1", "-1,000 元", "1e5", "1E5", "１ｅ５", "1e+5", "1e-5", "-1e5", "NaN", "Infinity"]) {
          expect(await check(id, { [field]: value }), `${id}.${field} ${value}`).toHaveProperty(field);
        }
        for (const value of ["", "  ", "　", undefined, null, "1", 1, "31"]) expect(await check(id, { [field]: value })).toEqual({});
        if ((await check(id, { [field]: "0" }))[field]) zeroBlocked.push(`${id}.${field}`);
      }
    }
    expect(zeroBlocked.sort()).toEqual([
      "dunning.amount_owed", "employ.salary", "freelance.amount", "lease.rent", "loan.amount", "loan.repay_day", "loan.term_months", "nda.term_years", "sale.price",
    ]);
  });

  it.each(["32", "0", "1.5", "月底", "1萬", "2億", "31%", "5元", "NT$5", "-5", "1e1", "5日"])("還款日「%s」不行；到期一次還清不看還款日", async (repay_day) => {
    expect(await check("loan", { repay_day })).toEqual({ repay_day: "dayOfMonth" });
    expect(await check("loan", { repay_day, repay_method: "once" })).toEqual({});
  });

  it("讀不懂但不是不可能的寫法不擋；不認得的範本交給後面處理", async () => {
    expect(await check("nda", { term_years: "永久" })).toEqual({});
    expect(await check("loan", { amount: "NT$ 12萬元", rate: "5%", term_months: "12個月" })).toEqual({});
    expect(await check("loan", { term_months: "0.5" })).toEqual({ term_months: "minMonth" });
    expect(await check("nope", { amount: "-1" })).toEqual({});
  });
});

describe.each(APIS)("%s", (name, post, path) => {
  it.each(BAD)("%s.%s＝%s 回 400，不建立合約、不扣次數", async (id, field, value, zh, en, v1, label) => {
    const { status, body } = await send(post, path, id, valuesFor(id, { [field]: value }));
    const error = name === "網頁 API" ? `「${label}」${zh}` : `values.${field} ${v1}`;
    expect({ status, body }).toEqual({ status: 400, body: { error } });
    expect(fake).toMatchObject({ created: [], signatures: 0, usage: 0 });
    if (name === "網頁 API") expect(englishSubmitError(body.error, status)).toMatch(new RegExp(`^[\\x20-\\x7e]+: ${en}$`));
  });

  it("金額 120,000 與全形 １２０，０００ 照舊可以，國字是壹拾貳萬", async () => {
    for (const amount of ["120,000", "１２０，０００"]) {
      expect((await send(post, path, "freelance", valuesFor("freelance", { amount }))).status).toBe(201);
      expect(fake.created.at(-1)!.content).toContain(`新臺幣 壹拾貳萬 元整（NT$ ${amount}）`);
    }
    expect(fake.usage).toBe(2);
  });

  it.each([
    ["loan", { rate: "0" }], ["lease", { deposit: "0" }], ["loan", { repay_day: "31" }], ["loan", { repay_day: "" }], ["loan", { repay_day: "05" }], ["loan", { repay_day: "５" }],
    ["freelance", { milestones: "簽約 30%、開發完成 40%、驗收通過 40%" }],
  ] as [string, Values][])("%s %j 可以送出", async (id, extra) => {
    expect((await send(post, path, id, valuesFor(id, extra))).status).toBe(201);
    expect(fake.created).toHaveLength(1);
  });
});

it("LINE 草稿帶的數字有錯時，草稿不會被用掉", async () => {
  const link = { draftId: "d1", draftToken: "t1" };
  expect((await send(createInternal, "/api/contracts", "loan", valuesFor("loan", { amount: "0" }), link)).status).toBe(400);
  expect(fake.claimed).toBe(0);
  expect((await send(createInternal, "/api/contracts", "loan", valuesFor("loan"), link)).status).toBe(201);
  expect(fake.claimed).toBe(1);
});

it("十種範本用正常值建立，條文跟改動前一字不差", async () => {
  const clauses: [string, Clause[]][] = [];
  for (const { id } of TEMPLATES) {
    const { status, body } = await send(createInternal, "/api/contracts", id, valuesFor(id));
    expect(status, id).toBe(201);
    clauses.push([id, body.document.clauses]);
  }
  expect(clauses).toHaveLength(10);
  // 改動前（851a095）算出的雜湊；日後刻意改條文時才更新。
  expect(createHash("sha256").update(JSON.stringify(clauses)).digest("hex")).toBe("d08a7905ae29ca5576c0b07f4ffb1bd234cbbcd7caa6b7381e14072e2890a57e");
});

describe("付款比例提醒", () => {
  const html = async (milestones: string, locale: Locale = "zh-Hant", id = "freelance", field = "milestones") => {
    const { ContractFormFields } = await vi.importActual<typeof import("@/components/ContractFormFields")>("@/components/ContractFormFields");
    const template = getTemplate(id)!;
    return renderToStaticMarkup(createElement(ContractFormFields, {
      template, groups: { all: template.fields }, values: { [field]: milestones }, errors: {}, locale, onChange: () => {},
    }));
  };
  const total = async (text: string) => (await html(text)).match(/付款比例加起來是 ([\d.]+)%，請確認/)?.[1];

  it.each([
    ["簽約 30%、開發完成 40%、驗收通過 40%", "110"],
    ["簽約 30%、開發完成 40%、驗收通過 40%，逾期每日加計 0.1%", "110"],
    ["簽約３０％，驗收６０％", "90"],
    ["簽約30%驗收80%", "110"],
    ["30%簽約 40%期中 40%驗收", "110"],
    ["30%、40%、40%", "110"],
    ["第一期 33.3%\n第二期 33.3%\n第三期 33.3%", "99.9"],
    ["簽約 30%（含稅）、驗收 80%（含稅）", "110"],
    ["先付 30%，驗收後再付 80%", "110"],
    ["簽約支付 50%、驗收支付 100%", "150"],
    ["簽約付款 100%、驗收付款 20%", "120"],
  ])("「%s」提醒 %s%%", async (text, expected) => {
    expect(await total(text)).toBe(expected);
  });

  it.each([
    "簽約 30%、驗收 70%，逾期每日加計 0.1%", "簽約 30%、期中 30%、驗收 40%", "", "驗收後一次付清", "簽約 30%，尾款驗收後付清",
    "簽約 30%、期中 30%、餘款驗收後付清", "簽約 30%、期中 30%、驗收百分之四十", "簽約 33.3%、期中 33.3%、驗收 33.4%",
    "簽約 30%、驗收 70%，營業稅 5% 外加", "簽約 30%、驗收 70%，提前付清折扣 5%", "簽約 30%、驗收 70%，遲延利息年息 5%",
    "簽約 30%、驗收 70%，違約金每日 0.1%，上限 20%", "簽約 30%、驗收 70%，逾期付款者，應另付 5%",
    "簽約 30%（其中 10% 為訂金）、驗收 70%", "簽約 30%、驗收 70%，合計 100%", "完成 50%，付 30%；完成 100%，付 70%",
    "簽約支付 50%、完成 100%", "簽約付 50%、驗收付清 100%", "簽約付 50%、驗收累計付 100%", "簽約付 50%、尾款付 100%", "簽約付 50%、驗收付 100% 餘款",
    "進度 50% 付 30%、驗收 70%", "簽約 30-40%、驗收 60%", "簽約 30%、驗收 70% 逾期每日 0.1%", "簽約 20%、每月 10%，共 8 期",
  ])("「%s」不提醒", async (text) => {
    expect(await total(text)).toBeUndefined();
  });

  it("提醒寫在付款比例欄位下方，用 aria-describedby 連到；英文版是英文；別的欄位沒有", async () => {
    const page = await html("簽約 30%、驗收 80%");
    expect(page).toMatch(/<span[^>]*id="contract-field-milestones-hint"[^>]*role="status"[^>]*>付款比例加起來是 110%，請確認<\/span>/);
    expect(page.match(/<textarea[^>]*id="contract-field-milestones"[^>]*>/)![0]).toContain('aria-describedby="contract-field-milestones-hint"');
    expect(await html("30% on signing, 80% on acceptance", "en")).toContain("Payment percentages add up to 110%. Please check.");
    expect(await html("簽約 30%、驗收 80%", "zh-Hant", "freelance", "scope")).not.toContain("付款比例加起來");
    expect(await html("簽約 30%、驗收 80%", "zh-Hant", "custom", "body")).not.toContain("付款比例加起來");
  });
});

/** 專案沒有 DOM 套件；只做 React 掛載頁面需要的最小節點。 */
class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  style = { setProperty() {} };
  namespaceURI = "http://www.w3.org/1999/xhtml";
  nodeName: string;
  tagName: string;
  constructor(public nodeType: number, name: string, public ownerDocument: unknown, public nodeValue = "") {
    this.nodeName = this.tagName = name.toUpperCase();
  }
  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null; }
  get lastChild(): FakeNode | null { return this.childNodes.at(-1) ?? null; }
  get text(): string { return this.nodeValue + this.childNodes.map((node) => node.text).join(""); }
  set textContent(value: string) { this.childNodes = []; this.nodeValue = value; }
  insertBefore(node: FakeNode, before: FakeNode | null) {
    node.parentNode?.removeChild(node);
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node: FakeNode) { return this.insertBefore(node, null); }
  removeChild(node: FakeNode) { this.childNodes = this.childNodes.filter((child) => child !== node); node.parentNode = null; return node; }
  setAttribute() {}
  setAttributeNS() {}
  removeAttribute() {}
  addEventListener() {}
  removeEventListener() {}
  find(match: (node: FakeNode) => boolean): FakeNode | undefined {
    if (match(this)) return this;
    for (const child of this.childNodes) { const hit = child.find(match); if (hit) return hit; }
  }
}

describe("建立合約頁按下一步", () => {
  let container: FakeNode;
  let root: Root | null;
  let focused: string[];

  beforeEach(() => {
    root = null;
    focused = [];
    const doc = Object.assign(new FakeNode(9, "#document", null), {
      createElement: (name: string) => new FakeNode(1, name, doc),
      createElementNS: (_ns: string, name: string) => new FakeNode(1, name, doc),
      createTextNode: (text: string) => new FakeNode(3, "#text", doc, text),
      getElementById: (id: string) => ({ focus: () => focused.push(id) }), activeElement: null, defaultView: null as unknown,
    });
    container = new FakeNode(1, "div", doc);
    const win = {
      document: doc, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      location: { origin: "https://docgen.example.test", pathname: "/contracts/new", search: "" },
      confirm: () => true, addEventListener() {}, removeEventListener() {}, HTMLIFrameElement: class {}, event: undefined,
    };
    doc.defaultView = win;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("Element", FakeNode);
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => { run(); return 0; });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", async () => { throw new Error("這個測試不可以連線"); });
  });
  afterEach(async () => { await act(async () => root?.unmount()); vi.unstubAllGlobals(); });

  /** 開頁面、填好欄位、按「下一步：簽署」，回傳欄位錯誤與有沒有到步驟 3。 */
  const next = async (id: string, extra: Values, locale: Locale = "zh-Hant") => {
    const t = contractNewStrings[locale];
    fake.pathname = locale === "en" ? "/en/contracts/new" : "/contracts/new";
    fake.search = `tpl=${id}`;
    const click = async (label: string) => {
      const button = container.find((node) => node.nodeName === "BUTTON" && node.text === label)!;
      const key = Object.keys(button).find((name) => name.startsWith("__reactProps$"))!;
      await act(async () => { void (button as unknown as Record<string, { onClick: () => unknown }>)[key].onClick(); });
    };
    root = createRoot(container as unknown as Element);
    await act(async () => root!.render(createElement(NewContractPage)));
    if (container.text.includes(t.nextDetails)) await click(t.nextDetails);
    for (const [field, value] of Object.entries({ ...NAMES, ...NORMAL[id], ...extra })) {
      await act(async () => (fake.props.ContractFormFields.onChange as (id: string, value: string) => void)(field, value));
    }
    await click(t.nextSign);
    const signing = container.text.includes(t.step3Title);
    return { signing, errors: signing ? {} : fake.props.ContractFormFields.errors, focused, text: container.text };
  };

  it.each(BAD)("%s.%s＝%s 留在步驟 2，欄位顯示原因", async (id, field, value, zh, en) => {
    expect(await next(id, { [field]: value })).toMatchObject({ signing: false, errors: { [field]: zh }, focused: [`contract-field-${field}`] });
    await act(async () => root?.unmount());
    expect(await next(id, { [field]: value }, "en")).toMatchObject({ signing: false, errors: { [field]: en } });
  });

  it("借據四個錯誤一起顯示，移到第一個有錯的欄位", async () => {
    const result = await next("loan", FOUR);
    expect(result.errors).toEqual(Object.fromEntries(BAD.slice(0, 4).map(([, field, , zh]) => [field, zh])));
    expect(result.focused).toEqual(["contract-field-amount"]);
    expect(result.text).toContain("請修正標示的欄位");
  });

  it("利率超過 16% 與必填的提示照舊", async () => {
    const { errors, focused: at } = await next("loan", { amount: "", rate: "17", repay_day: "35" });
    expect(errors).toEqual({ amount: "此欄位為必填", rate: "依民法 §205，年利率不得逾 16%", repay_day: "要填 1 到 31 的整數" });
    expect(at).toEqual(["contract-field-amount"]);
  });

  it.each([
    ["loan", { rate: "0" }], ["loan", { repay_day: "31" }], ["loan", { repay_day: "" }], ["lease", { deposit: "0" }],
    ["freelance", { milestones: "簽約 30%、開發完成 40%、驗收通過 40%" }],
  ] as [string, Values][])("%s %j 可以到步驟 3", async (id, extra) => {
    expect(await next(id, extra)).toMatchObject({ signing: true });
  });

  it.each(TEMPLATES.map((template) => template.id))("%s 用正常值可以到步驟 3", async (id) => {
    expect(await next(id, {})).toMatchObject({ signing: true });
  });
});
