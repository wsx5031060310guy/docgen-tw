// Money-based rates: accept only complete, explicitly listed clauses. The caller
// passes normalized sentences, its Chinese/Arabic number parser and its one-time-fine pattern.
type NumberHit = { value: number; start: number; end: number };
type FindNumbers = (text: string) => NumberHit[];
export type MoneyRate = { rate: number; from: string };

const NUMBER = "([\\d.零〇○一壹二貳兩三參叁四肆五伍六陸七柒八捌九玖十拾百佰千仟萬億兆點]{1,24})";
const CURRENCY = "(?:新[臺台]幣|NT\\$)?";
const YUAN = "(?:元|圓)";
const LOAN_BASE = new RegExp(`^(?:另|再)?(?:借款本金|借款|借貸|貸與|本金)${CURRENCY}${NUMBER}${YUAN}(?:整)?$`);
const PRICE_BASE = new RegExp(`^(?:另|再)?(?:報酬總額|總報酬|報酬|總價|價金|承攬總額)${CURRENCY}${NUMBER}${YUAN}(?:整)?$`);
const INTEREST = [
  { period: 12, pattern: new RegExp(`^(?:每月利息|月付利息|月息|利息每個?月)${CURRENCY}${NUMBER}${YUAN}(?:整)?$`) },
  { period: 365 / 7, pattern: new RegExp(`^(?:每週利息|每周利息|利息每週|利息每周)${CURRENCY}${NUMBER}${YUAN}(?:整)?$`) },
  { period: 365, pattern: new RegExp(`^(?:日息|每日利息|利息每日)${CURRENCY}${NUMBER}${YUAN}(?:整)?$`) },
  { period: 12, pattern: new RegExp(`^甲方預扣第一個月利息${CURRENCY}${NUMBER}${YUAN}(?:整)?$`) },
  { period: 12, pattern: new RegExp(`^利息:每個?月${NUMBER}$`) },
];
const PERIOD_DAYS = new RegExp(`^每${NUMBER}日為一期$`);
const PERIOD_INTEREST = new RegExp(`^每期利息${CURRENCY}${NUMBER}${YUAN}(?:整)?$`);
const REPAYMENT = new RegExp(`^${NUMBER}個月後應(?:償還|返還)${CURRENCY}${NUMBER}${YUAN}(?:整)?$`);
const PENALTY = new RegExp(
  `^(?:每逾一日罰款|逾期一日罰款|每日罰款|逾期每日加計違約金|逾期一日扣|每遲延一日應給付違約金)${CURRENCY}${NUMBER}${YUAN}(?:整)?$`,
);
const COUNT = "[\\d一二兩三四五六七八九十]{1,3}";
const CHARGE = "(?:利息|違約金|罰款|罰金)";
const WAIVE = "(?:免收|免付|免計|免除|不收|不計|不予計收|不予收取|停止計收)";
const AGREE = "(?:雙方同意|雙方約定|甲方同意)?";
// Every quieting phrase is listed and tied to the charge itself, so that unrelated terms
// ("手續費免收", "乙方不得轉讓本契約") never hide a stated rate.
const SUPERSEDED = /舊約|原約|草案/;
const STILL_APPLIES = /仍(?:然|舊|繼續)?(?:適用|有效|沿用)|繼續(?:適用|有效|沿用)|維持不變|沿用/;
const ENDED = /不再|不予|不適用|不沿用|停止|終止|廢止|失效|無效|取代|是否|^(?:如|若|倘)/;
const HEARSAY = /主張|聲稱|舉例|例如/;
// Wording about a replaced agreement counts only when the same clause says it still applies.
const inForce = (sentence: string) => sentence.split(",").every((clause) =>
  !SUPERSEDED.test(clause) || (STILL_APPLIES.test(clause) && !ENDED.test(clause)));
