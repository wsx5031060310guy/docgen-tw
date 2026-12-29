// 建立合約時填的內容只留在這個分頁。人名、證號、地址都是虛構的。
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NewContractPage from "@/app/contracts/new/page";
import {
  applyPrefill, clearSavedForm, hasLink, newForm, openForm, parseForm, readFormUrl, readSavedForm, saveForm, selectTemplate, serializeForm,
  type FormState,
} from "@/lib/contract-form-draft";
import { contractNewStrings } from "@/lib/i18n/pages/contract-new";
import { TEMPLATES, getTemplate, type Values } from "@/lib/templates";

// 頁面流程測試用：子元件換成空的，只留下頁面交給它們的 props。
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

const LENDER = "王測試";
const BORROWER = "李虛構";
const LOAN = { party_a_name: LENDER, party_b_name: BORROWER, amount: "300000", term_months: "24" };

const type = (state: FormState, values: Values): FormState => ({ ...state, carried: false, values: { ...state.values, ...values } });
const filled = (templateId: string, values: Values) => type(newForm(templateId), values);
const url = (search = "") => readFormUrl(new URLSearchParams(search));
const save = (state: FormState, step = 2, source = "") => serializeForm({ state, step, source });
const defaultsOf = (id: string) => getTemplate(id)!.defaults;

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe("換範本", () => {
  it("借貸填好 → 換保密協議 → 換回借貸，甲方與金額都還在", () => {
    const back = selectTemplate(selectTemplate(filled("loan", LOAN), "nda"), "loan");
    expect(back.values).toEqual({ ...defaultsOf("loan"), ...LOAN });
  });

  it("換到沒填過的範本只帶雙方姓名，金額與期間是新範本的預設值", () => {
    expect(selectTemplate(filled("loan", LOAN), "nda").values)
      .toEqual({ ...defaultsOf("nda"), party_a_name: LENDER, party_b_name: BORROWER });
    // 兩邊都有 amount，也不可以把報酬當成借款。
    expect(selectTemplate(filled("freelance", { party_a_name: LENDER, amount: "120000" }), "loan").values)
      .toEqual({ ...defaultsOf("loan"), party_a_name: LENDER });
  });

  it("證號與地址只帶到有同名欄位的範本", () => {
    const nda = filled("nda", { party_a_name: LENDER, party_a_id: "A100000001", party_b_id: "00000000" });
    expect(selectTemplate(nda, "freelance").values).toMatchObject({ party_a_id: "A100000001", party_b_id: "00000000" });
    expect(selectTemplate(nda, "loan").values).not.toHaveProperty("party_a_id");
    const dunning = filled("dunning", { party_a_address: "虛構市測試路 1 號", party_b_address: "虛構市測試路 2 號" });
    expect(selectTemplate(dunning, "cert-mail").values).toMatchObject({ party_a_address: "虛構市測試路 1 號", party_b_address: "虛構市測試路 2 號" });
  });

  it("只帶過去、沒動過的範本，下次換來時用最新的姓名；動過的保留自己的", () => {
    const loan = selectTemplate(selectTemplate(filled("loan", LOAN), "nda"), "loan");
    const renamed = type(loan, { party_a_name: "趙改名" });
    expect(selectTemplate(renamed, "nda").values.party_a_name).toBe("趙改名");

    const nda = type(selectTemplate(filled("loan", LOAN), "nda"), { purpose: "測試合作" });
    const again = selectTemplate(type(selectTemplate(nda, "loan"), { party_a_name: "趙改名" }), "nda");
    expect(again.values).toMatchObject({ party_a_name: LENDER, purpose: "測試合作" });
  });

  it("清空的預設值也算改過，不會自己跑回來", () => {
    const loan = filled("loan", { ...LOAN, repay_day: "" });
    expect(selectTemplate(selectTemplate(loan, "sale"), "loan").values.repay_day).toBe("");
    expect(parseForm(save(loan))!.state.values.repay_day).toBe("");
  });
});

