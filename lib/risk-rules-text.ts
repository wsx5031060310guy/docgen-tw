// Risk rules that work on raw contract text (no template id, no structured values).
// Used by /check (paste-your-contract) tool. Re-uses the rules from risk-rules.ts:
// keyword rules run on the text as-is, and the loan-rate / penalty / work-hours / wage rules
// run on numbers extracted from the text. Adds a few text-only heuristics
// (amount >= 1M, lacking 管轄法院, etc.).

import { findDates, minWageForStart, runRiskCheck, type RiskFinding, summarizeRisk } from "./risk-rules";
import { checkLaborText } from "./risk-rules-labor";
import { checkLeaseText } from "./risk-rules-lease";
import { findMoneyRates } from "./risk-rules-money";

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
const denoise = (n: number) => Number(n.toFixed(10)); // a daily rate is multiplied by 365 later, so keep its digits

// 36%、百分之36、百分之三十六、千分之五 (= 0.5%)、萬分之五 (= 0.05%)、十萬分之五十 (= 0.05%); 「三分之一」 is no percentage.
const DENOMINATOR = new RegExp(`([\\d${NUMERAL_CHARS}]+)分之$`);
function findPercents(s: string): NumberHit[] {
  return findNumbers(s).flatMap((h) => {
    const over = s.slice(Math.max(0, h.start - 10), h.start).match(DENOMINATOR);
    if (over) {
      const denominator = parseNumber(over[1]) ?? parseNumber(`一${over[1]}`) ?? 0;
      return denominator >= 100 ? [{ ...h, value: denoise((h.value * 100) / denominator), start: h.start - over[0].length }] : [];
    }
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

// 「撥款日利率 2%」「1 月 5 日利率」 is the rate on a date, not a daily rate.
const DATE_BEFORE = "\\d一二三四五六七八九十當今本該同次前期";
const DAILY_TERM = `(?<![${DATE_BEFORE}])日息|(?<![${DATE_BEFORE}準約起訖算到交屋效立訂放撥還付])日利[率息]|每天利[率息]`;
const RATE_TERM = new RegExp(
  `^(.*)(年利率|年息|月利率|月息|每個?月(?:應付|應繳|應支付)?[之的]?利息|(?<![${DATE_BEFORE}上])月利息|${DAILY_TERM})([^%]{0,20})$`,
);
const ORIGINAL_TERM = /^[年月](?:利率|息)$/;

// 「每月（支付）（本金）3%」: what may stand between the period and the percentage.
const PRINCIPAL = "(?:原|未償還?|未還|剩餘|尚欠)?[之的]?(?:借款|貸款)?(?:本金|總?金額|總額)";
const PERIOD_TO_RATE = `(?:[\\d一二三四五六七八九十]{1,3}日)?(?:以?前)?[應須需]?(支付|給付|繳付|繳納|計付|計收|收取|付|收)?[按依以為]?(${PRINCIPAL})?[之的]?`;
// 「利率：月 3%」「利息每月 2%」
const INTEREST_THEN_PERIOD = new RegExp(`^(.*)(?<!年)(?:利率|利息)(?:約定|應)?[為是以依:(]{0,3}(按?每個?|按)?([月日天])\\)?${PERIOD_TO_RATE}$`);
// 「每月支付本金 3% 之利息」
const PERIOD_THEN_RATE = new RegExp(`^(.*)(每個?|按)([月日天])${PERIOD_TO_RATE}$`);
const INTEREST_AFTER = /^(?:之|的|計[算付收]|作為|為)?(?:借款)?利息|^計息/;

// 「每萬元日息 20 元」「每萬元每日 20 元」「每百元日息 5 分」, and 「日息每萬元 20 元」.
const AMOUNT = `([\\d.${NUMERAL_CHARS}]{1,12})`;
const TWD = "(?:新[臺台]幣|NT\\$)?";
const PER_PRINCIPAL = new RegExp(
  `每${AMOUNT}元(?:之?(?:借款|本金))?[之的]?,?[每按]?([日天月])(?:[應計支給]?付?[之的]?利?息)?[為是計按以收付:]?${TWD}${AMOUNT}([元角分])`, "g",
);
const PERIOD_PER_PRINCIPAL = new RegExp(
  `(?:([日月])息|[每按]([日天月])(?:[之的]?利息)?)[為是以按依:]?每${AMOUNT}元(?:利息)?[為是計按以收付:]?${TWD}${AMOUNT}([元角分])`, "g",
);
const YUAN: Record<string, number> = { 元: 1, 角: 0.1, 分: 0.01 };

// Late-fee words that mean 違約金, so the rules below only have to know that one.
const unifyPenalty = (s: string) => s.replace(/計罰/g, "計付違約金").replace(/滯納金/g, "違約金");

// 「按日息萬分之五計付違約金」: the percentage is a penalty, left to findDailyPenalty().
function isPenaltyTalk(s: string, start: number, end: number): boolean {
  const clauses = textBefore(s, start).split(/[%,()且]/);
  const own = clauses.pop() ?? "";
  const previous = clauses.pop() ?? "";
  const [rest, next = ""] = s.slice(end, end + WINDOW).split(/[,()且]/);
  if (/違約金|罰款/.test(own) || PENALTY_AFTER.test(rest) || AS_PENALTY.test(next)) return true;
  return /違約金|罰款/.test(previous) && !/[另免無不]|元整?$/.test(previous) && !/利息/.test(own + rest);
}

interface LoanRate {
  rate: number;
  converted?: boolean; // written as the conversion of another rate: 「（日息約 0.044%）」「即月息 1.33%」
  from?: string; // the stated figure a yearly rate was converted from
}
const PERIODS_PER_YEAR: Record<string, number> = { 年: 1, 月: 12, 日: 365, 天: 365 };
const yearly = (value: number, period: string, stated = ""): LoanRate => ({
  rate: round(value * PERIODS_PER_YEAR[period]),
  from: period === "年" ? undefined : `${stated}${period === "月" ? "月息" : "日息"} ${Number(value.toFixed(6))}%`,
});

// The yearly rate stated by the percentage (or 分) at `p`, if it is an interest rate.
function interestAt(s: string, p: NumberHit, isFen: boolean): LoanRate | null {
  const before = textBefore(s, p.start).split(",").pop() ?? "";
  const after = s.slice(p.end, p.end + 12);
  if (CAP_AFTER.test(after)) return null;
  const m = before.match(RATE_TERM);
  if (m) {
    const [, prefix, term, between] = m;
    if (!leadsToRate(between) || CAP_BEFORE.test(prefix.replace(/週$/, "")) || CAP_BEFORE.test(between)) return null;
    if (ORIGINAL_TERM.test(term)) return yearly(p.value, term[0]);
    // 「每月利息之 10%」「每月利息 5% 手續費」 is a share of the interest.
    if (/利息$/.test(term) && (/^[之的]$/.test(between) || /^[^,()息]{0,4}[費稅折]/.test(after))) return null;
    if (isPenaltyTalk(s, p.start, p.end)) return null;
    // 「每月利息依週年 5% 計算」
    if (/[週每按以依照]年$/.test(between)) return yearly(p.value, "年");
    const period = term.includes("月") ? "月" : "日";
    if (period === "日" && (isFen || (p.value >= 1 && /[撥放還付匯繳]款$/.test(prefix) && term === "日利率"))) return null;
    return yearly(p.value, period);
  }
  const periodic = before.match(INTEREST_THEN_PERIOD) ?? (INTEREST_AFTER.test(after) ? before.match(PERIOD_THEN_RATE) : null);
  if (!periodic) return null;
  const [, prefix, every, period, verb, principal] = periodic;
  // 「按月支付 5% 之利息」 may well be a yearly rate paid monthly.
  if (every === "按" && verb && !principal) return null;
  if ((isFen && period !== "月") || CAP_BEFORE.test(prefix) || isPenaltyTalk(s, p.start, p.end)) return null;
  return yearly(p.value, period);
}

// The 「5 角」 of 「4 元 5 角」.
const SMALL_CHANGE = new RegExp(`^([\\d${NUMERAL_CHARS}]{1,3})([角分])`);

function interestPerPrincipal(s: string): LoanRate[] {
  const found: LoanRate[] = [];
  const add = (m: RegExpMatchArray, base: string, period: string, amount: string, unit: string) => {
    const start = m.index ?? 0;
    const first = parseNumber(amount);
    const principal = parseNumber(base) ?? parseNumber(`一${base}`); // 「每萬元」
    if (!principal || first === null) return;
    let end = start + m[0].length;
    let value = first * YUAN[unit];
    let stated = `${amount} ${unit}`;
    for (let rest = s.slice(end).match(SMALL_CHANGE); rest; rest = s.slice(end).match(SMALL_CHANGE)) {
      value += (parseNumber(rest[1]) ?? 0) * YUAN[rest[2]];
      stated += ` ${rest[1]} ${rest[2]}`;
      end += rest[0].length;
    }
    const before = textBefore(s, start);
    const after = s.slice(end, end + 12);
    if (period === "月" && unit !== "元") return;
    if (!m[0].includes("息") && !/利[息率][^,]{0,10}$/.test(before) && !INTEREST_AFTER.test(after) && !/^,?按[日月]計息/.test(after)) return;
    if (CAP_BEFORE.test(before) || CAP_AFTER.test(after) || isPenaltyTalk(s, start, end)) return;
    const percent = denoise((value * 100) / principal);
    found.push(yearly(percent, period, `每${base}元${period === "月" ? "月息" : "日息"} ${stated}，即`));
  };
  for (const m of s.matchAll(PER_PRINCIPAL)) add(m, m[1], m[2], m[3], m[4]);
  for (const m of s.matchAll(PERIOD_PER_PRINCIPAL)) add(m, m[3], m[1] ?? m[2], m[4], m[5]);
  return found;
}

// Between the stated rate and its conversion: 「年利率 16%（日息約」「年利率 16%，即每月利息」. An overdue rate is a second rate.
const CONVERSION = /(?:\((?![^()]*(?:逾期|遲延))[^()]*|(?:即|相當於|等於|折合|換算|約合|約為|約當)[^,()]{0,10})$/;

function findLoanRate(sentences: string[]): LoanRate | null {
  let best: LoanRate | null = null;
  for (const sentence of sentences) {
    const s = unifyPenalty(sentence);
    const at = (p: NumberHit, isFen: boolean) => {
      const hit = interestAt(s, p, isFen);
      return hit && { ...hit, converted: CONVERSION.test(textBefore(s, p.start)) };
    };
    const hits: LoanRate[] = [
      ...findPercents(s).map((p) => at(p, false)),
      ...findFen(s).map((p) => at(p, true)),
      ...interestPerPrincipal(s),
    ].filter((h) => h !== null);
    const stated = hits.filter((h) => !h.from).map((h) => h.rate);
    for (const hit of hits) {
      // 「年利率 16%（日息約 0.044%）」: the converted figure is only the stated one, rounded.
      if (hit.from && hit.converted && stated.some((r) => Math.abs(hit.rate - r) <= r * 0.03)) continue;
      if (!best || hit.rate > best.rate) best = hit;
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
const AS_PENALTY = /^(?:並|以)?(?:作為|充作|視為|即為|為)[^,]{0,6}(?:違約金|罰款)/;

// Is the percentage itself the penalty, rather than a neighbour of one?
// `clauses` run from the previous percentage up to this one; `after` is what follows it.
function isPenaltyPercent(clauses: string[], after: string): boolean {
  const own = clauses[clauses.length - 1];
  const [rest, next = ""] = after.split(/[,()且]/);
  if (DAILY_PAY.test(own)) return false;
  if (/違約金|罰款/.test(own) || PENALTY_AFTER.test(rest)) return true;
  if (AS_PENALTY.test(next)) return true;
  if (/利息/.test(own + rest)) return false;
  return clauses.some((c) => /[逾遲]|延(?!長)/.test(c) || (/違約金|罰款/.test(c) && !/另[計定行]|元整?$/.test(c)));
}

// 「逾期一日罰總價 1%」「遲延一天扣款 1%」 is per day even without 「每」 or 「違約金」, as long as the percentage
// follows directly. 「逾期一日以上者，應付違約金 10%」 and 「逾期一日罰 5,000 元」 are not.
const LATE_DAY_FINE = new RegExp(
  `每?(?:逾期?|遲延?|延[遲誤]|遲交)[一壹1]個?(?:工作)?[日天]者?,?[加另再計處課即應須則得需要就]{0,3}(?:罰(?!則)|扣)[款罰除減]?(?=[^,()%元並且而]{0,12}(?:[百千萬]分之|%))`,
  "g",
);

const DAILY_RATE = new RegExp(DAILY_TERM);

// 「逾期一日罰總價 1%，僅罰一次」 is not charged per day; 「不得累計超過總價 20%」 only caps the sum.
const ONE_TIME = /[僅只][^,]{0,4}一次|一次性|一次為限|以一次計|[不非未](?:得|再)?(?:按日|逐日|每日)|[不未](?:得|再|予)?(?:連續|重複|累計|累積)(?![^,]{0,6}(?:超過|逾|高於|達))/;

// The clauses about the fine at `start`..`end`; a clause with a percentage of its own is another fine:
// 「逾期一日罰總價 1%，提前解約則一次性收取總價 10% 之違約金」.
function sameFine(s: string, start: number, end: number): string {
  const until = (clauses: string[]) => {
    const other = clauses.findIndex((c, i) => i > 0 && /%|[百千萬]分之/.test(c));
    return other < 0 ? clauses : clauses.slice(0, other);
  };
  const before = textBefore(s, start).split(/[,()]/).reverse();
  return [...until(before), ...until(s.slice(end, end + WINDOW).split(/[,()]/))].join(",");
}

function findDailyPenalty(sentences: string[]): number | null {
  let best: number | null = null;
  for (const sentence of sentences) {
    const s = unifyPenalty(sentence.replace(LATE_DAY_FINE, (match: string, start: number) =>
      ONE_TIME.test(sameFine(sentence, start, start + match.length)) ? match : "每逾一日計付違約金按"));
    if (!/違約金|罰款/.test(s)) continue;
    let prevEnd = 0;
    for (const p of findPercents(s)) {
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
        DAILY_RATE.test(own) ||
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

// 「每日工作時間 9 時至 21 時，共 12 小時」: a clock range, then its total in the next clause.
const CLOCK = "(?:上午|下午|早上|晚上|晚間|中午|凌晨|早|晚)?(?:\\d{1,2}(?::\\d{2}|[時點])|[一二三四五六七八九十]{1,3}[時點])(?:半|整|[\\d一二三四五六七八九十]{1,3}分)?";
const CLOCK_RANGE = `(?:${CLOCK}|\\d{1,2})起?[至到迄~–—-](?:翌日|隔日|次日|隔天|當日)?${CLOCK}止?`;
const CLOCK_TOTAL = new RegExp(
  `每[日天][^,()每]{0,14}?${CLOCK_RANGE}(?:[及、與和,]${CLOCK_RANGE}){0,2}[^,()\\d]{0,4}?[,(]?(?:每[日天])?(?:共計?|合計|總計|計)[為約]?([\\d.${NUMERAL_CHARS}]{1,8})個?小時`, "g",
);
const CLOCK_VALUE = new RegExp(`(\\d{1,2}|[一二三四五六七八九十]{1,3})(?:[:時點](?:(半)|(\\d{1,2}|[一二三四五六七八九十]{1,3}))?)?`);
function clockHours(text: string): number {
  const [, hour, half, minutes] = text.match(CLOCK_VALUE) ?? [];
  return (parseNumber(hour ?? "") ?? 0) + (half ? 0.5 : (parseNumber(minutes ?? "") ?? 0) / 60);
}

// 「9 時至 12 時及 13 時至 19 時共 9 小時」: the periods add up to the total, so the lunch between them is already out.
// Two shifts (「9 時至 18 時、13 時至 22 時，共 9 小時」) don't add up.
function sumsSeparatePeriods(clocks: string, total: number): boolean {
  const lengths = [...clocks.matchAll(new RegExp(CLOCK_RANGE, "g"))].map(([range]) => {
    const [from, to] = range.split(/[至到迄~–—-]/).map(clockHours);
    let hours = to - from;
    while (hours <= 0) hours += 12;
    return hours;
  });
  return lengths.length > 1 && Math.abs(lengths.reduce((a, b) => a + b, 0) - total) < 0.01;
}

const REST_LENGTH = new RegExp(
  `${REST}[為共計約:]?([\\d.${NUMERAL_CHARS}]{1,8})(個?小時|分鐘)|([\\d.${NUMERAL_CHARS}]{1,8})(個?小時|分鐘)[之的]?${REST}`, "g",
);
const REST_WITHIN = new RegExp(`(?:[含括]|其中)[^,()]{0,6}${REST}`);
const REST_ALREADY_OUT = new RegExp(
  `(?:[不未]包?[含括計]入?|已扣除|(?<!扣)除)[^,()]{0,4}${REST}|${REST}[^,()\\d]{0,6}(?:已(?:經)?(?:扣除|扣掉|排除)|[不未](?:包含|包括|計入|算入|含))`,
);
// 「…共 10 小時，午休 1 小時。週六每日工作時間 9 時至 18 時…」: from there on the breaks belong to another schedule.
const NEXT_SCHEDULE = new RegExp(`${CLOCK_TOTAL.source}|(?:工作|上班|出勤)時間[^,()\\d]{0,4}${CLOCK_RANGE}`);

// 「共 12 小時，其中休息 1 小時，正常工時 11 小時」: the breakdown states the hours itself.
const NORMAL_HOURS = new RegExp(`其中.{0,20}?正常(?:工時|工作時[間數])[為共計約是:]{0,2}([\\d.${NUMERAL_CHARS}]{1,8})個?小時`);

// 「下班後應連續休息 11 小時」「更換班次時應有 11 小時休息」: rest between shifts, not a break inside the clock range.
// So is what the contract says about overtime: 「加班時間不含休息時間」.
const REST_OFF_SHIFT = /加班|延長工|下班|班次|換班|輪班|兩班|隔日|翌日|次日/;
const LONGEST_BREAK = 4; // hours; 「連續休息 11 小時」 is between shifts

// Hours of rest described after a clock total: 0 if none, null if the length can't be told.
// The total of 「9 時至 18 時」 covers the lunch break however the break is worded.
function restAfterTotal(text: string): number | null {
  const tail = text.split(NEXT_SCHEDULE)[0].replace(/休息日/g, "").split(",").filter((clause) => !REST_OFF_SHIFT.test(clause)).join(",");
  if (!new RegExp(REST).test(tail) || REST_ALREADY_OUT.test(tail)) return 0;
  // 「每工作四小時休息 30 分鐘」; 「每日午休 1 小時」 is one break a day.
  if (/每(?![日天])[^,]{0,6}小時|每[日天]工作[^,]{0,4}小時|繼續工作|至少/.test(tail)) return null;
  let total: number | null = null;
  let previous = { hours: 0, end: 0 };
  for (const m of tail.matchAll(REST_LENGTH)) {
    const amount = parseNumber(m[1] ?? m[3]);
    if (amount === null) return null;
    const hours = (m[2] ?? m[4]) === "分鐘" ? amount / 60 : amount;
    // 「午休 1 小時（休息時間 60 分鐘）」 states the same break twice.
    const restated = hours === previous.hours && /^\([^()]*$/.test(tail.slice(previous.end, m.index));
    previous = { hours, end: m.index + m[0].length };
    if (!restated) total = (total ?? 0) + (hours > LONGEST_BREAK ? 0 : hours);
  }
  return total;
}

function findDailyHours(sentences: string[]): number | null {
  let best: number | null = null;
  for (const [i, sentence] of sentences.entries()) {
    const withoutOvertime = sentence.replace(OVERTIME_EXCLUDED, "");
    const s = withoutOvertime.replace(CLOCK_TOTAL, (match: string, total: string, start: number) => {
      const end = start + match.length;
      const after = withoutOvertime.slice(end, end + WINDOW).split(NEXT_SCHEDULE)[0];
      const about = withoutOvertime.slice(Math.max(0, start - 8), end);
      const value = parseNumber(total);
      // 「加班須經同意，每日工作時間 9 時至 19 時共 10 小時」: overtime in the clause before says nothing about this one.
      if (value === null || !WORK.test(about) || /加班|延長/.test(lastClause(about.slice(0, -match.length)) + match)) return ",";
      if (CAP_AFTER.test(after)) return ",";
      const normal = parseNumber(after.match(NORMAL_HOURS)?.[1] ?? "");
      if (normal) {
        best = Math.max(best ?? 0, normal);
        return ",";
      }
      if (/^[之的]?(?:加班|延長)|(?:[含括]|連同|計入)[^,()]{0,6}(?:加班|延長)|其中.{0,20}(?:加班|延長|正常工)/.test(after)) return ",";
      const breaksOut = sumsSeparatePeriods(match, value) && !REST_WITHIN.test(after);
      const rest = breaksOut ? 0 : restAfterTotal(`${after},${(sentences[i + 1] ?? "").slice(0, WINDOW)}`);
      if (rest !== null && (best === null || value - rest > best)) best = round(value - rest);
      return ",";
    }).replace(REST_EXCLUDED, "");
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

// 「月薪」「每月薪資」「每月 5 日給付乙方薪資」, 「時薪」「每小時工資」, then only words that lead up to the amount.
const PAY = "(?:薪資|工資|薪水)";
const PAYS = "(?:給付|支付|發給|發放)(?:甲方|乙方|丙方|勞工|員工|勞方|受[僱雇]人)?[之的]?";
const TO_AMOUNT = "(?:總額|金額|合計|共計|約定|稅前|底薪|本薪|\\([^()\\n]{0,20}\\)|新[臺台]幣|NT\\$|NTD|\\$|[為是計共:]){0,6}";
const wageRegExp = (label: string) =>
  new RegExp(`(?:${label})${TO_AMOUNT}${AMOUNT}(元|圓)?(?:整)?(?:[至到~–—-]${TWD}${AMOUNT}(元|圓)?)?`, "gi");
const MONTHLY_WAGE = wageRegExp(
  `月薪|[每按]個?月(?:[\\d一二三四五六七八九十]{1,3}日)?(?:以?前)?應?(?:${PAYS})?[之的]?${PAY}|${PAY}[為是:]?每個?月`,
);
const HOURLY_WAGE = wageRegExp(`時薪|每小時(?:${PAYS})?[之的]?${PAY}`);
// 「原月薪」「預支月薪」「不得低於每月工資」 is not the agreed wage; 「平日每小時工資」 is the overtime base (月薪 ÷ 240).
const NOT_WAGE_BEFORE = /(?:原|調整前|調薪前|預支|借支|預借|扣款?|扣除|補足|違約金|差額|低於|高於|超過|平日)[為之的:]?$/;
const NOT_WAGE_AFTER = /^[之的]?(?:扣款|違約金|罰款|預支|借支|差額|調薪|以下|以內)|^,?(?:調整|調升|調高|調|改|提高)(?:薪資|工資|後)?(?:[為至到]|(?=[\d新N]))/;
// 「實領月薪」「月薪（扣除勞健保後）」 is take-home pay; the minimum wage is about the gross.
const NET_PAY = /(?<![未不])扣(?:除|掉|繳)|實[領發]|淨[額領]|稅後/;
// 「月薪 25,000 元（人民幣）」 can't be compared with the minimum wage.
const FOREIGN_CURRENCY = /人民幣|港[幣元]|美[元金]|日[圓幣元]|歐元|RMB|CNY|USD|HKD|JPY|EUR/i;
const BASE_PAY = /底薪|本薪/;
const ALLOWANCE = /津貼|加給|全勤|獎金/;
// 「月薪 28,000 元，另有全勤獎金」: regular allowances count towards the minimum wage.
const EXTRA_ALLOWANCE = /^[^。;\n]{0,4}(?:另|外加|加上|再加)[^。;\n]{0,12}(?:津貼|加給|全勤)/;
// 「月薪 25,000 元，另有伙食津貼 1,000 元。」: one allowance with its amount, so the total is known.
const KNOWN_ALLOWANCE = new RegExp(
  `^[^。;\\n\\d]{0,4}(?:另|外加|加上|再加)[^。;,\\n\\d]{0,12}(?:津貼|加給|全勤(?:獎金)?)(?:每月|[為共計:])*${TWD}${AMOUNT}[元圓]整?(?=$|[。;\\n])`,
);

interface Wage {
  amount: number;
  start: number;
  end: number;
}

// Agreed wages (the lower end of a range), in the order they appear.
function findWages(s: string, pattern: RegExp, min: number): Wage[] {
  const wages: Wage[] = [];
  for (const m of s.matchAll(pattern)) {
    const end = m.index + m[0].length;
    const after = s.slice(end, end + 12);
    let wage = parseNumber(m[1]);
    if (wage === null || NOT_WAGE_BEFORE.test(s.slice(Math.max(0, m.index - 6), m.index)) || NOT_WAGE_AFTER.test(after)) continue;
    if (NET_PAY.test(lastClause(s.slice(Math.max(0, m.index - 10), m.index)) + m[0] + (after.match(/^\([^()]*/)?.[0] ?? ""))) continue;
    if (FOREIGN_CURRENCY.test(m[0]) || FOREIGN_CURRENCY.test(after.match(/^\([^()]*\)?/)?.[0] ?? "")) continue;
    // 「2 至 3 萬元」
    if (m[3]?.endsWith("萬") && !m[1].includes("萬") && wage < 100) wage *= 1e4;
    const hasUnit = m[2] || m[4] || /新[臺台]幣|NT/i.test(m[0]);
    // Without 元 it has to look like the whole amount: not 「月薪 2 個月」「時薪 1.34 倍」「月薪 2,000 美元」.
    if (wage <= 0 || (!hasUnit && (wage < min || !/^(?:$|[,()。;、\/\s])/.test(after)))) continue;
    // 「底薪 25,000 元，另給全勤與加給」: the total is not known.
    if ((BASE_PAY.test(s.slice(Math.max(0, m.index - 10), end)) || /^\((?:底薪|本薪)\)/.test(after)) && ALLOWANCE.test(s.slice(Math.max(0, m.index - WINDOW), end + 2 * WINDOW))) continue;
    const extra = s.slice(end, end + 2 * WINDOW);
    if (EXTRA_ALLOWANCE.test(extra)) {
      const known = KNOWN_ALLOWANCE.exec(extra);
      const allowance = known && parseNumber(known[1]);
      // An allowance is paid by the month, so it can't be added to an hourly wage.
      if (allowance === null || pattern !== MONTHLY_WAGE) continue;
      wage += allowance;
    }
    wages.push({ amount: wage, start: m.index, end });
  }
  return wages;
}

const PART_TIME = /部分工時|部分時間|兼職(?:人員|員工|工作者|身分|身份|性質|勞工|契約|僱傭|雇傭|僱用|雇用|聘[僱雇用]|薪|時薪|月薪|[,。;)\n]|$)|工讀|按時計[薪酬]|計時人員/;
// 「在職期間不得兼職」 is in ordinary full-time contracts.
const NO_PART_TIME = /(?:不得|不可|禁止|未經|非|不適用|不屬)[^。;,\n]{0,15}(?:兼職|部分工時)/g;

// The employment contract itself: 「本契約」「勞動契約」, or a bare 「契約」 that nothing qualifies. 「保密契約」「租賃合約」 are other contracts.
const JOB = "(?:勞動|勞[僱雇]|[僱雇]傭|聘[僱雇用任]|[僱雇]用|受[僱雇]|工作|任職|全職|不?定期)";
const CONTRACT = `(?:(?:本${JOB}?|${JOB}|(?<![\\u4e00-\\u9fff])|(?<=條))(?:契約|合約|合同)書?|本約)`;
// Dates that say when the job starts: 「2027 年 1 月 4 日到職」「116/1/1 起僱用」「到職日：2027/1/4」「契約期間自 2027/1/1」.
// Signing dates, pay days and any other date are ignored.
const START_BEFORE = new RegExp(
  `(?:(?:到職|起聘)日期?(?:\\([^()\\n]{0,10}\\))?[為是於:定訂暫預]{0,4}|(?:${JOB}|${CONTRACT})期間[為是:]?自)(?:(?:中華)?民國|西元)?$`,
);
const START_AFTER = /^(?:\([^()\n]{0,10}\))?(?:起?(?:正式)?(?:到職|報到)|起(?:正式)?(?:[僱雇]用|受[僱雇]|任職))/;
// 「保密期間自 2027/1/1 起生效」 is not the start of the job, so 起生效 needs the employment contract as its subject:
// right before the date (「本契約自」「聘僱期間自」), or opening the sentence (「本契約一式兩份，雙方各執一份，自」).
const EFFECTIVE_AFTER = /^(?:\([^()\n]{0,10}\))?起(?:正式)?生效/;
const CLAUSE = "(?:(?!期間|條款|義務|保密|競業)[^,。;\\n])";
const EFFECTIVE_BEFORE = new RegExp(
  `(?:${CONTRACT}(?:之|的)?(?:有效)?(?:期間|期限)?|${JOB}期間)(?:\\([^()\\n]{0,20}\\))?` +
  `(?:(?<![依據照按]${CONTRACT})[經由於一]${CLAUSE}{0,30})?(?:,(?:雙方|甲乙|經|由|各)${CLAUSE}{0,20}){0,3}` +
  `[,(:]?[應將]?[自於從由]?(?:(?:中華)?民國|西元)?$`,
);

function findStartDays(s: string): string[] {
  return findDates(s)
    .filter(({ start, end }) => {
      const before = textBefore(s, start);
      const after = s.slice(end, end + 20);
      return START_BEFORE.test(before) || START_AFTER.test(after) || (EFFECTIVE_AFTER.test(after) && EFFECTIVE_BEFORE.test(before));
    })
    .map((d) => d.day);
}

function checkWages(s: string): RiskFinding[] {
  const findings: RiskFinding[] = [];
  const startDays = findStartDays(s);
  const monthly = findWages(s, MONTHLY_WAGE, 1000);
  if (monthly.length > 0 && !PART_TIME.test(s.replace(NO_PART_TIME, ""))) {
    findings.push(
      ...runRiskCheck({
        templateId: "employ",
        values: { salary: String(Math.min(...monthly.map((m) => m.amount))), start_date: startDays.join(" ") },
        fullText: "",
      })
        .filter((f) => f.id === "employ-below-min-wage"),
    );
  }
  const { standard: minimum, note } = minWageForStart(startDays);
  // 「月薪 30,000 元（時薪 125 元）」: the hourly figure is just the monthly wage ÷ 240. In another sentence, or for
  // the probation period, it is a wage of its own.
  const breaks = [...s.matchAll(/[。;\n]|試用|期間/g)].map((b) => b.index);
  let passed = 0;
  // Called in text order, so the last break before each hourly wage is found in one pass over the text.
  const isConversion = (h: Wage) => {
    while (passed < breaks.length && breaks[passed] < h.start) passed++;
    const lastBreak = breaks[passed - 1] ?? -1;
    return monthly.some((m) =>
      m.end > lastBreak && m.end <= h.start && m.amount >= minimum.monthly &&
      Math.abs(h.amount * 240 - m.amount) <= m.amount * 0.02);
  };
  const hourly = findWages(s, HOURLY_WAGE, 50).filter((h) => !isConversion(h)).map((h) => h.amount);
  const lowest = Math.min(...hourly);
  if (hourly.length > 0 && lowest < minimum.hourly) {
    findings.push({
      id: "employ-hourly-below-min-wage",
      level: "red",
      title: `時薪 NT$${lowest.toLocaleString()} 低於每小時最低工資 NT$${minimum.hourly}`,
      detail: note
        ? `${note}每小時 NT$${minimum.hourly}。請以最新公告為準；工資不得低於此標準。`
        : `勞動部公告自 ${minimum.from} 起每小時最低工資為 NT$${minimum.hourly}（請以最新公告為準）。工資不得低於此標準。`,
      legalBasis: ["勞基法 §21"],
      suggestion: `時薪調至 NT$${minimum.hourly} 以上。`,
      referLawyer: true,
      params: { hourly: lowest, minWage: minimum.hourly },
    });
  }
  return findings;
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
// The amount converts to a high rate, but the text around it may waive, cap or withdraw it.
function askToConfirm(finding: RiskFinding, copy: { id: string; what: string }): RiskFinding {
  return {
    ...finding, id: copy.id, level: "yellow", referLawyer: false,
    title: `請確認：金額換算${copy.what}`,
    detail: `契約裡有刪除、免收、上限、附條件或另行約定之類的文字，這筆金額不一定是現行約定。若確實適用：${finding.detail}`,
  };
}

function runExtractedRules(sentences: string[]): RiskFinding[] {
  const check = (templateId: string, values: Record<string, string>) =>
    runRiskCheck({ templateId, values, fullText: "" });
  const findings: RiskFinding[] = [];

  const statedLoan = findLoanRate(sentences);
  const statedPenalty = findDailyPenalty(sentences);
  const money = findMoneyRates(sentences, findNumbers, ONE_TIME, { loan: statedLoan?.rate ?? null, penalty: statedPenalty });
  // An amount that may not be the current deal is added to a stated percentage, never put in its place.
  type Rate = { rate: number; from?: string; hedged?: boolean };
  const report = (stated: Rate | null, money: Rate | null, rule: (rate: string) => RiskFinding[], unclear: { id: string; what: (rate: number) => string }) => {
    for (const found of money && !money.hedged ? [money] : [stated, money]) {
      if (!found) continue;
      const note = found.from ? `（由${found.from} 換算）` : "";
      findings.push(...rule(String(found.rate))
        .map((f) => found.hedged ? askToConfirm(f, { id: unclear.id, what: unclear.what(found.rate) }) : f)
        .map((f) => ({ ...f, detail: f.detail + note })));
    }
  };
  report(statedLoan, money.loan, (rate) => check("loan", { rate }),
    { id: "loan-rate-unclear", what: (rate) => `年利率 ${rate}%` });
  report(statedPenalty === null ? null : { rate: statedPenalty }, money.penalty, (rate) => check("freelance", { penalty_rate: rate }),
    { id: "penalty-rate-unclear", what: (rate) => `違約金 ${rate}%/日` });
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
  base.push(...runExtractedRules(normalized.split(/[。;!?\r\n]+/)), ...checkWages(normalized));
  base.push(...checkLaborText(normalized), ...checkLeaseText(normalized, findNumbers));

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
