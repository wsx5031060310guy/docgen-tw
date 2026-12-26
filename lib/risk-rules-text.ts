// Risk rules that work on raw contract text (no template id, no structured values).
// Used by /check (paste-your-contract) tool. Re-uses the rules from risk-rules.ts:
// keyword rules run on the text as-is, and the loan-rate / penalty / work-hours rules
// run on numbers extracted from the text. Adds a few text-only heuristics
// (amount >= 1M, lacking 管轄法院, etc.).

import { runRiskCheck, type RiskFinding, summarizeRisk } from "./risk-rules";

const DIGITS: Record<string, number> = {
  零: 0, 〇: 0, "○": 0, 一: 1, 壹: 1, 二: 2, 貳: 2, 兩: 2, 三: 3, 參: 3, 叁: 3, 四: 4, 肆: 4,
  五: 5, 伍: 5, 六: 6, 陸: 6, 七: 7, 柒: 7, 八: 8, 捌: 8, 九: 9, 玖: 9,
};
const SMALL_UNITS: Record<string, number> = { 十: 10, 拾: 10, 百: 100, 佰: 100, 千: 1000, 仟: 1000 };
const BIG_UNITS: Record<string, number> = { 萬: 1e4, 億: 1e8, 兆: 1e12 };
const DIGIT_CHARS = Object.keys(DIGITS).join("");
const NUMERAL_CHARS = [DIGITS, SMALL_UNITS, BIG_UNITS].flatMap((m) => Object.keys(m)).join("") + "點";
const NUMBER = new RegExp(`(?:\\d+(?:\\.\\d+)?|[${NUMERAL_CHARS}]+)+`, "g");
const NUMBER_PART = new RegExp(`\\d+(?:\\.\\d+)?|點[${DIGIT_CHARS}]+|.`, "g");

// Parses "36", "1.5億", "三十六", "零點五", "壹億貳仟萬"… Returns null if it isn't a number.
function parseNumber(raw: string): number | null {
  let total = 0;
  let section = 0;
  let current: number | null = null;
  for (const part of raw.match(NUMBER_PART) ?? []) {
    if (/^\d/.test(part)) {
      if (current !== null) return null;
      current = Number(part);
    } else if (part in DIGITS) {
      current = (current ?? 0) * 10 + DIGITS[part];
    } else if (part in SMALL_UNITS) {
      section += (current ?? 1) * SMALL_UNITS[part];
      current = null;
    } else if (part in BIG_UNITS) {
      if (section === 0 && current === null) return null; // "＿＿萬元" left blank
      total += (section + (current ?? 0)) * BIG_UNITS[part];
      section = 0;
      current = null;
    } else if (part.length > 1) {
      const fraction = [...part.slice(1)].map((c) => DIGITS[c]).join("");
      current = (current ?? 0) + Number(`0.${fraction}`);
    } else {
      return null; // "點" with nothing after it
    }
  }
  const value = total + section + (current ?? 0);
  return Number.isFinite(value) ? value : null;
}

// Full-width → half-width, drop spaces (except between two letters/digits) and thousands separators,
// and write 「.2%」「.2 分」「百分之.2」「.5 億」 with a leading zero so the point is not lost.
function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/(?<![0-9A-Za-z])[^\S\r\n]+|[^\S\r\n]+(?![0-9A-Za-z])/g, "")
    .replace(/(?<!\d)\d{1,3}(?:,\d{3})+(?!\d)/g, (m) => m.replace(/,/g, ""))
    .replace(/(?<![\d.])\.(?=\d+(?:%|分|個?小時)|\d{1,2}[萬億])|(?<=分之)\.(?=\d)/g, "0.");
}

interface NumberHit {
  value: number;
  start: number;
  end: number;
}

function findNumbers(s: string): NumberHit[] {
  const hits: NumberHit[] = [];
  for (const m of s.matchAll(NUMBER)) {
    const value = parseNumber(m[0]);
    if (value !== null) hits.push({ value, start: m.index, end: m.index + m[0].length });
  }
  return hits;
}