describe("存檔與還原", () => {
  it("重新整理回到原本的範本與步驟，其他範本的內容也在", () => {
    const nda = type(selectTemplate(filled("loan", LOAN), "nda"), { purpose: "測試合作" });
    const opened = openForm(save(nda), url());
    expect(opened).toMatchObject({ step: 2, restored: true, needsPrefill: false });
    expect(opened.state.templateId).toBe("nda");
    expect(opened.state.values).toEqual(nda.values);
    expect(selectTemplate(opened.state, "loan").values).toMatchObject(LOAN);
  });

  it("簽名步驟回到填寫資訊；我是乙方要記得，單方文件不記", () => {
    const state = filled("freelance", { party_b_name: BORROWER, creator_party: "b" });
    expect(openForm(save(state, 3), url())).toMatchObject({ step: 2, state: { values: { creator_party: "b" } } });
    expect(save(filled("dunning", { creator_party: "b" }))).not.toContain("creator_party");
  });

  it("不含簽名、簽署連結、合約編號與草稿識別碼", () => {
    const link = url("draft=draft-secret-id&t=draft-secret-token");
    const state = applyPrefill(newForm("freelance"), "loan", {
      ...LOAN, partyASignature: "data:image/png;base64,QUFB", recipientSignUrl: "https://docgen.example/sign", contractId: "contract-secret", signingToken: "sign-secret",
    }, link.link);
    const raw = serializeForm({ state, step: 3, source: link.source });
    for (const secret of ["data:image", "https://", "secret", "ignature", "contractId"]) expect(raw).not.toContain(secret);
    expect(parseForm(raw)!.state.values).toMatchObject(LOAN);
    expect(url("fromMilestone=milestone-secret").source).not.toContain("secret");
  });

  it("程式只用分頁儲存", () => {
    for (const file of ["lib/contract-form-draft.ts", "app/contracts/new/page.tsx"]) {
      expect(readFileSync(file, "utf8")).not.toContain("localStorage");
    }
  });

  it.each(TEMPLATES.map((template) => template.id))("%s 還原後預設值裡的記號都在", (id) => {
    const restored = parseForm(save(filled(id, { party_a_name: LENDER })))!.state.values;
    expect(restored).toEqual({ ...defaultsOf(id), party_a_name: LENDER });
    expect(restored.omit_blank).toBe(defaultsOf(id).omit_blank);
  });

  it.each([
    ["沒有存檔", null], ["空字串", ""], ["壞掉的 JSON", "{\"templateId\":"], ["null", "null"], ["陣列", "[]"], ["數字", "3"],
    ["不存在的範本", JSON.stringify({ templateId: "gone", step: 2, entries: { gone: { values: { party_a_name: "x" } } } })],
    ["原型上的名字", "{\"templateId\":\"__proto__\",\"entries\":{\"__proto__\":{\"values\":{}},\"constructor\":1}}"],
  ])("%s：回到預設值", (_name, raw) => {
    const opened = openForm(raw, url());
    expect(opened).toMatchObject({ step: 1, restored: false, needsPrefill: false });
    expect(opened.state).toMatchObject({ templateId: TEMPLATES[0].id, values: TEMPLATES[0].defaults, entries: {} });
  });

  it("多餘的欄位、型別不對、已經沒有的選項都略過", () => {
    const raw = JSON.stringify({
      templateId: "freelance", step: 9, source: 5,
      entries: {
        freelance: { values: { gone: "x", omit_blank: "0", party_a_name: 7, party_b_name: null, ip_owner: "nobody", creator_party: "c", sign_date: " " } },
        nda: null, gone: { values: { a: "b" } },
      },
    });
    const opened = openForm(raw, url());
    expect(opened).toMatchObject({ step: 1, restored: false });
    expect(opened.state).toMatchObject({ values: defaultsOf("freelance"), entries: {} });
    expect(opened.state.values).not.toHaveProperty("gone");
  });
});

describe("簽約日", () => {
  afterEach(() => { vi.useRealTimers(); vi.resetModules(); });
  // 預設的今天在載入範本時就決定，所以換一天要重新載入模組，等於重新整理。
  const loadOn = async (date: string) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(date));
    vi.resetModules();
    return import("@/lib/contract-form-draft");
  };
  const reopenNextDay = async (values: Values) => {
    const first = await loadOn("2026-12-26T12:00:00+08:00");
    const start = first.newForm("loan");
    const raw = first.serializeForm({ state: { ...start, values: { ...start.values, ...values } }, step: 2, source: "" });
    return (await loadOn("2026-12-27T12:00:00+08:00")).parseForm(raw)!.state.values;
  };

  it("沒改過時還原成今天", async () => {
    expect(await reopenNextDay(LOAN)).toMatchObject({ ...LOAN, sign_date: "中華民國 115 年 12 月 27 日" });
  });
  it("改過的保留", async () => {
    expect((await reopenNextDay({ sign_date: "中華民國 115 年 11 月 1 日" })).sign_date).toBe("中華民國 115 年 11 月 1 日");
  });
});

