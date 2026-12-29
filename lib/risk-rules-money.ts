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
// ("手續費免收", "修改以三次為限", "著作權一次性移轉") never hide a stated rate.
const INTEREST_WORD = /利息|計息|[無免零]息/;
const FINE_WORD = /違約金|罰款|罰金|扣罰|計罰/;
const SUPERSEDED = /舊約|舊合約|舊契約|原約|草案|曾[約規][定訂]/;
const STILL_APPLIES = /仍(?:然|舊|繼續)?(?:適用|有效|沿用)|繼續(?:適用|有效|沿用)|維持不變|沿用/;
const ENDED = /不再|不予|不適用|不沿用|停止|終止|廢止|失效|無效|取代|作廢/;
const NEW_DEAL = /新約|新契約|新合約|換約|改訂|改定|本次|本季/;
const HEARSAY = /主張|聲稱|舉例|例如/;
// The part of a sentence that is the current deal. A replaced agreement also takes the clauses around
// it with it, until the sentence turns to the new one ("舊約設有上限,惟本次換約已取消").
function currentPart(sentence: string): string {
  let kept: string[] = [];
  let old = false;
  for (const clause of sentence.split(",")) {
    if (!SUPERSEDED.test(clause)) {
      old &&= !NEW_DEAL.test(clause);
      if (!old) kept.push(clause);
    } else if (/是否|^(?:如|若|倘)/.test(clause)) return "";
    else if (ENDED.test(clause)) continue; // "舊約不再適用": what remains is the new deal
    else if (STILL_APPLIES.test(clause)) kept.push(clause);
    else {
      kept = [];
      old = true;
    }
  }
  return kept.join(",");
}
const NOT_AGREED = new RegExp(`其後|^前${COUNT}個?[月期]|^自第${COUNT}(?:個月|月|期)起(?!仍)|${COUNT}(?:個月|期|次)為止`);
const summed = (clause: string) => {
  const at = clause.search(/總計|合計|累計/);
  return at >= 0 && sameCharge(clause) && /[元圓%]/.test(clause.slice(at));
};
const FORBIDDEN = new RegExp(`(?:不得|並無)(?:另行|另|再|向乙方|按月|按日){0,2}(?:收取|計收|加計|請求)?(?:任何|前項|上開)?(?:每月|每日)?${CHARGE}|不得(?:向乙方)?(?:收取|計收|計罰|計息|加計)$`);
const LIMITED = /最高|不超過|不得超過|不得逾|為限|上限|至多|僅|只/;
const NO_LIMIT = /(?:不設|未設|並無|無|沒有|不訂|未訂)(?:任何|最高|金額|總額){0,2}(?:上限|限額|限制)|(?:不|不是|並非|非)以[^,]{1,12}為限|不受[^,]{0,12}(?:上限|限制)/g;
// A limit without a subject of its own ("但以五日為限") continues the clause before it.
const sameCharge = (clause: string) => INTEREST_WORD.test(clause) || FINE_WORD.test(clause) ||
  /^(?:但|惟|且|並|合計|總計|累計|總額|最高|至多|以|僅|只|不超過|不得超過|不得逾|上限)/.test(clause);
const limited = (clause: string) => sameCharge(clause) && !/免收|免付|免除|減免/.test(clause) && LIMITED.test(clause) && LIMIT_SCOPE.test(clause) && !LOAN_TERM.test(clause);
const LIMIT_SCOPE = new RegExp(`${CHARGE}|百分之|收取|計收|計罰|元|圓|%|${COUNT}(?:個月|期|次|日|天)`);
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
const PENALTY_CAPPED = /(?:違約金|罰款|罰金)[^,]{0,24}(?:為限|上限|不超過|不得超過|不得逾|最高|至多|封頂|累計[至達][^,]{0,16}(?:[元圓%成]|百分之))/;
const ONCE = /單次|一次性|一次給付|一次計|一次為限|[僅只][^,]{0,16}[一乙][次回]|不逐日|不按日/;
const NOT_ONCE = /亦非|並非|不是|非屬|非為|非一次|非單次|不同意|是否/;
const chargedOnce = (clause: string) => FINE_WORD.test(clause) && ONCE.test(clause) && !NOT_ONCE.test(clause);
// "一次性", "僅計一次", "不按日累計": nothing but the one-time wording itself, so it qualifies the fine before it.
const BARE_ONCE = /^[且並但惟均係屬為以僅只採計收算扣罰之方式給付取累加處理全案整不另按逐日一次性限重複連續]{1,20}$/;