const round = (n: number) => Number(n.toFixed(4)); // 1.1 * 12 → 13.2

// 36%、百分之36、百分之三十六; `permille` also accepts 千分之五 (= 0.5%).
function findPercents(s: string, permille = false): NumberHit[] {
  return findNumbers(s).flatMap((h) => {
    const prefix = s.slice(Math.max(0, h.start - 3), h.start);
    if (prefix === "百分之") return [{ ...h, start: h.start - 3 }];
    if (permille && prefix === "千分之") return [{ ...h, value: round(h.value / 10), start: h.start - 3 }];
    return s[h.end] === "%" ? [{ ...h, end: h.end + 1 }] : [];
  });
}

// Only look this far around a number: keeps 50,000-char input linear.
const WINDOW = 60;
const textBefore = (s: string, pos: number, from = 0) => s.slice(Math.max(from, pos - WINDOW), pos);
const lastClause = (s: string) => s.split(/[,()]/).pop() ?? "";

// 「不得超過 X」「上限為 X」「以 X 為上限」 state a ceiling, not the agreed number.
// 「應超過 X」 demands more than X, so it is not a ceiling; 「不應超過 X」 is.
// 「逾一年者…」「超過三日者…」 limit something else, hence the excluded characters.
const CAP_BEFORE = /(?:(?<!(?<!不)(?:應該?|須|需要?))(?:超過|逾(?!期)|高於|大於)|上限|最高)[^者並且但日天月年期元款,()]{0,15}$/;
const CAP_AFTER = /^(?:之|的|為|作為|法定|最高){0,3}(?:上限|以下|以內|為限|為度)/;

// 「月息 2 分」 is 2%; 「2 分之 1」 is a fraction and 「30 分鐘」「30 分內」 a deadline.
const findFen = (s: string) => findNumbers(s).filter((h) => /^分(?![之鐘內前])/.test(s.slice(h.end, h.end + 2)));
// 「利息每月 2%」 is 「月息 2%」.
const MONTHLY_INTEREST = new RegExp(`利息每月(?=[\\d${NUMERAL_CHARS}])`, "g");

// Does the text between 「年利率」 and a percentage lead up to the rate itself (「約定為」「按本金」),
// or to something else (「另議（首期應償還本金 20%」)?
const OTHER_THAN_RATE =
  /分之|違約金|罰款|費|另議|另行|另[定訂計](?!為)|(?:(?<!未)償還|(?<!償)還本|(?<!未)返還)(?![時後前日期])|頭期|首期|頭款|尾款|[訂定押]金|保證金|[、且](?!.*[率息])/;
