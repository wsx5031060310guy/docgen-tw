// Money clauses have unlimited ways to waive, cap, replace or qualify a charge.
// Convert stated amounts literally; the caller always asks the reader to confirm
// the applicable agreement instead of inferring it from exception wording.
type NumberHit = { value: number; start: number; end: number };
type FindNumbers = (text: string) => NumberHit[];
export type MoneyRate = { rate: number; from: string };

const NUMBER = "([\\d.零〇○一壹二貳兩三參叁四肆五伍六陸七柒八捌九玖十拾百佰千仟萬億兆點]{1,24})";
const CURRENCY = "(?:新[臺台]幣|NT\\$)?";
const YUAN = "(?:元|圓)";
const LOAN_BASE = new RegExp(`(?:借款本金|借款|借貸|貸與|本金)${CURRENCY}${NUMBER}${YUAN}(?:整)?`, "g");
// A late penalty counts against whichever is stated nearest: the price or the principal.
const PRICE_BASE = new RegExp(`(?:借款本金|借款|借貸|貸與|本金|報酬總額|總報酬|報酬|總價|價金|承攬總額)${CURRENCY}${NUMBER}${YUAN}(?:整)?`, "g");
// An instalment (「每月償還本金 5,000 元」「第一期報酬」) is not the whole amount, unless nothing else is stated.
const INSTALMENT = /(?:還|清償|(?:第[^,]{1,4}期|每[月期週周年])[^,元圓]{0,20})[之的]?(?:借款)?$/;
const INTEREST = [
  { period: 12, pattern: new RegExp(`(?:每月利息|月付利息|月息|利息每個?月)${CURRENCY}${NUMBER}${YUAN}(?:整)?`, "g") },
  { period: 365 / 7, pattern: new RegExp(`(?:每週利息|每周利息|利息每週|利息每周)${CURRENCY}${NUMBER}${YUAN}(?:整)?`, "g") },
  { period: 365, pattern: new RegExp(`(?:日息|每日利息|利息每日)${CURRENCY}${NUMBER}${YUAN}(?:整)?`, "g") },
  { period: 12, pattern: new RegExp(`甲方預扣第一個月利息${CURRENCY}${NUMBER}${YUAN}(?:整)?`, "g") },
  { period: 12, pattern: new RegExp(`利息:每個?月${CURRENCY}${NUMBER}(?:${YUAN}|(?=$|,|\\((?!日)))`, "g") }, // not 「利息：每月 20 日支付」
];
// 「每萬元月息 50 元」 is charged per 10,000, whatever the whole loan is.
const PER_UNIT = new RegExp(`每${CURRENCY}${NUMBER}${YUAN}(?:之?(?:借款|本金))?[之的]?,?[每按]?$`);
// 「按日息 1,000 元計付違約金」: the amount is named a penalty, so report it as one.
const PENALTY_BEFORE = /違約金(?:之?計算)?[為按以依]?每?$/;
const PENALTY_AFTER = /^(?:計[付收算]?|支付|給付|作為|充作|視為|為)(?:逾期|遲延)?違約金/;
const PERIOD = new RegExp(`每(半|${NUMBER})?個?(日|天|週|周|星期|月|季|年)為一期`, "g");
const PER_YEAR: Record<string, number> = { 日: 365, 天: 365, 週: 365 / 7, 周: 365 / 7, 星期: 365 / 7, 月: 12, 季: 4, 年: 1 };
const CHANGE = new RegExp(`^(?:零?${NUMBER}角)?(?:零?${NUMBER}分)?`); // the 「5 角」 of 「8 元 5 角」
const PERIOD_INTEREST = new RegExp(`每期利息${CURRENCY}${NUMBER}${YUAN}(?:整)?`, "g");
const REPAYMENT = new RegExp(`(?:${NUMBER}年[又零]?)?${NUMBER}個月後應(?:償還|返還)${CURRENCY}${NUMBER}${YUAN}(?:整)?`, "g");
const PENALTY = new RegExp(
  `(?:每逾一日罰款|逾期一日罰款|每日罰款|逾期每日加計違約金|逾期一日扣|每遲延一日應給付違約金)${CURRENCY}${NUMBER}${YUAN}(?:整)?`, "g",
);

function amount(raw: string, findNumbers: FindNumbers): number | null {
  const hits = findNumbers(raw);
  return hits.length === 1 && hits[0].start === 0 && hits[0].end === raw.length && hits[0].value > 0
    ? hits[0].value : null;
}

function baseOf(before: string, whole: number, findNumbers: FindNumbers): number {
  const unit = before.match(PER_UNIT)?.[1];
  return unit ? amount(unit, findNumbers) ?? amount(`一${unit}`, findNumbers) ?? whole : whole;
}

// The amount in capture group `group`, with any 角 and 分 that follow the match.
function yuanIn(clause: string, match: RegExpMatchArray, group: number, findNumbers: FindNumbers): number | null {
  const yuan = amount(match[group], findNumbers);
  if (yuan === null) return null;
  const end = (match.index ?? 0) + match[0].length;
  const [, jiao, fen] = clause.slice(end, end + 10).match(CHANGE) ?? [];
  const change = (jiao ? amount(jiao, findNumbers) ?? 0 : 0) * 10 + (fen ? amount(fen, findNumbers) ?? 0 : 0);
  return Number((yuan + change / 100).toFixed(4));
}

function count(raw: string | undefined, findNumbers: FindNumbers): number | null {
  return !raw || /^[0零〇]$/.test(raw) ? 0 : amount(raw, findNumbers);
}

