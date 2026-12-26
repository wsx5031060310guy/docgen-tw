// 建立者（sender）是甲方還是乙方。只存在合約 values 的 creator_party，值只有 "b" 或不存在；
// 不存在就是甲方，所以舊合約的結果不變。資料庫與 API 的 sender／recipient 意義不變，
// 只有「要顯示成甲方或乙方」的地方用這裡的函式換邊。
import { getTemplate, type Values } from "@/lib/templates";

export type Party = "a" | "b";

const KEY = "creator_party";

type MaybeValues = Record<string, unknown> | null | undefined;

/** 建立者是哪一方；單方文件一律是甲方。 */
export function creatorPartyOf(values: MaybeValues, singleParty = false): Party {
  return !singleParty && values?.[KEY] === "b" ? "b" : "a";
}

/** 把建立者／簽署者的一組資料換成甲方／乙方。 */
export function byParty<T>(creator: Party, sender: T, recipient: T): { a: T; b: T } {
  return creator === "b" ? { a: recipient, b: sender } : { a: sender, b: recipient };
}

/** 回傳一份建立者固定為 party 的 values；甲方不存欄位。 */
export function withCreatorParty(values: Values, party: Party): Values {
  const next = { ...values };
  delete next[KEY];
  if (party === "b") next[KEY] = "b";
  return next;
}

/** 建立 API 用：檢查並整理 creator_party；不是 "a"／"b" 時回 null。 */
export function normalizeCreatorParty(templateId: string, values: Values): Values | null {
  const raw: unknown = values[KEY];
  if (raw === undefined) return values;
  if (raw !== "a" && raw !== "b") return null;
  return withCreatorParty(values, creatorPartyOf(values, getTemplate(templateId)?.singleParty));
}