const LEADS_TO_RATE = /(?:^[之的]?|[為是:(按依以約達定訂計收付於過逾少低律至到年月率起]|[按依以][^按依以]{0,12}[金額][之的]?|^(?:約定)?[為是:]?(?:每月)?(?:借款|貸款|未償還?|未還|剩餘|尚欠)?(?:本金|總?金?額)[之的]?)$/;
function leadsToRate(between: string): boolean {
  const s = between.replace(/\([^()]*\)/g, "");
  const inParen = s.split("(")[1];
  if (inParen && !/^[即約固按依以為是相換暫]/.test(inParen)) return false;
  return !OTHER_THAN_RATE.test(s) && LEADS_TO_RATE.test(s);
}

function findLoanRate(sentences: string[]): { rate: number; monthly?: number } | null {
  let best: { rate: number; monthly?: number } | null = null;
  for (const sentence of sentences) {
    const s = sentence.replace(MONTHLY_INTEREST, "月息");
    for (const p of [...findPercents(s), ...findFen(s)]) {
      const before = textBefore(s, p.start).split(",").pop() ?? "";
      const m = before.match(/^(.*)(年利率|年息|月利率|月息)([^%]{0,20})$/);
      if (!m || !leadsToRate(m[3])) continue;
      if (CAP_BEFORE.test(m[1].replace(/週$/, "")) || CAP_BEFORE.test(m[3]) || CAP_AFTER.test(s.slice(p.end, p.end + 12))) continue;
      const monthly = m[2].startsWith("月") ? p.value : undefined;
      const rate = monthly === undefined ? p.value : round(monthly * 12);
      if (!best || rate > best.rate) best = { rate, monthly };
    }
  }
  return best;
}

const PER_DAY = /每(?:逾期?|延遲|遲延|延誤|遲交|超過)?(?:[一壹1]個?)?(?:工作)?[日天](?!期)|[按逐][日天](?!期)/;
// 「每日報酬為總價 1%」: the daily thing is pay, not a penalty.
const DAILY_PAY = new RegExp(
  `(?:${PER_DAY.source})[^按依以逾遲延]{0,6}(?:報酬|工資|薪資|薪水|租金|費用?|價金|利息)應?[為是按依以:]`,
);
// 「1% 計付違約金」 names what the percentage is for; 「1%、違約金為 10%」 starts a new term.
const PENALTY_AFTER = /^[^%]*?(?:違約金|罰款)(?![總之的]|應?[為是按依以則另:\d百千每])/;

// Is the percentage itself the penalty, rather than a neighbour of one?
// `clauses` run from the previous percentage up to this one; `after` is what follows it.
function isPenaltyPercent(clauses: string[], after: string): boolean {
  const own = clauses[clauses.length - 1];
  const [rest, next = ""] = after.split(/[,()且]/);
  if (DAILY_PAY.test(own)) return false;
  if (/違約金|罰款/.test(own) || PENALTY_AFTER.test(rest)) return true;
  if (/^(?:並|以)?(?:作為|充作|視為|即為|為)[^,]{0,6}(?:違約金|罰款)/.test(next)) return true;
  if (/利息/.test(own + rest)) return false;
  return clauses.some((c) => /[逾遲]|延(?!長)/.test(c) || (/違約金|罰款/.test(c) && !/另[計定行]|元整?$/.test(c)));
}

function findDailyPenalty(sentences: string[]): number | null {
  let best: number | null = null;
  for (const sentence of sentences) {
    const s = sentence.replace(/計罰/g, "計付違約金");
    if (!/違約金|罰款/.test(s)) continue;
    let prevEnd = 0;
    for (const p of findPercents(s, true)) {
      const clauses = textBefore(s, p.start, prevEnd).split(/[,()且]/);
      prevEnd = p.end;
      const own = clauses[clauses.length - 1];
      const after = s.slice(p.end, p.end + 14);
      if (CAP_BEFORE.test(own) || CAP_AFTER.test(after)) continue;
      if (!isPenaltyPercent(clauses, s.slice(p.end, p.end + WINDOW))) continue;
      // A total, or a yearly / monthly percentage, is not a per-day rate.
      if (/(?:違約金|罰款)[之的]?(?:總[額計]|合計)|累計|[年月](?:利率|息)|每月|按月/.test(own)) continue;
      // 「每逾一日，應按報酬 1%」 may cross a comma; 「應每日回報，未回報者付 10%」 may not.
      const i = clauses.findLastIndex((c) => PER_DAY.test(c));
      const isDaily =
        i === clauses.length - 1 ||
        (i >= 0 && /[逾遲延]|違約金|罰款/.test(clauses[i]) && !clauses.slice(i).join("").includes("元")) ||
        /^\/[日天]/.test(after) ||
        // 「1%，按日計付」
        /^[^,()且、]{0,6},並?[按逐每][日天]計[付算收罰]/.test(after) ||
        PER_DAY.test(after.split(/[,()且、]/)[0]);
      if (isDaily && (best === null || p.value > best)) best = p.value;
    }
  }
  return best;
}

// 「不含加班」「加班費另計」 confirm the number is normal hours, so drop them before looking for overtime.
const OVERTIME_EXCLUDED =
  /\(?(?:[不未]包?[含括計]入?(?:加班|延長工時)(?:時間|時數|工時|費)?|除加班外|加班(?:時間|時數|工時|費)?另[計議])\)?/g;
// 「10 小時含加班」「10 小時之加班」; 「10 小時加班 2 小時」 is still 10 normal hours.
const OVERTIME_AFTER = /^個?小時(?:[^不未]{0,3}(?:含|包括|連同|計入)[^不未]{0,3}(?:加班|延長)|[之的為](?:加班|延長)|加班$)/;

const REST = "(?:休息|午休|休憩|用餐|間隔|待命)(?:時間|時數)?";
// 「扣除休息時間」「不含休息」 confirm the number is working time.
const REST_EXCLUDED = new RegExp(`\\(?(?:(?:[不未]包?[含括計]入?|扣除|扣掉)${REST}|除${REST}[以之]?外)(?:後)?\\)?`, "g");
// 「11 小時之連續休息」 is rest; 「10 小時休息 1 小時」 is 10 hours of work.
const REST_AFTER = new RegExp(
  `^個?小時(?:以上)?(?:[^\\d,()、且並及]{0,8}[之的])?(?:連續|不間斷)?${REST}(?![為共計應至少有約]*[\\d${NUMERAL_CHARS}])`,
);
// 「9 小時（含休息 1 小時）」「9 小時（其中休息 1 小時）」 is 8 hours of work.
const REST_INCLUDED = new RegExp(
  `^個?小時[,(、]?(?:(?:其中|已|內)?包?[含括]|其中[有為]?)(?:中間|中午|午間)?(?:${REST})?[為共計]?([\\d.${NUMERAL_CHARS}]*)(個?小時|分鐘)?(?:之|的)?(?:${REST})?`,
);
// 「…及休息 1 小時」 after the first one.
const REST_MORE = new RegExp(
  `^[及、,和與跟][^\\d${NUMERAL_CHARS}(),]{0,4}?(?:${REST})?[為共計]?([\\d.${NUMERAL_CHARS}]+)(個?小時|分鐘)[之的]?(?:${REST})?`,
);
// 「上班前 12 小時通知」「工作開始 24 小時前」「48 小時內回報」 are deadlines, not hours worked.
const RELATIVE_BEFORE = /^(?:時間|時段)?(?:開始|結束|完畢|完成)?[之以]?[前後外]/;
const RELATIVE_AFTER = /^個?小時[之以]?[前後內]/;
const WORK = /工作(?!日)|工時|上班/;

// Working hours stated by the duration at `clause` + value + `after`; null if it measures something else.
function ownWorkHours(value: number, clause: string, after: string): number | null {
  // What stands between the last mention of work and the number says what the number measures.
  const between = clause.split(WORK).pop() ?? "";
  if (new RegExp(REST).test(between) || REST_AFTER.test(after)) return null;
  if (RELATIVE_BEFORE.test(between) || RELATIVE_AFTER.test(after)) return null;
  // A second duration needs its own 「工作」, unless it is a range or a change (「8 小時至 10 小時」).
  const sinceLast = between.split("小時");
  if (sinceLast.length > 1 && !/^(?:[至到或~、-]|.*(?:改|調整|增加|提高)[為至到]?)$/.test(sinceLast.pop() ?? "")) return null;
  // 「共 10 小時（含午休 1 小時及加班 1 小時）」「10 小時，其中加班 2 小時」 is a combined total, not normal hours.
  if (/^個?小時[,(、](?:[^)]*?[含括][^)]*?|其中[^,()]{0,4})(?:加班|延長工時)/.test(after)) return null;
  const rest = after.match(REST_INCLUDED);
  if (!rest || !new RegExp(REST).test(rest[0])) return value;
  let total = 0;
  let tail = after;
  for (let m: RegExpMatchArray | null = rest; m && new RegExp(REST).test(m[0]); m = tail.match(REST_MORE)) {
    const amount = m[2] ? parseNumber(m[1]) : null;
    if (amount === null) return null; // includes rest of unknown length
    total += m[2] === "分鐘" ? amount / 60 : amount;
    tail = tail.slice(m[0].length);
  }
  return round(value - total);
}