// Free wording for a full waiver: it must name the charge, waive it, and say it is all of it.
const WAIVES = /免收|免付|免除|免予|免繳|免負|豁免|拋棄|放棄|無須|無需|毋庸|不另計|作廢|吸收|歸零/;
const WHOLE = /全部|全數|全額|一切|任何|所有|悉數|一律|概[予不]|完全/;
const NO_INTEREST = /(?:改採|改以|改為|採|以|為|屬|係|適用)[^,]{0,6}[無免零]息/;
const NOT_FULL = new RegExp(`前${COUNT}個?[月期週周]|第${COUNT}|首[月期週日]|部分|[\\d一二兩三四五六七八九]成|減半|折|如|若|倘|期[內間]|寬限|` +
  "僅於|始免|當日|不同意|未同意|不得|不適用|不再[適沿援]用|不予[減免]|並非|非屬|過往|常[有見採]|之例|慣例|無涉|另一|另案|他案|其他|員工|股東|是否|[遲逾][延期]利?息|不可抗力|歸責|天災");
const CONDITION = /^(?:乙方|但|惟)?(?:如|若|倘|遇)|[者時]$|期[內間]$|不可抗力|歸責|天災/;
// Being late is what the fine is for, so "乙方逾期者,罰款以 1,000 元為上限" is not a conditional cap.
const LATE = /逾期|遲延|延遲|延誤|逾一日|違約/;
const conditional = (clause: string) => CONDITION.test(clause) &&
  (!LATE.test(clause) || /不可抗力|不可歸責|天災/.test(clause));
// The clauses that hold in every case: those before a condition found at or after `from`.
const unconditional = (clauses: string[], from = 0) => {
  const at = clauses.findIndex((clause, i) => i >= from && conditional(clause));
  return at < 0 ? clauses : clauses.slice(0, at);
};
const TAKEN_BACK = /^(?:但|惟)[^,]{0,20}(?:不在此限|恢復|仍應計|仍須計|仍按|照計)|為條件|為前提/;

// A cap or one-time wording on another penalty (early termination, confidentiality…) says nothing about the late fine.
const OTHER_PENALTY = /解約|終止|解除|提前|保密|競業|轉包|轉讓|轉租|中途|瑕疵|侵權/;
const aboutLateness = (clause: string, i: number, all: string[]) => !OTHER_PENALTY.test(clause) &&
  !(i > 0 && /[者時]$/.test(all[i - 1]) && OTHER_PENALTY.test(all[i - 1]));

// "A,例如 B": A is agreed, B is not. "A,以上僅為舉例": neither is.
const EXAMPLE_ABOVE = /^(?:以上|上述|上開|前述|前開|前揭|此|係|皆|均|僅|純)/;
// "例如未按時交付圖說": the example is about something else, not the amounts that follow.
const OTHER_EXAMPLE = /例如(?!以下|下列|下述|如下)[^,\d]{2,}$/;
const agreedPart = (sentence: string) => {
  const clauses = sentence.split(",").filter((clause) => !OTHER_EXAMPLE.test(clause));
  const from = clauses.findIndex((clause) => HEARSAY.test(clause));
  if (from >= 0 && EXAMPLE_ABOVE.test(clauses[from])) return "";
  return (from < 0 ? clauses : clauses.slice(0, from)).join(",");
};

const uncertain = (clause: string) => NOT_AGREED.test(clause) || summed(clause) || FORBIDDEN.test(clause) ||
  limited(clause.replace(NO_LIMIT, ""));
// "違約金不設上限" is the opposite of a cap; "不設上限,但最高以總價 20% 為限" still has one.
const capped = (sentence: string) => {
  const rest = sentence.replace(NO_LIMIT, "");
  return unconditional(rest.split(",")).filter(aboutLateness).some((clause) =>
    PENALTY_CAPPED.test(clause) || chargedOnce(clause) || (rest !== sentence && limited(clause)));
};
const waivesInterest = (clause: string) => INTEREST_WAIVED.test(clause) || (!NOT_FULL.test(clause) &&
  (NO_INTEREST.test(clause) || (INTEREST_WORD.test(clause) && WAIVES.test(clause) && WHOLE.test(clause))));
const waivesFine = (clause: string) => PENALTY_WAIVED.test(clause) || (!NOT_FULL.test(clause) && !OTHER_PENALTY.test(clause) &&
  FINE_WORD.test(clause) && WAIVES.test(clause) && WHOLE.test(clause));
// "若如期清償,並完成結算,利息免收" is a conditional discount: the stated rate still applies otherwise.
const waived = (sentences: string[], waives: (clause: string) => boolean) => sentences.some((sentence) => {
  const clauses = sentence.split(",");
  if (clauses.some((clause) => TAKEN_BACK.test(clause))) return false;
  return unconditional(clauses).some(waives);
});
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