const NOT_AGREED = new RegExp(`其後|^前${COUNT}個?[月期]|^自第${COUNT}(?:個月|月|期)起|${COUNT}(?:個月|期|次)為止`);
const summed = (clause: string) => {
  const at = clause.search(/總計|合計|累計/);
  return at >= 0 && /[元圓%]/.test(clause.slice(at));
};
const FORBIDDEN = new RegExp(`(?:不得|並無)(?:另行|另|再|向乙方|按月|按日){0,2}(?:收取|計收|加計|請求)?(?:任何|前項|上開)?(?:每月|每日)?${CHARGE}|不得(?:向乙方)?(?:收取|計收|計罰|計息|加計)$`);
const LIMITED = /最高|不超過|不得超過|不得逾|為限|上限|至多|僅|只/;
const NO_LIMIT = /(?:不設|未設|並無|無|沒有|不訂|未訂)(?:任何|最高|金額){0,2}(?:上限|限額|限制)|不以[^,]{1,12}為限|不受[^,]{0,12}(?:上限|限制)/g;
const limited = (clause: string) => LIMITED.test(clause) && LIMIT_SCOPE.test(clause) && !LOAN_TERM.test(clause);
const LIMIT_SCOPE = new RegExp(`${CHARGE}|收取|計收|計罰|元|圓|%|${COUNT}(?:個月|期|次|日|天)`);
const LOAN_TERM = /^(?:借款|還款|清償)?期[間限]/;
// Only a full waiver counts: "前三個月利息免收" still leaves the stated rate for the other months.
const INTEREST_WAIVED = new RegExp(
  `^${AGREE}(?:(?:本借款|本件借款|借款|前項|上開)之?)?利息(?:部分)?(?:全部|全數|全額|一律|均)?${WAIVE}$|` +
  `^${AGREE}${WAIVE}(?:全部|一切)?利息$|` +
  `^${AGREE}(?:本借款|本件借款|借款)?(?:改為|變更為|為|係|屬)?(?:無息|免息|不計息)(?:借款|借貸)?$`,
);
const PENALTY_WAIVED = new RegExp(
  `^${AGREE}(?:(?:前項|上開|逾期)之?)?(?:違約金|罰款|罰金)(?:部分)?(?:全部|全數|全額|一律|均)?${WAIVE}$|^${AGREE}${WAIVE}(?:全部|一切)?(?:違約金|罰款|罰金)$`,
);
const PENALTY_CAPPED = /(?:違約金|罰款|罰金)[^,]{0,24}(?:為限|上限|不超過|不得超過|不得逾|最高|至多|封頂|累計至[^,]{0,16}[元圓%])/;
const PENALTY_ONCE = /(?:違約金|罰款|罰金)[^,]{0,8}(?:一次性|以一次計|以一次為限|僅收一次|不按日)/;
const CONDITION = /^(?:乙方)?(?:如|若|倘)|[者時]$/;

// A cap or one-time wording on another penalty (early termination, confidentiality…) says nothing about the late fine.
const OTHER_PENALTY = /解約|終止|解除|提前|保密|競業|轉包|轉讓|轉租|中途|瑕疵|侵權/;
const aboutLateness = (clause: string, i: number, all: string[]) => !OTHER_PENALTY.test(clause) &&
  !(i > 0 && /[者時]$/.test(all[i - 1]) && OTHER_PENALTY.test(all[i - 1]));

// "A,例如 B": A is agreed, B is not. "A,以上僅為舉例": neither is.
const EXAMPLE_ABOVE = /^(?:以上|上述|上開|前述|前開|前揭|此|係|皆|均|僅|純)/;
const agreedPart = (sentence: string) => {
  const clauses = sentence.split(",");
  const from = clauses.findIndex((clause) => HEARSAY.test(clause));
  if (from >= 0 && EXAMPLE_ABOVE.test(clauses[from])) return "";
  return from < 0 ? sentence : clauses.slice(0, from).join(",");
};

const uncertain = (clause: string) => NOT_AGREED.test(clause) || summed(clause) || FORBIDDEN.test(clause) ||
  limited(clause.replace(NO_LIMIT, ""));
// "違約金不設上限" is the opposite of a cap; "不設上限,但最高以總價 20% 為限" still has one.
const capped = (sentence: string) => {
  const rest = sentence.replace(NO_LIMIT, "");
  return rest.split(",").filter(aboutLateness).some((clause) =>
    PENALTY_CAPPED.test(clause) || PENALTY_ONCE.test(clause) || (rest !== sentence && limited(clause)));
};
// "如期清償者，利息免收" is a conditional discount: the stated rate still applies otherwise.
const waives = (sentences: string[], pattern: RegExp) => sentences.some((s) =>
  s.split(",").some((clause, i, all) => pattern.test(clause) && !(i > 0 && CONDITION.test(all[i - 1]))));
const round = (value: number) => Number(value.toFixed(4));

