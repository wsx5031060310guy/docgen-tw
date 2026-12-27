// 建立合約表單的暫存：只放在這個分頁的 sessionStorage，關掉分頁就清除（內容有證號、地址、薪資）。
// 簽名、簽署連結、合約編號、草稿連結的識別碼一律不存。
import { todayMinguo } from "@/lib/numberToChinese";
import { TEMPLATES, getTemplate, type Template, type Values } from "@/lib/templates";

const STORAGE_KEY = "docgen:contract-form";

/** 換到沒填過的範本時帶過去的欄位；金額、期間、內容不帶，避免把報酬當成借款。 */
const PARTY_FIELDS = ["a", "b"].flatMap((party) => ["name", "id", "address"].map((field) => `party_${party}_${field}`));

/** 一個範本填過的內容。values 只有跟預設值不同的欄位。 */
export type FormEntry = {
  values: Values;
  /** 只有從別的範本帶來的雙方資料，使用者還沒在這個範本填過東西。 */
  carried?: true;
  /** 內容來自哪個預填連結（指紋，不是識別碼）。 */
  link?: string;
};
type Entries = Record<string, FormEntry>;

export type FormState = {
  templateId: string;
  values: Values;
  carried: boolean;
  link: string;
  /** 其他範本填過的內容；目前這個範本以 values 為準。 */
  entries: Entries;
};

export type SavedForm = { state: FormState; step: number; source: string };

/** 網址要求了什麼。source 用來認出「同一個網址」。 */
export type FormUrl = { templateId: string | null; link: string; source: string };

const templateOf = (id: string): Template => getTemplate(id) ?? TEMPLATES[0];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** 只留下這個範本現在還認得、而且跟預設值不同的欄位。 */
function filledValues(template: Template, raw: unknown): Values {
  if (!isRecord(raw)) return {};
  const filled: Values = {};
  const keep = (id: string, valid: (value: string) => boolean = () => true) => {
    const value = Object.hasOwn(raw, id) ? raw[id] : undefined;
    if (typeof value === "string" && value !== (template.defaults[id] ?? "") && valid(value)) filled[id] = value;
  };
  for (const field of template.fields) {
    keep(field.id, (value) => !field.options || field.options.some((option) => option.value === value));
  }
  // 不在表單上、但使用者能改到的兩項：簽約日與「我是乙方」。
  keep("sign_date", (value) => value.trim() !== "");
  if (!template.singleParty) keep("creator_party", (value) => value === "b");
  return filled;
}

/** 預設值打底再蓋上填過的內容，不在表單上的記號與今天的簽約日因此都在。 */
const fullValues = (template: Template, raw: unknown): Values => ({ ...template.defaults, ...filledValues(template, raw) });

/**
 * 範本預設的簽約日是載入程式那天，頁面開過午夜就過期。預覽、風險檢查、送出前用這個換成 now 的台灣日期；
 * 跟預設不同的照原樣。結果不可以寫回表單，否則會被當成使用者改過的簽約日存進分頁。
 */
export function withCurrentSignDate(template: Template, values: Values, now: Date): Values {
  const signDate = values.sign_date;
  if (signDate?.trim() && signDate !== template.defaults.sign_date) return values;
  return { ...values, sign_date: todayMinguo(now) };
}

export function newForm(templateId: string, entries: Entries = {}): FormState {
  const template = templateOf(templateId);
  return { templateId: template.id, values: { ...template.defaults }, carried: false, link: "", entries };
}

/** 把目前範本收進 entries；沒填東西就不留。 */
function collect(state: FormState, keepCarried: boolean): Entries {
  const entries = { ...state.entries };
  delete entries[state.templateId];
  const values = filledValues(templateOf(state.templateId), state.values);
  const empty = Object.keys(values).length === 0 && !state.link;
  if (empty || (state.carried && !keepCarried)) return entries;
  entries[state.templateId] = {
    values,
    ...(state.carried ? { carried: true as const } : {}),
    ...(state.link ? { link: state.link } : {}),
  };
  return entries;
}

/** 換範本：填過的完整回來；沒填過的只帶雙方姓名、證號、地址。 */
export function selectTemplate(state: FormState, templateId: string): FormState {
  const template = templateOf(templateId);
  if (template.id === state.templateId) return state;
  const entries = collect(state, false);
  const next = newForm(template.id, entries);
  const entry = entries[template.id];
  if (entry) {
    return { ...next, values: fullValues(template, entry.values), carried: Boolean(entry.carried), link: entry.link ?? "" };
  }
  for (const id of PARTY_FIELDS) {
    const value = state.values[id];
    if (value?.trim() && template.fields.some((field) => field.id === id)) {
      next.values[id] = value;
      next.carried = true;
    }
  }
  return next;
}

