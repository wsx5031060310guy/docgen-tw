// 建立合約時填的內容只留在這個分頁。人名、證號、地址都是虛構的。
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyPrefill, clearSavedForm, hasLink, newForm, openForm, parseForm, readFormUrl, readSavedForm, saveForm, selectTemplate, serializeForm,
  type FormState,
} from "@/lib/contract-form-draft";
import { contractNewStrings } from "@/lib/i18n/pages/contract-new";
import { TEMPLATES, getTemplate, type Values } from "@/lib/templates";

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
