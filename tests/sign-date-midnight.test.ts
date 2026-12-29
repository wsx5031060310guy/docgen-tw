// 簽約日是「當下的台灣日期」，不是載入頁面那天。姓名都是虛構的。
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { contractNewStrings } from "@/lib/i18n/pages/contract-new";
import { TEMPLATES, type Values } from "@/lib/templates";

type Props = Record<string, unknown>;
const page = vi.hoisted(() => ({ search: "", props: {} as Record<string, Record<string, unknown>> }));
vi.mock("next/navigation", () => {
  const router = { push: () => {} };
  return { useRouter: () => router, usePathname: () => "/contracts/new", useSearchParams: () => new URLSearchParams(page.search) };
});
const stub = vi.hoisted(() => (name: string) => () => ({ [name]: (props: Record<string, unknown>) => { page.props[name] = props; return null; } }));
vi.mock("@/components/TopNav", stub("TopNav"));
vi.mock("@/components/Stepper", stub("Stepper"));
vi.mock("@/components/Icon", stub("Icon"));
vi.mock("@/components/ContractPreview", stub("ContractPreview"));
vi.mock("@/components/SignaturePad", stub("SignaturePad"));
vi.mock("@/components/RiskCheckPanel", stub("RiskCheckPanel"));
vi.mock("@/components/BillingBanner", stub("BillingBanner"));
vi.mock("@/components/ContractTemplatePicker", stub("ContractTemplatePicker"));
vi.mock("@/components/ContractFormFields", stub("ContractFormFields"));
vi.mock("@/components/ContractComplete", stub("ContractComplete"));
vi.mock("@/components/AiContractBox", stub("AiContractBox"));

const KEY = "docgen:contract-form";
const BEFORE = "2026-12-31T23:50:00+08:00";
const AFTER = "2027-01-01T00:10:00+08:00";
const DEC_31 = "中華民國 115 年 12 月 31 日";
const JAN_1 = "中華民國 116 年 1 月 1 日";
const NAMES = { party_a_name: "王測試", party_b_name: "李虛構" };
const IDS = TEMPLATES.map((template) => template.id);
const at = (time: string) => vi.setSystemTime(new Date(time));

// 範本的預設簽約日在載入模組時就決定，所以要在指定的時間重新載入。
const loadAt = async (time: string) => {
  at(time);
  vi.resetModules();
  const [draft, { getTemplate }, { default: Page }] = await Promise.all([
    import("@/lib/contract-form-draft"), import("@/lib/templates"), import("@/app/contracts/new/page"),
  ]);
  const signDate = (id: string, values: Values) => draft.withCurrentSignDate(getTemplate(id)!, values, new Date()).sign_date;
  return { ...draft, getTemplate, Page, signDate };
};

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetModules(); });

describe.each(["UTC", "Asia/Taipei", "America/Los_Angeles"])("電腦時區 %s", (zone) => {
  it.each(IDS)("%s：12/31 載入，之後取用都是當下的台灣日期", async (id) => {
    vi.stubEnv("TZ", zone);
    const { newForm, signDate, getTemplate } = await loadAt(BEFORE);
    const { values } = newForm(id);
    expect(values.sign_date).toBe(DEC_31);
    for (const [time, expected] of [
      ["2026-12-31T23:59:59+08:00", DEC_31],
      ["2027-01-01T00:00:00+08:00", JAN_1],
      ["2027-01-01T08:30:00+08:00", JAN_1],
      ["2027-02-01T00:10:00+08:00", "中華民國 116 年 2 月 1 日"],
    ]) {
      at(time);
      expect(signDate(id, values)).toBe(expected);
    }
    // 只換取用的那一份，表單與範本都不動。
    expect(values).toEqual(getTemplate(id)!.defaults);
  });
});