describe("網址優先", () => {
  const LINK = "draft=d1&t=k1";

  it("指定別的範本時以網址為準；之後改過的，同一個網址重新整理都還在", () => {
    const opened = openForm(save(filled("loan", LOAN)), url("tpl=nda"));
    expect(opened).toMatchObject({ step: 1, state: { templateId: "nda" } });
    expect(opened.state.values).toMatchObject({ term_years: "3", purpose: "" });
    const edited = type(selectTemplate(opened.state, "sale"), { price: "500" });
    expect(openForm(save(edited, 2, opened.source), url("tpl=nda"))).toMatchObject({ step: 2, state: { templateId: "sale", values: { price: "500" } } });
  });

  it("網址的範本跟存檔相同，或網址寫了不存在的範本，都照存檔", () => {
    for (const search of ["tpl=loan", "tpl=gone", ""]) {
      expect(openForm(save(filled("loan", LOAN)), url(search))).toMatchObject({ step: 2, state: { templateId: "loan", values: LOAN } });
    }
  });

  it.each([LINK, "fromMilestone=m1"])("%s 第一次要帶入並蓋過舊內容，之後不再重帶", (search) => {
    const target = url(search);
    const opened = openForm(save(filled("dunning", { amount_owed: "1", grace_days: "3" })), target);
    expect(opened.needsPrefill).toBe(true);
    // 還沒帶入成功就重新整理，仍要再拿一次。
    expect(openForm(serializeForm(opened), target).needsPrefill).toBe(true);
    const applied = applyPrefill(opened.state, "dunning", { party_a_name: LENDER, amount_owed: "5000" }, target.link);
    expect(applied.values).toEqual({ ...defaultsOf("dunning"), party_a_name: LENDER, amount_owed: "5000" });

    const edited = save(type(applied, { amount_owed: "4000" }), 2, target.source);
    const again = openForm(edited, target);
    expect(again).toMatchObject({ needsPrefill: false, step: 2, state: { values: { amount_owed: "4000" } } });
    expect(hasLink(again.state, target.link)).toBe(true);

    // 去別的網址填了別的範本，再回到這個連結：帶回改過的那份。
    const elsewhere = type(selectTemplate(openForm(edited, url()).state, "loan"), LOAN);
    expect(openForm(save(elsewhere), target)).toMatchObject({ needsPrefill: false, step: 2, state: { templateId: "dunning", values: { amount_owed: "4000" } } });
  });

  it("不同的連結各自帶入；連結不完整時不算", () => {
    const first = applyPrefill(newForm("loan"), "loan", LOAN, url(LINK).link);
    expect(openForm(save(first, 2, url(LINK).source), url("draft=d2&t=k2")).needsPrefill).toBe(true);
    expect(openForm(null, url("draft=d1")).needsPrefill).toBe(false);
  });

  it("晚到的連結內容不會蓋掉等待時打的字，別的範本也不受影響", () => {
    const state = applyPrefill(filled("sale", { price: "88" }), "loan", LOAN, "x", { party_b_name: "孫手打" });
    expect(state.values).toMatchObject({ party_a_name: LENDER, party_b_name: "孫手打" });
    expect(selectTemplate(state, "sale").values.price).toBe("88");
  });

  it("AI 帶入的內容跟自己填的一樣會留下", () => {
    const ai = applyPrefill(newForm("freelance"), "loan", LOAN);
    expect(selectTemplate(selectTemplate(ai, "nda"), "loan").values).toMatchObject(LOAN);
    expect(openForm(save(ai), url()).state.values).toMatchObject(LOAN);
  });
});

describe("瀏覽器儲存", () => {
  const form = { state: filled("loan", LOAN), step: 2, source: "" };

  it("寫入、讀回、清掉後是空白", () => {
    const storage = fakeStorage();
    expect(saveForm(form, () => storage)).toBe(true);
    expect(openForm(readSavedForm(() => storage), url()).state.values).toMatchObject(LOAN);
    clearSavedForm(() => storage);
    expect(storage.data.size).toBe(0);
    expect(openForm(readSavedForm(() => storage), url())).toMatchObject({ step: 1, restored: false, state: { values: TEMPLATES[0].defaults } });
  });

  it("儲存會丟錯時不丟錯，並回報不能記住", () => {
    const denied = () => { throw new DOMException("denied", "SecurityError"); };
    const broken = () => ({ getItem: denied, setItem: denied, removeItem: denied });
    for (const storage of [denied, broken]) {
      expect(readSavedForm(storage)).toBeNull();
      expect(saveForm(form, storage)).toBe(false);
      expect(() => clearSavedForm(storage)).not.toThrow();
    }
    // 沒有 window 的環境也一樣。
    expect(readSavedForm()).toBeNull();
    expect(saveForm(form)).toBe(false);
  });

  it("空間不足時不留下過期的舊內容", () => {
    const storage = fakeStorage();
    saveForm(form, () => storage);
    storage.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
    expect(saveForm(form, () => storage)).toBe(false);
    expect(storage.data.size).toBe(0);
  });
});