function lastPeriod(clause: string, findNumbers: FindNumbers): number | null {
  const match = [...clause.matchAll(PERIOD)].pop();
  if (!match) return null;
  const every = match[1] === "半" ? 0.5 : match[1] ? amount(match[1], findNumbers) : 1;
  return every === null ? null : PER_YEAR[match[3]] / every;
}

function lastAmount(sentence: string, pattern: RegExp, findNumbers: FindNumbers, skip?: RegExp): number | null {
  let found: number | null = null;
  for (const match of sentence.matchAll(pattern)) {
    if (skip?.test(sentence.slice(Math.max(0, match.index - 30), match.index))) continue;
    const value = amount(match[1], findNumbers);
    if (value !== null) found = value;
  }
  return found;
}

type Clause = { text: string; sentence: number };

// What each clause refers to: itself, else the nearest earlier then later mention in its sentence, else in the document.
function contexts(clauses: Clause[], own: (number | null)[]): (number | null)[] {
  type Seen = { value: number; sentence: number } | null;
  const scan = (order: number[]) => {
    const near: Seen[] = [];
    let seen: Seen = null;
    for (const i of order) {
      const value = own[i];
      if (value !== null) seen = { value, sentence: clauses[i].sentence };
      near[i] = seen;
    }
    return near;
  };
  const order = clauses.map((_, i) => i);
  const earlier = scan(order);
  const later = scan([...order].reverse());
  return clauses.map(({ sentence }, i) => {
    const local = [earlier[i], later[i]].find((seen) => seen?.sentence === sentence);
    return (local ?? earlier[i] ?? later[i])?.value ?? null;
  });
}

function higher(best: MoneyRate | null, yuan: number, base: number, periods: number, from: string,
  stated: number | null): MoneyRate | null {
  const rate = yuan / base * 100 * periods;
  if (!Number.isFinite(rate) || rate <= 0) return best;
  if (stated !== null) {
    const step = 10 ** -(String(yuan).split(".")[1] ?? "").length;
    if (yuan - base * stated / 100 / periods <= step / 2 + 1e-9) return best;
  }
  // Name the base: with several loans in one document the reader has to see which one was used.
  const next = { rate: Number(rate.toFixed(4)), from: ` ${base.toLocaleString("en-US")} 元、${from}` };
  return !best || next.rate > best.rate ? next : best;
}

export function findMoneyRates(text: string[], findNumbers: FindNumbers,
  stated: { loan: number | null; penalty: number | null } = { loan: null, penalty: null }): {
  loan: MoneyRate | null; penalty: MoneyRate | null;
} {
  const clauses = text.flatMap((whole, sentence) => whole.split(",").map((part) => ({ text: part, sentence })));
  const bases = (pattern: RegExp) => {
    const whole = clauses.map((clause) => lastAmount(clause.text, pattern, findNumbers, INSTALMENT));
    return contexts(clauses, whole.some((value) => value !== null) ? whole
      : clauses.map((clause) => lastAmount(clause.text, pattern, findNumbers)));
  };
  const principals = bases(LOAN_BASE);
  const prices = bases(PRICE_BASE);
  const periods = contexts(clauses, clauses.map((clause) => lastPeriod(clause.text, findNumbers)));
  let loan: MoneyRate | null = null;
  let penalty: MoneyRate | null = null;

  for (let i = 0; i < clauses.length; i++) {
    const principal = principals[i];
    const price = prices[i];
    const perYear = periods[i];
    const clause = clauses[i].text;
    const previous = i > 0 && clauses[i - 1].sentence === clauses[i].sentence ? `${clauses[i - 1].text.slice(-40)},` : "";
    const before = (at: number) => (at > 40 ? "" : previous) + clause.slice(Math.max(0, at - 40), at); // 「每 10,000 元，月息 50 元」
    if (principal !== null) {
      for (const { period, pattern } of INTEREST) {
        for (const match of clause.matchAll(pattern)) {
          const yuan = yuanIn(clause, match, 1, findNumbers);
          const end = match.index + match[0].length;
          if (yuan === null) continue;
          const base = baseOf(before(match.index), principal, findNumbers);
          if (PENALTY_BEFORE.test(before(match.index)) || PENALTY_AFTER.test(clause.slice(end, end + 20).replace(CHANGE, ""))) {
            penalty = higher(penalty, yuan * period / 365, base, 1, match[0], stated.penalty);
          } else loan = higher(loan, yuan, base, period, match[0], stated.loan);
        }
      }
      if (perYear !== null) {
        for (const match of clause.matchAll(PERIOD_INTEREST)) {
          const yuan = yuanIn(clause, match, 1, findNumbers);
          if (yuan !== null) loan = higher(loan, yuan, baseOf(before(match.index), principal, findNumbers), perYear, `一年 ${Number(perYear.toFixed(1))} 期、${match[0]}`, stated.loan);
        }
      }
      for (const match of clause.matchAll(REPAYMENT)) {
        const years = count(match[1], findNumbers);
        const months = count(match[2], findNumbers);
        const due = yuanIn(clause, match, 3, findNumbers);
        if (years !== null && months !== null && due !== null) {
          loan = higher(loan, due - principal, principal, 12 / (years * 12 + months), match[0], stated.loan);
        }
      }
    }
    if (price !== null) {
      for (const match of clause.matchAll(PENALTY)) {
        const yuan = yuanIn(clause, match, 1, findNumbers);
        if (yuan !== null) penalty = higher(penalty, yuan, baseOf(before(match.index), price, findNumbers), 1, match[0], stated.penalty);
      }
    }
  }
  return { loan, penalty };
}