describe("改過的簽約日與分頁暫存", () => {
  it("跟預設不同的照原樣；空白的用當下日期", async () => {
    const { signDate } = await loadAt(BEFORE);
    at(AFTER);
    expect(signDate("loan", { sign_date: "中華民國 115 年 11 月 1 日" })).toBe("中華民國 115 年 11 月 1 日");
    for (const values of [{}, { sign_date: "" }, { sign_date: " 　" }]) expect(signDate("loan", values as Values)).toBe(JAN_1);
  });

  it("12/31 存的內容沒有簽約日，1/1 還原是 1/1；本來就改過的照留", async () => {
    const first = await loadAt(BEFORE);
    const start = first.newForm("loan");
    const save = (values: Values) => first.serializeForm({ state: { ...start, values: { ...start.values, ...values } }, step: 2, source: "" });
    const plain = save(NAMES);
    const edited = save({ ...NAMES, sign_date: "中華民國 115 年 11 月 1 日" });
    expect(plain).not.toContain("sign_date");

    const next = await loadAt(AFTER);
    expect(next.signDate("loan", next.parseForm(plain)!.state.values)).toBe(JAN_1);
    expect(next.signDate("loan", next.parseForm(edited)!.state.values)).toBe("中華民國 115 年 11 月 1 日");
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
  removeAttribute() {}
  addEventListener() {}
  removeEventListener() {}
  find(match: (node: FakeNode) => boolean): FakeNode | undefined {
    if (match(this)) return this;
    for (const child of this.childNodes) { const hit = child.find(match); if (hit) return hit; }
  }
}

describe("建立合約頁", () => {
  const zh = contractNewStrings["zh-Hant"];
  const PURPOSE = { ...NAMES, purpose: "測試合作" };
  let store: Map<string, string>;
  let listeners: Map<string, Set<(event: unknown) => void>>;
  let container: FakeNode;
  let root: Root | null;
  let posts: { values: Values }[];
  let linkReply: { templateId: string; values: Values };
  let postReply: () => Promise<Response>;

  beforeEach(() => {
    store = new Map();
    listeners = new Map();
    posts = [];
    root = null;
    page.search = "";
    page.props = {};
    postReply = async () => Response.json({ id: "c1" }, { status: 201 });
    const doc = Object.assign(new FakeNode(9, "#document", null), {
      createElement: (name: string) => new FakeNode(1, name, doc),
      createTextNode: (text: string) => new FakeNode(3, "#text", doc, text),
      getElementById: () => null, activeElement: null, defaultView: null as unknown,
      addEventListener: (name: string, run: (event: unknown) => void) => { listeners.set(name, (listeners.get(name) ?? new Set()).add(run)); },
      removeEventListener: (name: string, run: (event: unknown) => void) => { listeners.get(name)?.delete(run); },
    });
    container = new FakeNode(1, "div", doc);
    const sessionStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    };
    const win = {
      document: doc, sessionStorage, location: { origin: "https://docgen.example.test", pathname: "/contracts/new", search: "" },
      confirm: () => true, addEventListener() {}, removeEventListener() {}, HTMLIFrameElement: class {}, event: undefined,
    };
    doc.defaultView = win;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("Element", FakeNode);
    vi.stubGlobal("requestAnimationFrame", () => 0);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (input === "/api/billing/status") return Response.json({ plan: "FREE", quotaExceeded: false });
      if (input !== "/api/contracts") return Response.json(linkReply);
      posts.push(JSON.parse(String(init?.body)));
      return postReply();
    });
  });
  const close = async () => { await act(async () => root?.unmount()); root = null; };
  afterEach(async () => { await close(); vi.unstubAllGlobals(); });

  const open = async (time: string) => {
    const loaded = await loadAt(time);
    root = createRoot(container as unknown as Element);
    await act(async () => root!.render(createElement(loaded.Page)));
    return loaded;
  };
  const call = (name: string, prop: string, ...args: unknown[]) =>
    act(async () => (page.props[name][prop] as (...values: unknown[]) => void)(...args));
  const click = async (label: string) => {
    const button = container.find((node) => node.nodeName === "BUTTON" && node.text === label)!;
    const key = Object.keys(button).find((name) => name.startsWith("__reactProps$"))!;
    await act(async () => { void (button as unknown as Record<string, { onClick: () => unknown }>)[key].onClick(); });
  };
  const fire = (name: string, event: unknown = {}) => act(async () => { for (const run of [...(listeners.get(name) ?? [])]) run(event); });
  const dateIn = (name: string) => ((page.props[name] as Props).values as Values).sign_date;
  const fill = async (values: Values) => { for (const [id, value] of Object.entries(values)) await call("ContractFormFields", "onChange", id, value); };
  const sign = async () => {
    await click(zh.nextSign);
    await call("SignaturePad", "onChange", "data:image/png;base64,QUFB");
  };
  /** 跨過午夜後送出：預覽、送出的內容都要是新的日期。 */
  const expectJan1 = async () => {
    at(AFTER);
    await sign();
    await click(zh.submit);
    expect(posts.at(-1)!.values.sign_date).toBe(JAN_1);
    expect(dateIn("ContractComplete")).toBe(JAN_1);
  };

  it("台灣時間 2026-12-31 23:50 載入範本，2027-01-01 00:10 取用，簽約日是「中華民國 116 年 1 月 1 日」", async () => {
    await open(BEFORE);
    await call("ContractTemplatePicker", "onSelect", "nda");
    await click(zh.nextDetails);
    await fill(PURPOSE);
    expect(dateIn("ContractPreview")).toBe(DEC_31);
    await expectJan1();
  });

  it("送出那一刻重新算：畫面還沒更新、送出失敗重試，都用當下的日期；完成頁之後不再變", async () => {
    await open(BEFORE);
    await call("ContractTemplatePicker", "onSelect", "nda");
    await click(zh.nextDetails);
    await fill(PURPOSE);
    await sign();
    postReply = async () => Response.json({ error: "x" }, { status: 500 });
    await click(zh.submit);
    at(AFTER);
    expect(dateIn("ContractPreview")).toBe(DEC_31);
    postReply = async () => Response.json({ id: "c1" }, { status: 201 });
    await click(zh.submit);
    expect(posts.map((post) => post.values.sign_date)).toEqual([DEC_31, JAN_1]);
    at("2027-01-02T00:10:00+08:00");
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(dateIn("ContractComplete")).toBe(JAN_1);
  });

  it.each([
    ["每分鐘檢查", () => act(async () => { vi.advanceTimersByTime(60_000); })],
    ["頁面重新看得到", () => fire("visibilitychange")],
  ])("沒有打字，%s：預覽與風險檢查換日期，暫存不多存；離開後清掉", async (_name, check) => {
    await open(BEFORE);
    await click(zh.nextDetails);
    await fill(NAMES);
    const sameDay = page.props.ContractPreview.values;
    await check();
    expect(page.props.ContractPreview.values).toBe(sameDay);
    at(AFTER);
    await check();
    expect(dateIn("ContractPreview")).toBe(JAN_1);
    expect(dateIn("RiskCheckPanel")).toBe(JAN_1);
    await fill({ party_a_name: "趙改名" });
    expect(store.get(KEY)).toContain("趙改名");
    expect(store.get(KEY)).not.toContain("sign_date");
    await close();
    expect(vi.getTimerCount()).toBe(0);
    expect(listeners.get("visibilitychange")?.size).toBe(0);
  });

  it("建立完再開一份", async () => {
    await open(BEFORE);
    await call("ContractTemplatePicker", "onSelect", "nda");
    await click(zh.nextDetails);
    await fill(PURPOSE);
    await sign();
    await click(zh.submit);
    expect(posts[0].values.sign_date).toBe(DEC_31);
    at(AFTER);
    const link = { origin: "https://docgen.example.test", pathname: "/contracts/new", search: "", getAttribute: () => "/contracts/new" };
    await fire("click", { button: 0, target: Object.assign(new FakeNode(1, "a", null), { closest: () => link }) });
    expect(dateIn("ContractPreview")).toBe(JAN_1);
    await call("ContractTemplatePicker", "onSelect", "nda");
    await click(zh.nextDetails);
    await fill(PURPOSE);
    await expectJan1();
    expect(posts).toHaveLength(2);
  });

  it("AI 填寫帶入", async () => {
    await open(BEFORE);
    at(AFTER);
    await call("AiContractBox", "onDraft", { templateId: "nda", values: PURPOSE, missing: [] });
    expect(dateIn("ContractPreview")).toBe(JAN_1);
    await expectJan1();
  });

  it.each([
    ["LINE 草稿連結", "draft=d1&t=k1", "nda", PURPOSE],
    ["催款通知帶入", "fromMilestone=m1", "dunning", {
      ...NAMES, party_a_address: "虛構市測試路 1 號", party_b_address: "虛構市測試路 2 號", amount_owed: "5000", original_contract: "虛構合約", due_date: "2026/12/01", bank_account: "000-0000",
    }],
  ])("%s", async (_name, search, templateId, values) => {
    page.search = search;
    linkReply = { templateId, values };
    const { getTemplate } = await open(BEFORE);
    expect((page.props.ContractPreview.template as { id: string }).id).toBe(templateId);
    const missing = getTemplate(templateId)!.fields.filter((field) => field.required && !(page.props.ContractFormFields.values as Values)[field.id]);
    await fill(Object.fromEntries(missing.map((field) => [field.id, "1"])));
    await expectJan1();
  });

  it("重新整理還原", async () => {
    await open(BEFORE);
    await call("ContractTemplatePicker", "onSelect", "nda");
    await click(zh.nextDetails);
    await fill(PURPOSE);
    await close();
    await open(AFTER);
    expect(page.props.ContractFormFields.values).toMatchObject(PURPOSE);
    expect(dateIn("ContractPreview")).toBe(JAN_1);
    await expectJan1();
  });

  it("伺服器先畫的內容不含日期，不會留下伺服器的那一天", async () => {
    const { Page } = await loadAt(BEFORE);
    at(AFTER);
    renderToString(createElement(Page));
    expect(dateIn("ContractPreview")).toMatch(/^中華民國\D+年\D+月\D+日$/);
  });
});