it("說明文字：能記住時寫只留在分頁、關掉清除；不能記住時不承諾", () => {
  const { "zh-Hant": zh, en } = contractNewStrings;
  expect(zh.draftStatusTab).toMatch(/只留在這個分頁.*關掉就清除/);
  expect(en.draftStatusTab).toMatch(/this tab only.*close/);
  expect(zh.draftStatus).toBe("草稿僅保留於目前頁面");
  expect(en.draftStatus).toBe("Your draft is kept only on this page");
});

/** 專案沒有 DOM 套件；這裡只做 React 掛載頁面需要的最小節點。 */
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

describe("頁面流程", () => {
  const DRAFT = "draft=d1&t=k1";
  const zh = contractNewStrings["zh-Hant"];
  let storage: ReturnType<typeof fakeStorage>;
  let container: FakeNode;
  let root: Root;
  let posts: Record<string, unknown>[];
  let answerDraft: (result: Response | Error) => Promise<void>;
  let postResult: () => Promise<Response>;

  beforeEach(() => {
    storage = fakeStorage();
    posts = [];
    page.props = {};
    const doc = Object.assign(new FakeNode(9, "#document", null), {
      createElement: (name: string) => new FakeNode(1, name, doc),
      createTextNode: (text: string) => new FakeNode(3, "#text", doc, text),
      getElementById: () => null, activeElement: null, defaultView: null as unknown,
    });
    container = new FakeNode(1, "div", doc);
    const win = { document: doc, sessionStorage: storage, confirm: () => true, addEventListener() {}, removeEventListener() {}, HTMLIFrameElement: class {}, event: undefined };
    doc.defaultView = win;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("requestAnimationFrame", () => 0);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    postResult = async () => Response.json({ id: "c1" }, { status: 201 });
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
      if (input === "/api/contracts") { posts.push(JSON.parse(String(init?.body))); return postResult(); }
      if (input === "/api/billing/status") return Promise.resolve(Response.json({ plan: "FREE", quotaExceeded: false }));
      return new Promise<Response>((resolve, reject) => {
        answerDraft = async (result) => { await act(async () => { if (result instanceof Error) reject(result); else resolve(result); }); };
      });
    });
  });
  afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });

  const open = async (state: FormState, step: number, search = "") => {
    page.search = search;
    storage.setItem("docgen:contract-form", save(state, step, url(search).source));
    root = createRoot(container as unknown as Element);
    await act(async () => root.render(createElement(NewContractPage)));
  };
  const click = async (label: string) => {
    const button = container.find((node) => node.nodeName === "BUTTON" && node.text === label)!;
    const key = Object.keys(button).find((name) => name.startsWith("__reactProps$"))!;
    // 不等 onClick 的 promise，才能測送出途中的狀況。
    await act(async () => { void (button as unknown as Record<string, { onClick: () => unknown }>)[key].onClick(); });
  };
  const linked = () => applyPrefill(newForm("nda"), "nda", { ...defaultsOf("nda"), party_a_name: LENDER, party_b_name: BORROWER, purpose: "測試合作" }, url(DRAFT).link);
  const signAndSubmit = async () => {
    await click(zh.nextSign);
    await act(async () => (page.props.SignaturePad.onChange as (value: string) => void)("data:image/png;base64,QUFB"));
    await click(zh.submit);
  };
  const draftOk = () => Response.json({ templateId: "nda", values: {} });

  it("失敗重試與重整沿用編號，改內容或超過十分鐘換編號", async () => {
    postResult = async () => Response.json({ error: "offline" }, { status: 500 });
    await open(linked(), 2, DRAFT);
    await signAndSubmit();
    const first = posts[0].submissionId;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    await click(zh.submit);
    expect(posts[1].submissionId).toBe(first);

    const saved = parseForm(storage.getItem("docgen:contract-form"))!;
    await act(async () => root.unmount());
    await open(saved.state, 2, DRAFT);
    await signAndSubmit();
    expect(posts[2].submissionId).toBe(first);

    await click(zh.previous);
    await act(async () => (page.props.ContractFormFields.onChange as (id: string, value: string) => void)("purpose", "測試合作！"));
    await click(zh.nextSign);
    await click(zh.submit);
    expect(posts[3].submissionId).not.toBe(first);

    const later = Date.now() + 600_001;
    const clock = vi.spyOn(Date, "now").mockReturnValue(later);
    try {
      await click(zh.submit);
      expect(posts[4].submissionId).not.toBe(posts[3].submissionId);
    } finally { clock.mockRestore(); }
  });

  it("完成後按再建立一份清掉本分頁編號", async () => {
    await open(linked(), 2, DRAFT);
    await signAndSubmit();
    expect(storage.getItem("docgen:contract-submission")).not.toBeNull();
    await act(async () => (page.props.ContractComplete.onCreateAnother as () => void)());
    expect(storage.getItem("docgen:contract-submission")).toBeNull();
  });

  it("取回舊合約時完成頁使用原本存下的簽名", async () => {
    postResult = async () => Response.json({ id: "old", alreadyCreated: true, senderSignatureUrl: "/original-signature.png" });
    await open(linked(), 2, DRAFT);
    await signAndSubmit();
    expect(page.props.ContractComplete).toMatchObject({ contractId: "old", alreadyCreated: true, sigA: "/original-signature.png" });
  });

  it("還原草稿後確認還沒回來就送出，仍附上草稿識別碼", async () => {
    await open(linked(), 2, DRAFT);
    await signAndSubmit();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ draftId: "d1", draftToken: "k1" });
  });

  it("送出途中才回來的「已使用」不會讓重試少掉識別碼", async () => {
    let finish!: (response: Response) => void;
    postResult = () => new Promise((resolve) => { finish = resolve; });
    await open(linked(), 2, DRAFT);
    await signAndSubmit();
    await answerDraft(new Response("{}", { status: 410 }));
    await act(async () => finish(Response.json({ error: "x" }, { status: 500 })));
    await click(zh.submit);
    expect(posts).toHaveLength(2);
    expect(posts[1]).toMatchObject({ draftId: "d1", draftToken: "k1" });
  });

  it.each([
    ["確認可用", draftOk, true], ["連線失敗", () => new Error("offline"), true], ["伺服器錯誤", () => new Response("{}", { status: 500 }), true],
    ["已使用", () => new Response("{}", { status: 410 }), false], ["不存在或過期", () => new Response("{}", { status: 404 }), false],
  ])("還原草稿後%s：送出時是否附上識別碼", async (_name, answer, attached) => {
    await open(linked(), 2, DRAFT);
    await answerDraft(answer());
    await signAndSubmit();
    expect(posts).toHaveLength(1);
    expect("draftId" in posts[0]).toBe(attached);
  });

  it("草稿內容被 AI 重寫、再重新整理，送出時仍附上識別碼", async () => {
    await open(linked(), 1, DRAFT);
    await answerDraft(draftOk());
    const onDraft = page.props.AiContractBox.onDraft as (draft: unknown) => void;
    await act(async () => onDraft({ templateId: "nda", values: { party_a_name: LENDER, party_b_name: BORROWER, purpose: "AI 重寫的目的" }, missing: [] }));
    const saved = parseForm(storage.getItem("docgen:contract-form"))!;
    await act(async () => root.unmount());
    await open(saved.state, 2, DRAFT);
    await answerDraft(draftOk());
    await signAndSubmit();
    expect(posts[0]).toMatchObject({ draftId: "d1", draftToken: "k1" });
  });

  it("清空重填之後，晚到的確認不會再把識別碼加回來", async () => {
    await open(linked(), 2, DRAFT);
    await click(zh.clearForm);
    await answerDraft(draftOk());
    for (const [id, value] of Object.entries({ party_a_name: LENDER, party_b_name: BORROWER, purpose: "另一件事" })) {
      await act(async () => (page.props.ContractFormFields.onChange as (id: string, value: string) => void)(id, value));
    }
    await signAndSubmit();
    expect(posts).toHaveLength(1);
    expect(posts[0]).not.toHaveProperty("draftId");
  });

  it("AI 還在處理時清空重填，晚到的結果只帶入 AI 內容，舊資料不會復活", async () => {
    await open(type(selectTemplate(filled("loan", LOAN), "nda"), { purpose: "舊的合作" }), 1);
    const onDraft = page.props.AiContractBox.onDraft as (draft: unknown) => void;
    await click(zh.clearForm);
    await act(async () => onDraft({ templateId: "freelance", values: { party_b_name: "陳設計" }, missing: [] }));
    expect(page.props.ContractFormFields.values).toEqual({ ...defaultsOf("freelance"), party_b_name: "陳設計" });
    const raw = [...storage.data.values()].join();
    expect(raw).toContain("陳設計");
    for (const old of [LENDER, BORROWER, "300000", "舊的合作"]) expect(raw).not.toContain(old);
  });
});