// The rules above know common ways to say "waived", "capped" or "replaced"; contracts have endless others.
// When the text near the amount hedges in any way, the caller asks the reader to confirm instead of asserting.
const NOT_REAL = /刪除|無效|無涉|牴觸|不生|失其效力|未成立|未來|尚未|未就|未定案|草稿|初擬|擬|參考|原載|載為|載有|譯本|他案|舊|曾|原約|沿革|另行/;
const NOT_THE_DEAL = new RegExp("未定案|草稿|初擬|無拘束力|不具(?:法律)?拘束力|(?:無|未|未達成|尚未|未予)(?:達成)?合意|婉拒|" +
  "未(?:予)?(?:採用|採納|援引|同意)|(?:早[於已]|業[已於]|已於)[^,]{0,10}清償|與(?:他人|第三人)[^,]{0,4}(?:簽訂|約定)|(?:全條|本條|該條|全文)[^,]{0,8}刪除");
const LESSENED = /免|減|並非|不再|不計|不課|概不|上限|為限|為準|一次|乙次|終結|其餘/;
const SUPPOSING = /日後|倘|若|如(?!期|下|數|實|上)|待|除外|除非|不在此限/;
// Handling and service fees are left out on purpose: added to a loan they are a usual way to disguise interest (民法 §206).
const OTHER_DEBT = /代墊|墊付|貨款|租金|租賃費|維修費|押金|保證金|報酬|價金|工資|醫療費|學費|積欠|尚欠|前欠|賠償|稅/;
const POINTS_BACK = /該|此[項筆]|本罰|前[開揭述]|上[開述]|以上|其中|差額|多出|逾額|罰則/;
const ENDS_IN_MONEY = /[元圓]整?$/;
function hedged(sentences: string[], charge: RegExp): boolean {
  let afterMoney = false;
  return sentences.some((sentence) => {
    const clauses = sentence.replace(NO_LIMIT, "").split(",");
    const at = clauses.findIndex((clause) => ENDS_IN_MONEY.test(clause));
    const near = afterMoney || at >= 0;
    afterMoney = at >= 0;
    if (near && NOT_THE_DEAL.test(sentence)) return true;
    let aboutCharge = false; // stays on for the rest of the sentence: "本罰款不問日數,僅計收一次"
    return clauses.some((clause, i) => {
      aboutCharge ||= (charge.test(clause) && !ENDS_IN_MONEY.test(clause)) || (near && POINTS_BACK.test(clause));
      const supposing = SUPPOSING.test(clause) && !LATE.test(clause);
      if (i < at && (supposing || NOT_REAL.test(clause))) return true;
      return aboutCharge && (supposing || NOT_REAL.test(clause) || LESSENED.test(clause) ||
        (POINTS_BACK.test(clause) && OTHER_DEBT.test(clause)));
    });
  });
}

export function findMoneyRates(all: string[], findNumbers: FindNumbers, oneTime: RegExp,
  stated: { loan: number | null; penalty: number | null } = { loan: null, penalty: null }): {
  loan: (MoneyRate & { hedged: boolean }) | null; penalty: (MoneyRate & { hedged: boolean }) | null;
} {
  const sentences = all.map((sentence) => currentPart(agreedPart(sentence))); // every scan below shares this list: amounts, rates, waivers and caps
  const principal = waived(sentences, waivesInterest) ? null : uniqueBase(sentences, LOAN_BASE, findNumbers);
  const price = waived(sentences, waivesFine) || sentences.some(capped) ? null : uniqueBase(sentences, PRICE_BASE, findNumbers);
  let loan: MoneyRate | null = null;
  let penalty: MoneyRate | null = null;

  for (const sentence of sentences) {
    const clauses = sentence.split(",");
    // A discount after "若…" does not change the rate stated before it.
    const always = unconditional(clauses, clauses.findIndex((clause) => FINE_WORD.test(clause) || INTEREST_WORD.test(clause)) + 1);
    if (always.filter(aboutLateness).some(uncertain)) continue;
    const daysRaw = clauses.map((clause) => clause.match(PERIOD_DAYS)?.[1]).filter((v): v is string => Boolean(v));
    const days = daysRaw.length === 1 ? amount(daysRaw[0], findNumbers) : null;
    // onceFrom[i]: some clause from i onwards calls the fine one-time. Built backwards to stay linear.
    const onceFrom: boolean[] = [];
    for (let i = price === null ? -1 : always.length - 1; i >= 0; i--) {
      onceFrom[i] = Boolean(onceFrom[i + 1]) || (aboutLateness(clauses[i], i, clauses) &&
        oneTime.test(clauses[i]) && !NOT_ONCE.test(clauses[i]) && (FINE_WORD.test(clauses[i]) || BARE_ONCE.test(clauses[i])));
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
  return {
    loan: loan && { ...loan, hedged: hedged(all, INTEREST_WORD) },
    penalty: penalty && { ...penalty, hedged: hedged(all, FINE_WORD) },
  };
}
