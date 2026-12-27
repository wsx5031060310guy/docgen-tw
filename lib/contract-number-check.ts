// 簽名前的數字檢查：頁面與兩個建立合約的 API 共用。
// 只擋「不可能成立」的數字；選填或必填的空白、讀不懂的文字（例如保密期間「永久」）都不在這裡處理。
import { getTemplate } from "./templates";

/**
 * positive：要大於 0　negative：不可以是負數　minMonth：至少 1 個月
 * dayOfMonth：1 到 31 的整數　plainNumber：1e5 這種寫法，要直接填數字
 */
export type NumberErrorCode = "positive" | "negative" | "minMonth" | "dayOfMonth" | "plainNumber";

// 沒列在這裡的數字欄位（押金、違約金、委任報酬、利率、百分比、天數、月數、工時）可以是 0，不可以是負數。
const FIELD_RULES: Record<string, Exclude<NumberErrorCode, "plainNumber" | "negative">> = {
  amount: "positive",
  salary: "positive",
  rent: "positive",
  price: "positive",
  amount_owed: "positive",
  term_years: "positive",
  term_months: "minMonth",
  repay_day: "dayOfMonth",
};

/** 這個欄位超出範圍時會回傳的代碼。 */
export function numberRuleOf(fieldId: string): Exclude<NumberErrorCode, "plainNumber"> {
  return Object.hasOwn(FIELD_RULES, fieldId) ? FIELD_RULES[fieldId] : "negative";
}

const toHalfWidth = (text: string) =>
  text
    .replace(/[！-～]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/﹪/g, "%")
    .replace(/[‐-―−]/g, "-");

const CURRENCY = /^(?:NT\$|NTD|TWD|\$|新[臺台]幣)+/i;
const UNIT = /^[萬億]?(?:元整|元|整|%|個月|月|天|日|年|小時)?$/;

type Reading = { value: number } | "blank" | "plainNumber" | "text";

function readNumber(raw: unknown): Reading {
  if (typeof raw !== "string" && typeof raw !== "number") return "blank";
  const text = toHalfWidth(String(raw)).replace(/[,\s]/g, "");
  if (!text) return "blank";
  // 負號可能寫在幣別前面或後面：-NT$5000、NT$-5000、負5000。
  const [, before, rest] = text.match(/^([-+負]?)(.*)$/)!;
  const [, after, digits] = rest.replace(CURRENCY, "").match(/^([-+負]?)(.*)$/)!;
  if (/^(?:nan|infinity|∞)$/i.test(digits)) return "plainNumber";
  const match = digits.match(/^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?(.*)$/i);
  if (!match) return "text";
  if (match[2]) return "plainNumber";
  if (/[-負]/.test(before + after)) return { value: -Number(match[1]) };
  return UNIT.test(match[3]) ? { value: Number(match[1]) } : "text";
}

function checkField(fieldId: string, raw: unknown): NumberErrorCode | undefined {
  const reading = readNumber(raw);
  if (reading === "blank") return undefined;
  const rule = numberRuleOf(fieldId);
  // 條文是「每月 N 日」，填的字會原樣印進去：只收 1 到 31，不收「1萬」「31%」這種帶單位的。
  if (rule === "dayOfMonth") return /^(?:0?[1-9]|[12]\d|3[01])$/.test(toHalfWidth(String(raw)).trim()) ? undefined : rule;
  if (reading === "plainNumber") return reading;
  if (reading === "text") return undefined;
  const { value } = reading;
  const ok = {
    positive: value > 0,
    negative: value >= 0 && !Object.is(value, -0),
    minMonth: value >= 1,
  }[rule];
  return ok ? undefined : rule;
}

/** 回傳「欄位 id → 錯誤代碼」，順序與表單欄位相同；沒有問題就是空物件。 */
export function checkContractNumbers(
  templateId: string,
  values: Record<string, unknown>,
): Record<string, NumberErrorCode> {
  const errors: Record<string, NumberErrorCode> = {};
  for (const field of getTemplate(templateId)?.fields ?? []) {
    if (field.type !== "number") continue;
    // 到期一次還清的條文不會用到每月還款日。
    if (field.id === "repay_day" && values.repay_method === "once") continue;
    const code = checkField(field.id, values[field.id]);
    if (code) errors[field.id] = code;
  }
  return errors;
}

// ---- 付款比例合計：只提醒，不擋 ----

const PERCENT = /(?<![\d.])(\d+(?:\.\d+)?)\s*%/g;
// 不是付款比例的百分比：違約金、利息、稅率、折扣、退款、手續費等。
const OTHER_PERCENT =
  /違約|罰|逾|遲|滯納|利息|利率|年息|月息|日息|加計|加收|每日|按日|上限|稅|折|優惠|減|扣|退|取消|終止|解除|解約|賠|手續費|服務費|佣金|抽成|分潤|\blate\b|overdue|penalt|interest|\btax|\bvat\b|discount|refund|\bfees?\b|per day|daily/i;