function findDailyHours(sentences: string[]): number | null {
  let best: number | null = null;
  for (const sentence of sentences) {
    const s = sentence.replace(OVERTIME_EXCLUDED, "").replace(REST_EXCLUDED, "");
    for (const h of findNumbers(s)) {
      const after = s.slice(h.end, h.end + 12);
      if (!/^個?小時/.test(after)) continue;
      const clause = lastClause(textBefore(s, h.start));
      const period = clause.match(/每(?:[日天週周月年]|星期|[兩雙二][週周])/g)?.pop();
      if (period !== "每日" && period !== "每天") continue;
      const context = clause + after.split(/[,()]/)[0].slice(0, 8);
      if (!WORK.test(context)) continue;
      if (/加班|延長/.test(clause.split("且").pop() ?? "") || OVERTIME_AFTER.test(after.split(/[,()]/)[0])) continue;
      if (CAP_BEFORE.test(clause) || CAP_AFTER.test(after.replace(/^個?小時/, ""))) continue;
      const hours = ownWorkHours(h.value, clause, s.slice(h.end, h.end + WINDOW));
      if (hours !== null && (best === null || hours > best)) best = hours;
    }
  }
  return best;
}

const MONEY_BEFORE = /(?:新[臺台]幣|NT\$|總價|報酬|價金|金額)[總額計合共為是約定之的:()價金款]{0,8}$/i;
const NOT_MONEY_BEFORE = /(?:帳號|帳戶|電話|手機|傳真|統編|編號|號碼|字號|證號)[:為是()]{0,3}$/;
const COMPACT_DATE = /^(?:19|20)\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/; // 20260630