function amount(raw: string, findNumbers: FindNumbers): number | null {
  const hits = findNumbers(raw);
  return hits.length === 1 && hits[0].start === 0 && hits[0].end === raw.length && hits[0].value > 0
    ? hits[0].value : null;
}

function uniqueBase(sentences: string[], pattern: RegExp, findNumbers: FindNumbers): number | null {
  let found: number | null = null;
  for (const sentence of sentences) {
    for (const clause of sentence.split(",")) {
      const match = clause.match(pattern);
      if (!match) continue;
      const value = /^[另再]/.test(clause) ? null : amount(match[1], findNumbers); // a second loan, even of the same size
      if (value === null || (found !== null && found !== value)) return null;
      found = value;
    }
  }
  return found;
}

// stated: the percentage the contract itself gives. 16% of 50,000 is 666.666… a month, so 666.67 and
// 667 are that same rate rounded to the digits shown; anything further off is a separate, higher charge.
function higher(best: MoneyRate | null, yuan: number, base: number, periods: number, from: string, stated: number | null): MoneyRate | null {
  const rate = yuan / base * 100 * periods;
  if (!Number.isFinite(rate) || rate <= 0) return best;
  if (stated !== null) {
    const step = 10 ** -(String(round(yuan)).split(".")[1] ?? "").length;
    if (yuan - base * stated / 100 / periods <= step / 2 + 1e-9) return best;
  }
  const next = { rate: round(rate), from };
  return !best || next.rate > best.rate ? next : best;
}

export function findMoneyRates(all: string[], findNumbers: FindNumbers, oneTime: RegExp,
  stated: { loan: number | null; penalty: number | null } = { loan: null, penalty: null }): {
  loan: MoneyRate | null; penalty: MoneyRate | null;
} {
  const sentences = all.map(agreedPart).filter(inForce); // every scan below shares this list: amounts, rates, waivers and caps
  const principal = waives(sentences, INTEREST_WAIVED) ? null : uniqueBase(sentences, LOAN_BASE, findNumbers);
  const price = waives(sentences, PENALTY_WAIVED) || sentences.some(capped) ? null : uniqueBase(sentences, PRICE_BASE, findNumbers);
  let loan: MoneyRate | null = null;
  let penalty: MoneyRate | null = null;

  for (const sentence of sentences) {
    const clauses = sentence.split(",");
    if (clauses.filter(aboutLateness).some(uncertain)) continue;
    const daysRaw = clauses.map((clause) => clause.match(PERIOD_DAYS)?.[1]).filter((v): v is string => Boolean(v));
    const days = daysRaw.length === 1 ? amount(daysRaw[0], findNumbers) : null;
    // onceFrom[i]: some clause from i onwards calls the fine one-time. Built backwards to stay linear.
    const onceFrom: boolean[] = [];
    for (let i = price === null ? -1 : clauses.length - 1; i >= 0; i--) {
      onceFrom[i] = Boolean(onceFrom[i + 1]) || (aboutLateness(clauses[i], i, clauses) && oneTime.test(clauses[i]) && !/報酬|總價|價金/.test(clauses[i]));
    }
    for (const [i, clause] of clauses.entries()) {
      if (principal !== null) {
        for (const { period, pattern } of INTEREST) {
          const match = clause.match(pattern);
          if (!match) continue;
          const value = amount(match[1], findNumbers);
          if (value !== null) loan = higher(loan, value, principal, period, clause, stated.loan);
        }
        const periodInterest = clause.match(PERIOD_INTEREST);
        if (days !== null && Number.isInteger(days) && days > 0 && periodInterest) {
          const value = amount(periodInterest[1], findNumbers);
          if (value !== null) loan = higher(loan, value, principal, 365 / days, `每${days}日一期、${clause}`, stated.loan);
        }
        const repayment = clause.match(REPAYMENT);
        if (repayment) {
          const months = amount(repayment[1], findNumbers);
          const value = amount(repayment[2], findNumbers);
          if (months !== null && value !== null) loan = higher(loan, value - principal, principal, 12 / months, clause, stated.loan);
        }
      }
      if (price !== null) {
        const match = clause.match(PENALTY);
        const value = match ? amount(match[1], findNumbers) : null;
        if (value !== null && !onceFrom[i]) penalty = higher(penalty, value, price, 1, clause, stated.penalty);
      }
    }
  }
  return { loan, penalty };
}