const PHASE =
  /簽約|簽訂|簽署|首期|頭期|頭款|訂金|定金|預付|開工|啟動|動工|開發|設計|期中|中期|期末|期款|第.{1,2}期|[一二三四]期|完成|完工|驗收|交件|交付|交貨|上線|尾款|結案|結清|保留款|保固款|sign|start|kick|deposit|upfront|milestone|develop|design|deliver|accept|complet|final|launch/i;
// 出現這些字就分不清楚百分比是不是「總額的一期」。
const UNCLEAR =
  /其中|包含|內含|合計|總計|共計|總共|加總|進度|完成度|達成|達到|保證金|每月|每期|各|或|[含未免]稅|稅[前後]|\d\s*[-~～至到]\s*\d+(?:\.\d+)?\s*%|\btotal\b|\beach\b|\bor\b|progress/i;
// 「驗收支付 100%」是一期付 100%；「完成 100%」可能是進度，「付清 100%」「尾款付 100%」可能是付到全額，不算。
const PAYS_FULL = (segment: string, at: number) =>
  /(?:付款?|收取?|pay)[:\s]*$/i.test(segment.slice(0, at)) && !/尾款|[餘剩清足至到滿累]|balance|rest|remain|final/i.test(segment);
// 合計不到 100% 時，沒有寫百分比的那一段可能就是剩下的款項。
const MAYBE_REST = /餘|剩|款|付|元|百分之|成|\d|rest|remain|balance|pay/i;

export function hasPaymentPercentHint(templateId: string, fieldId: string): boolean {
  return templateId === "freelance" && fieldId === "milestones";
}

/**
 * 付款比例合計不是 100% 時回傳合計，其餘回 undefined。
 * 讀不到兩個以上付款百分比，或分不清楚哪些是付款比例，都不提醒。
 */
export function paymentPercentTotal(templateId: string, fieldId: string, value: unknown): number | undefined {
  if (!hasPaymentPercentHint(templateId, fieldId) || typeof value !== "string") return undefined;
  const text = toHalfWidth(value).replace(/\([^()%]*[含未]稅[^()%]*\)/g, ""); // 「簽約 30%（含稅）」還是 30%
  const payments: number[] = [];
  let otherTotal = 0;
  let mayHaveRest = false;
  let inOther = false; // 前一段在講違約金等：「逾期付款者，應另付 5%」
  let bareLabel = false; // 前一段是「完成 50%」：後面接「付 30%」時，50% 是進度

  for (const segment of text.split(/[,、。;\n/|+]/).map((part) => part.trim()).filter(Boolean)) {
    const hits = [...segment.matchAll(PERCENT)];
    const phase = PHASE.test(segment);
    const other = segment.search(OTHER_PERCENT);
    if (hits.length === 0) {
      inOther = other >= 0 && !phase;
      if (phase || (other < 0 && MAYBE_REST.test(segment))) mayHaveRest = true;
      bareLabel = false;
      continue;
    }
    if (UNCLEAR.test(segment)) return undefined;
    if (other >= 0) {
      // 同一段又有付款階段，或違約金寫在後面的那個百分比，分不清楚。
      if (phase || (hits.length > 1 && other > hits[0].index)) return undefined;
      otherTotal += hits.reduce((sum, hit) => sum + Number(hit[1]), 0);
      inOther = true;
      bareLabel = false;
      continue;
    }
    if (inOther && !phase) continue;
    inOther = false;
    const pays = /付|收|pay/i.test(segment);
    if (bareLabel && pays && !phase) return undefined;
    bareLabel = phase && !pays;
    if (hits.length > 1) {
      // 「簽約30%驗收70%」「30%簽約70%驗收」「30% 40% 40%」：每個百分比都要有自己的階段，或都沒有文字。
      const ends = hits.map((hit) => hit.index + hit[0].length);
      const before = hits.map((hit, i) => segment.slice(i ? ends[i - 1] : 0, hit.index));
      const after = hits.map((_, i) => segment.slice(ends[i], hits[i + 1]?.index));
      const clear = [before, after].some((labels) => labels.every((label) => PHASE.test(label)))
        || !/[\p{L}\p{N}]/u.test(before.join("") + after.join(""));
      if (!clear) return undefined;
    }
    if (hits.some((hit) => Number(hit[1]) >= 100 && !PAYS_FULL(segment, hit.index))) return undefined;
    payments.push(...hits.map((hit) => Number(hit[1])));
  }

  if (payments.length < 2) return undefined;
  const total = Number(payments.reduce((sum, pct) => sum + pct, 0).toFixed(4));
  // 不到 100% 時，加上被當成違約金等的百分比剛好 100%，多半是分類錯了，也不提醒。
  if (total === 100 || (total < 100 && (mayHaveRest || Math.abs(total + otherTotal - 100) < 1e-6))) return undefined;
  return total;
}