/** 連結或 AI 帶入的內容；typed 是等回應時使用者已經在這個範本打的字，不可以被晚到的回應蓋掉。 */
export function applyPrefill(state: FormState, templateId: string, values: Values, link = "", typed: Values = {}): FormState {
  const template = templateOf(templateId);
  // 草稿連結的內容被 AI 重寫後仍是同一份草稿，送出時要算在草稿擁有者名下。
  const previousLink = template.id === state.templateId ? state.link : state.entries[template.id]?.link;
  return {
    ...newForm(template.id, collect(state, false)),
    values: { ...template.defaults, ...values, ...typed },
    link: link || previousLink || "",
  };
}

/** 32 位元指紋：只用來認出同一個連結，推不回原本的識別碼。 */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function readFormUrl(params: { get: (name: string) => string | null }): FormUrl {
  const templateId = getTemplate(params.get("tpl") ?? "")?.id ?? null;
  const draft = params.get("draft");
  const milestone = params.get("fromMilestone");
  const link = draft && params.get("t")
    ? fingerprint(`draft:${draft}`)
    : milestone ? fingerprint(`milestone:${milestone}`) : "";
  return { templateId, link, source: link || (templateId ? `tpl:${templateId}` : "") };
}

export function serializeForm({ state, step, source }: SavedForm): string {
  return JSON.stringify({
    templateId: state.templateId,
    // 簽名不存，所以簽名步驟回到填寫資訊。
    step: step >= 2 ? 2 : 1,
    source,
    entries: collect(state, true),
  });
}

/** 讀不懂就回 null；已經不存在的範本或欄位略過。 */
export function parseForm(raw: string | null): SavedForm | null {
  let data: unknown;
  try {
    data = JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
  if (!isRecord(data) || typeof data.templateId !== "string") return null;
  const stored = isRecord(data.entries) ? data.entries : {};
  const entries: Entries = {};
  for (const template of TEMPLATES) {
    const entry = Object.hasOwn(stored, template.id) ? stored[template.id] : null;
    if (!isRecord(entry)) continue;
    const values = filledValues(template, entry.values);
    const link = typeof entry.link === "string" ? entry.link : "";
    if (Object.keys(values).length === 0 && !link) continue;
    entries[template.id] = { values, ...(entry.carried === true ? { carried: true as const } : {}), ...(link ? { link } : {}) };
  }
  const template = getTemplate(data.templateId);
  if (!template) return { state: newForm(TEMPLATES[0].id, entries), step: 1, source: "" };
  const { [template.id]: current, ...others } = entries;
  return {
    state: {
      templateId: template.id,
      values: fullValues(template, current?.values),
      carried: Boolean(current?.carried),
      link: current?.link ?? "",
      entries: others,
    },
    step: data.step === 2 ? 2 : 1,
    source: typeof data.source === "string" ? data.source : "",
  };
}

/** 這個連結帶入的內容還在表單裡（可能在別的範本底下）。 */
export function hasLink(state: FormState, link: string): boolean {
  return Boolean(link) && (state.link === link || Object.values(state.entries).some((entry) => entry.link === link));
}

/**
 * 開頁時決定顯示什麼：同一個網址照存檔還原；網址指定了別的內容就以網址為準。
 * needsPrefill 表示這個連結的內容還沒帶入過，要去拿。
 */
export function openForm(raw: string | null, url: FormUrl): SavedForm & { restored: boolean; needsPrefill: boolean } {
  const saved = parseForm(raw);
  if (!saved) {
    return { state: newForm(url.templateId ?? TEMPLATES[0].id), step: 1, source: url.link ? "" : url.source, restored: false, needsPrefill: Boolean(url.link) };
  }
  const restored = Object.keys(collect(saved.state, true)).length > 0;
  if (url.link && saved.source !== url.source) {
    if (!hasLink(saved.state, url.link)) return { ...saved, restored, needsPrefill: true };
    const linkedId = Object.keys(saved.state.entries).find((id) => saved.state.entries[id].link === url.link);
    const state = linkedId ? selectTemplate(saved.state, linkedId) : saved.state;
    return { state, step: 2, source: url.source, restored, needsPrefill: false };
  }
  if (url.templateId && saved.source !== url.source && saved.state.templateId !== url.templateId) {
    return { state: selectTemplate(saved.state, url.templateId), step: 1, source: url.source, restored, needsPrefill: false };
  }
  return { ...saved, source: url.source, restored, needsPrefill: false };
}

type TabStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
// 連讀取 window.sessionStorage 都可能丟錯，所以一律在 try 裡才取用。
const tabStorage = (): TabStorage => window.sessionStorage;

export function readSavedForm(storage: () => TabStorage = tabStorage): string | null {
  try {
    return storage().getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearSavedForm(storage: () => TabStorage = tabStorage): void {
  try {
    storage().removeItem(STORAGE_KEY);
  } catch {
    // 不能存就沒有東西要清。
  }
}

/** 回傳現在能不能記住。存不下時把舊的一份也拿掉，免得重新整理後冒出過期內容。 */
export function saveForm(form: SavedForm, storage: () => TabStorage = tabStorage): boolean {
  try {
    storage().setItem(STORAGE_KEY, serializeForm(form));
    return true;
  } catch {
    clearSavedForm(storage);
    return false;
  }
}