function findMaxAmount(s: string): number {
  let max = 0;
  for (const h of findNumbers(s)) {
    if (h.value <= max) continue;
    // 「契約總價（含稅）：5,000,000」: a note in between does not separate the label from the amount.
    const before = s.slice(Math.max(0, h.start - 20), h.start).replace(/\([^()]*\)/g, "");
    if (NOT_MONEY_BEFORE.test(before)) continue;
    // 「元大…」 after an account number is a bank name; 「元大寫」 is still money.
    const hasUnit = /^(?:元(?!大(?!寫))|圓)/.test(s.slice(h.end, h.end + 3));
    // 「報酬 20260630 前付清」 is a date; 「NT$20260630」 is not.
    const isDate = COMPACT_DATE.test(s.slice(h.start, h.end)) && !/(?:新[臺台]幣|NT\$)[^\d]{0,3}$/i.test(before);
    if (hasUnit || (MONEY_BEFORE.test(before) && !isDate)) {
      max = Math.round(h.value);
    }
  }
  return max;
}

// The keyword rule fires on any country name within 20 chars of 法院, e.g.
// 「日本商社…臺灣臺北地方法院」. Its `.` cannot cross a newline, so turn full stops and
// Taiwanese place names into newlines and ask the same rule again.
const TAIWAN_OR_STOP =
  /。|[臺台][灣北中南東]|中華民國|新北|桃園|高雄|基隆|新竹|嘉義|苗栗|彰化|南投|雲林|屏東|宜蘭|花蓮|澎湖|金門|連江|士林|橋頭/g;

function hasForeignCourt(fullText: string): boolean {
  return runRiskCheck({ templateId: "__text__", values: {}, fullText: fullText.replace(TAIWAN_OR_STOP, "\n") })
    .some((f) => f.id === "foreign-jurisdiction");
}

// Feed numbers found in the text to the existing structured rules. fullText stays empty
// so the keyword rules don't run again.
function runExtractedRules(sentences: string[]): RiskFinding[] {
  const check = (templateId: string, values: Record<string, string>) =>
    runRiskCheck({ templateId, values, fullText: "" });
  const findings: RiskFinding[] = [];

  const loan = findLoanRate(sentences);
  if (loan) {
    const note = loan.monthly === undefined ? "" : `（由月息 ${loan.monthly}% 換算）`;
    findings.push(...check("loan", { rate: String(loan.rate) }).map((f) => ({ ...f, detail: f.detail + note })));
  }
  const penalty = findDailyPenalty(sentences);
  if (penalty !== null) findings.push(...check("freelance", { penalty_rate: String(penalty) }));
  const hours = findDailyHours(sentences);
  if (hours !== null) findings.push(...check("employ", { work_hours: String(hours) }));
  return findings;
}

