// Money-based rates: accept only complete, explicitly listed clauses. The caller
// passes normalized sentences and its existing Chinese/Arabic number parser.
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
  { period: 52, pattern: new RegExp(`^(?:每週利息|每周利息|利息每週|利息每周)${CURRENCY}${NUMBER}${YUAN}(?:整)?$`) },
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
// An unqualified amount in these contexts is not an agreed recurring charge.
const UNCERTAIN = /不得|並無|最高|不超過|為限|上限|僅|只|前三個月|其後|自第[\d一二兩三四五六七八九十]{1,3}(?:個月|月|期)起|為止|主張|聲稱|原約定|舊約|原約|草案|總計|合計|累計|舉例|例如/;
// Any later sentence may waive the charge or cap its total, so these are checked on the whole text.
const WAIVED = /免收|免付|免計|免除|免息|無息|不計息|不收|不予計收|不予收取|停止計收/;
const CAPPED = /(?:違約金|罰款|罰金).{0,40}(?:為限|上限|不超過|不得超過|不得逾|最高|至多|封頂)/;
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
      const value = amount(match[1], findNumbers);
      if (value === null || (found !== null && found !== value)) return null;
      found = value;
    }
  }
  return found;
}

function higher(best: MoneyRate | null, rate: number, from: string): MoneyRate | null {
  if (!Number.isFinite(rate) || rate <= 0) return best;
  const next = { rate: round(rate), from };
  return !best || next.rate > best.rate ? next : best;
}

export function findMoneyRates(sentences: string[], findNumbers: FindNumbers): {
  loan: MoneyRate | null; penalty: MoneyRate | null;
} {
  if (sentences.some((s) => WAIVED.test(s))) return { loan: null, penalty: null };
  const principal = uniqueBase(sentences, LOAN_BASE, findNumbers);
  const price = sentences.some((s) => CAPPED.test(s)) ? null : uniqueBase(sentences, PRICE_BASE, findNumbers);
  let loan: MoneyRate | null = null;
  let penalty: MoneyRate | null = null;

  for (const sentence of sentences) {
    if (UNCERTAIN.test(sentence)) continue;
    const clauses = sentence.split(",");
    const daysRaw = clauses.map((clause) => clause.match(PERIOD_DAYS)?.[1]).filter((v): v is string => Boolean(v));
    const days = daysRaw.length === 1 ? amount(daysRaw[0], findNumbers) : null;
    for (const clause of clauses) {
      if (principal !== null) {
        for (const { period, pattern } of INTEREST) {
          const match = clause.match(pattern);
          if (!match) continue;
          const value = amount(match[1], findNumbers);
          if (value !== null) loan = higher(loan, value / principal * 100 * period, clause);
        }
        const periodInterest = clause.match(PERIOD_INTEREST);
        if (days !== null && Number.isInteger(days) && days > 0 && periodInterest) {
          const value = amount(periodInterest[1], findNumbers);
          if (value !== null) loan = higher(loan, value / principal * 100 * 365 / days, `每${days}日一期、${clause}`);
        }
        const repayment = clause.match(REPAYMENT);
        if (repayment) {
          const months = amount(repayment[1], findNumbers);
          const value = amount(repayment[2], findNumbers);
          if (months !== null && value !== null) loan = higher(loan, (value - principal) / principal * 100 * 12 / months, clause);
        }
      }
      if (price !== null) {
        const match = clause.match(PENALTY);
        const value = match ? amount(match[1], findNumbers) : null;
        if (value !== null) penalty = higher(penalty, value / price * 100, clause);
      }
    }
  }
  return { loan, penalty };
}