export function runTextOnlyRiskCheck(fullText: string): RiskFinding[] {
  const normalized = normalize(fullText);

  // Reuse keyword rules via runRiskCheck — pass a dummy templateId so structured
  // rules silently no-op, only keyword rules fire on fullText.
  const base = runRiskCheck({ templateId: "__text__", values: {}, fullText })
    .filter((f) => f.id !== "foreign-jurisdiction" || hasForeignCourt(fullText));
  base.push(...runExtractedRules(normalized.split(/[。;!?\r\n]+/)));

  const extra: RiskFinding[] = [];

  // Detect "missing 管轄法院" — a frequent omission in homemade contracts.
  if (!/管轄|法院/.test(fullText)) {
    extra.push({
      id: "missing-jurisdiction",
      level: "yellow",
      title: "未約定管轄法院",
      detail: "合約未指明發生爭議時之第一審管轄法院。如未約定，依民事訴訟法第 1 條由被告住所地法院管轄，可能對你不利。",
      legalBasis: ["民事訴訟法 §1", "民事訴訟法 §24"],
      suggestion: "建議加入「因本契約所生爭議，雙方同意以 台灣台北地方法院 為第一審管轄法院」之條款。",
      referLawyer: false,
    });
  }

  // Largest amount ≥ 1,000,000 → high-value flag.
  const amount = findMaxAmount(normalized);
  if (amount >= 1_000_000) {
    extra.push({
      id: "high-value-text",
      level: "yellow",
      title: `偵測到 NT$${amount.toLocaleString()} 之金額`,
      detail: "百萬元以上之契約建議由執業律師審閱違約、保證、智慧財產等條款，以降低訴訟風險。",
      legalBasis: [],
      suggestion: "申請律師轉介，或委請熟悉該產業之律師審閱。",
      referLawyer: true,
    });
  }

  // Detect missing 違約 / 違約金 clause — common in informal contracts.
  if (!/違約|罰款|罰金|損害賠償/.test(fullText)) {
    extra.push({
      id: "missing-penalty",
      level: "yellow",
      title: "未約定違約或損害賠償條款",
      detail: "合約未明列違約責任時，僅能依民法 §227 之一般給付不能 / 不完全給付請求損害賠償，舉證較困難。",
      legalBasis: ["民法 §227", "民法 §250"],
      suggestion: "加入違約金條款（建議 0.1–0.3%/日 + 總額上限）或明列損害賠償計算方式。",
      referLawyer: false,
    });
  }

  // Detect lacking 雙方簽署 clause for written contracts
  if (fullText.length > 200 && !/簽署|簽章|簽名|蓋章/.test(fullText)) {
    extra.push({
      id: "missing-signature-clause",
      level: "yellow",
      title: "未提及簽署 / 簽章方式",
      detail: "合約未明定簽署 / 蓋章方式，可能影響成立要件之認定。",
      legalBasis: ["民法 §3", "電子簽章法 §5"],
      suggestion: "明列：本契約一式二份，雙方簽署後各執一份為憑；或約定電子簽章方式（電子簽章法 §5）。",
      referLawyer: false,
    });
  }

  // Combine and dedup
  const all = [...base, ...extra];
  const seen = new Set<string>();
  return all
    .filter((f) => {
      if (seen.has(f.id)) return false;
      seen.add(f.id);
      return true;
    })
    .sort((a, b) => {
      const order: Record<string, number> = { red: 0, yellow: 1, "green-info": 2 };
      return order[a.level] - order[b.level];
    });
}

export { summarizeRisk };
