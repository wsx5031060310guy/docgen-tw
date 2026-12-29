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
// One vocabulary for both sides: whatever name an amount is stated under, a waiver may use too.
const INTEREST_NAME = "(?:利息|[月日]息)";
const FINE_NAME = "(?:違約金|罰款|罰金|扣款)";
const CHARGE = `(?:${INTEREST_NAME}|${FINE_NAME})`;
const WAIVE = "(?:免收|免付|免計|免除|不收|不計|不予計收|不予收取|停止計收)";
const AGREE = "(?:雙方同意|雙方約定|甲方同意)?";
// Every quieting phrase is listed and tied to the charge itself, so that unrelated terms
// ("手續費免收", "修改以三次為限", "著作權一次性移轉") never hide a stated rate.
const INTEREST_WORD = /利息|計息|[無免零月日]息/;
const FINE_WORD = /違約金|罰款|罰金|扣罰|計罰|扣款|[一每]日扣/;
const SUPERSEDED = /舊約|舊合約|舊契約|原約|草案|曾(?:[約規][定訂]|討論|考慮|提議)/;
const STILL_APPLIES = /仍(?:然|舊|繼續)?(?:適用|有效|沿用)|繼續(?:適用|有效|沿用)|維持不變|沿用/;
const ENDED = /不再|不予|不適用|不沿用|停止|終止|廢止|失效|無效|取代|作廢/;
const NEW_DEAL = /新約|新契約|新合約|換約|改訂|改定|本次|本季/;
// "除前述利息外之所有費用一律免收": what follows is about everything but the charge, so its name must not count.
const EXCEPT_CHARGE = new RegExp(`(?:除(?:了|前[述開揭]|上[述開]|本|該|約定(?:之)?|每[月日]){0,2})?${CHARGE}(?:以)?外(?:[之的]|,?(?=其他|其它|其餘|所有|一切|各[項種類]|任何))`, "g");
const HEARSAY = /主張|聲稱|舉例|例如|例示|範例|示例/;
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
const NOT_AGREED = new RegExp(`其後(?=[^,]*[免不停])|^前${COUNT}個?[月期]|^自第${COUNT}(?:個月|月|期)起(?!仍)|${COUNT}(?:個月|期|次)為止`);
const summed = (clause: string) => {
  const at = clause.search(/總計|合計|累計/);
  return at >= 0 && sameCharge(clause) && /[元圓%]/.test(clause.slice(at));
};
const FORBIDDEN = new RegExp(`(?:不得|並無)(?:另行|另|再|向乙方|按月|按日){0,2}(?:收取|計收|加計|請求)?(?:任何|前項|上開)?(?:每月|每日)?${CHARGE}|不得(?:向乙方)?(?:收取|計收|計罰|計息|加計)$`);
// "除上述利息外不得另收任何利息" forbids anything on top of the agreed charge, not the charge itself.
const ON_TOP = /^除.{1,16}外|以外|另|再|額外|其他|其它/;
const forbidden = (clause: string, i: number, all: string[]) => FORBIDDEN.test(clause) && !ON_TOP.test(clause) && !/^除.+外$/.test(all[i - 1] ?? "");
const LIMITED = /最高|最多|不超過|不得超過|不得逾|為限|上限|至多|僅|只/;
const NO_LIMIT = /(?:不設|未設|並無|無|沒有(?:約定)?|不訂|未訂|未約定|未同意|不同意|不以)(?:任何|最高|金額|總額|違約金|罰款|罰金|扣款|報酬|總價|價金|百分之|以|為|新[臺台]幣|[\d.零〇○一壹二貳兩三參叁四肆五伍六陸七柒八捌九玖十拾百佰千仟萬億兆元圓%成]){0,24}(?:上限|限額|限制|為限)|(?:違約金|罰款|罰金|扣款)(?:總額)?(?:上限|限額|限制)(?:尚未|未|沒有)約定|(?:並非|不是|非)以[^,]{1,12}為限|不受[^,]{0,12}(?:上限|限制)|不(?:作為|構成|視為|等於)[^,]{0,12}(?:上限|限額)/g;
// A limit without a subject of its own ("但以五日為限") continues the clause before it.
const sameCharge = (clause: string) => INTEREST_WORD.test(clause) || FINE_WORD.test(clause) || (!/費|保證金|保固|押金/.test(clause) &&
  /^(?:但|惟|且|並|合計|總計|累計|總額|最高|至多|以|(?:僅|只)(?:以|[^,]{0,12}[收計罰])|不超過|不得超過|不得逾|上限)/.test(clause));
const limited = (clause: string) => sameCharge(clause) && !/免收|免付|免除|減免/.test(clause) && LIMITED.test(clause) && LIMIT_SCOPE.test(clause) && !LOAN_TERM.test(clause);
const LIMIT_SCOPE = new RegExp(`${CHARGE}|百分之|收取|計收|計罰|元|圓|%|${COUNT}(?:個月|期|次|日|天)`);
const LOAN_TERM = /^(?:借款|還款|清償)?期[間限]/;
// Only a full waiver counts: "前三個月利息免收" still leaves the stated rate for the other months.
const INTEREST_WAIVED = new RegExp(
  `^${AGREE}(?:(?:本借款|本件借款|借款|前項|上開)之?)?${INTEREST_NAME}(?:部分(?=全|一律|均))?(?:全部|全數|全額|一律|均)?${WAIVE}$|` +
  `^${AGREE}${WAIVE}(?:全部|一切)?${INTEREST_NAME}$|` +
  `^${AGREE}(?:本借款|本件借款|借款)?(?:改為|變更為|為|係|屬)?(?:無息|免息|不計息)(?:借款|借貸)?$`,
);
const PENALTY_WAIVED = new RegExp(
  `^${AGREE}(?:(?:前項|上開|逾期)之?)?${FINE_NAME}(?:部分(?=全|一律|均))?(?:全部|全數|全額|一律|均)?${WAIVE}$|^${AGREE}${WAIVE}(?:全部|一切)?${FINE_NAME}$`,
);
const PENALTY_CAPPED = /(?:違約金|罰款|罰金|扣款)[^,]{0,24}(?:為限|上限|不超過|不得超過|不得逾|最高|最多|至多|封頂|累計[至達][^,]{0,16}(?:[元圓%成]|百分之))/;
// "違約金每日以 5,000 元為上限" limits one day's fine, not what the days add up to.
const CAPPED_PER_PERIOD = /(?:每[逾滿遲延]{0,2}一?個?[日天週周月期]|[單當][日天])[^,\d總累合共]{0,8}(?:以|為限|上限|不超過|不得超過|不得逾|最高|最多|至多|封頂)/;
// A cap needs a figure: "罰款繳納以匯款為限" limits how it is paid, not how much.
const FIGURE = new RegExp(`[元圓%成倍]|百分之|總價|價金|報酬|${COUNT}(?:次|日|天|期|個月)`);
const totalCap = (clause: string) => FIGURE.test(clause) && !CAPPED_PER_PERIOD.test(clause) && !/[絕並亦]非|不是|非屬/.test(clause);
const ONCE = /單次|一次性|一次給付|一次計|一次為限|[僅只][^,]{0,16}[一乙][次回]|不逐日|不按日/;
const NOT_ONCE = /亦非|並非|不是|非屬|非為|非一次|非單次|不同意|是否/;
const chargedOnce = (clause: string) => FINE_WORD.test(clause) && ONCE.test(clause) && !NOT_ONCE.test(clause);
// "一次性", "僅計一次", "不按日累計": nothing but the one-time wording itself, so it qualifies the fine before it.
const BARE_ONCE = /^[且並但惟均係屬為以僅只採計收算扣罰之方式給付取累加處理全案整不另按逐日一次性限重複連續]{1,20}$/;

// Free wording for a full waiver: it must name the charge, waive it, and say it is all of it.
const WAIVES = /免收|免付|免除|免予|免繳|免負|豁免|拋棄|放棄|無須|無需|毋庸|不另計|作廢|吸收|歸零/;
// "甲方不放棄全部利息請求權", "並未免收全部利息": the opposite of a waiver.
const NOT_WAIVED = /(?:並未|沒有|不|未|非|無)(?:同意|表示|願(?:意)?|曾|予|得|會|因此|因而|據此|可|意圖|主動|視為|視同|代表|構成|等於|意味著?|為|是|有|權|請求|要求|主張){0,4}(?:全部|全數|全額|任何|一切|因[^,]{0,6}而)?(?:免收|免付|免除|免予|免繳|免負|減免|豁免|拋棄|放棄)/g;
const WHOLE = /全部|全數|全額|一切|任何|所有|悉數|一律|概[予不]|完全/;
const NO_INTEREST = /(?:改採|改以|改為|採|以|為|屬|係|適用)[^,]{0,6}[無免零]息/;
const NOT_FULL = new RegExp(`前${COUNT}個?[月期週周]|第${COUNT}|首[月期週日]|部分|[\\d一二兩三四五六七八九]成|減半|折|如|若|倘|期[內間]|寬限|` +
  "僅於|始免|當日|不同意|未同意|不得|不適用|不再[適沿援]用|不予[減免]|並非|非屬|過往|常[有見採]|之例|慣例|無涉|另一|另案|他案|其他|員工|股東|是否|[遲逾][延期]利?息|不可抗力|歸責|天災");
const CONDITION = /^(?:但|惟)?(?:[甲乙]方)?(?:如|若|倘|遇)|[者時]$|期[內間]$|不可抗力|歸責|天災/;
// Being late is what the fine is for, so "乙方逾期者,罰款以 1,000 元為上限" is not a conditional cap.
const LATE = /逾期|遲延|延遲|延誤|逾一日|違約/;
const conditional = (clause: string) => CONDITION.test(clause) &&
  (!LATE.test(clause) || /不可抗力|不可歸責|天災|[日週月]內/.test(clause)); // "逾期二日內補交": a grace period
// The clauses that hold in every case: those before a condition found at or after `from`.
const unconditional = (clauses: string[], from = 0) => {
  const at = clauses.findIndex((clause, i) => i >= from && conditional(clause));
  return at < 0 ? clauses : clauses.slice(0, at);
};
const TAKEN_BACK = /^(?:但|惟)[^,]{0,20}(?:不在此限|恢復|仍應計|仍須計|仍按|照計)|為條件|為前提/;

// "利息全部免收,但僅限前三個月": the waiver itself is limited, so the rate still applies some of the time.
const RESTRICTS = /^(?:但|惟|僅|只|限|以[^,]{0,12}為限)/;
const LIMITS_WAIVER = /^(?:但|惟)?(?:前[開揭述項]|上[開述]|此項?|該項?|本項)[^,]{0,4}(?:免|減|優惠|上限)[^,]{0,6}[僅只限]/;

// A cap or one-time wording on another penalty (early termination, confidentiality…) says nothing about the late fine.
const OTHER_PENALTY = /解約|終止|解除|提前|保密|競業|轉包|轉讓|轉租|中途|瑕疵|侵權/;
const OTHER_CHARGE = /[定訂]金|預付|手續費|管理費|運費|匯費|差旅費|保證金|押金|服務費|帳務費/;
const aboutLateness = (clause: string, i: number, all: string[]) => {
  if (OTHER_PENALTY.test(clause) || (i > 0 && /[者時]$/.test(all[i - 1]) && OTHER_PENALTY.test(all[i - 1]))) return false;
  if (FINE_WORD.test(clause)) return true;
  const named = all.slice(Math.max(0, i - 4), i).filter((before) => FINE_WORD.test(before)).pop(); // "保密違約金,以 1,000 元為上限"
  return named === undefined || !OTHER_PENALTY.test(named);
};

// "A,例如 B": A is agreed, B is not. "A,以上僅為舉例": neither is.
const EXAMPLE_ABOVE = /^(?:以上|上述|上開|前述|前開|前揭|此|係|皆|均|僅|純)/;
// "例如未按時交付圖說": the example is about something else, not the amounts that follow.
const OTHER_EXAMPLE = /例如(?!以下|下列|下述|如下).{2}/;
const otherExample = (clause: string) => OTHER_EXAMPLE.test(clause.split(/[\d元圓]/).pop() ?? ""); // after the last amount
// "以下僅為舉例:" on its own line: the amounts listed under it are part of the example.
const EXAMPLE_HEADING = /^(?:以下|下列|下述|茲)?[^,\d]{0,8}(?:舉例|例示|範例|示例|例如)[^,\d]{0,6}:?$/;
const joinExamples = (text: string[]) => {
  const joined: string[] = [];
  let open = false;
  for (const sentence of text) {
    open &&= ENDS_IN_MONEY.test(sentence);
    if (open) joined[joined.length - 1] += `,${sentence}`;
    else joined.push(sentence);
    open ||= EXAMPLE_HEADING.test(sentence);
  }
  return joined;
};
const agreedPart = (sentence: string) => {
  const clauses = sentence.split(",").filter((clause) => !otherExample(clause));
  const from = clauses.findIndex((clause) => HEARSAY.test(clause));
  if (from >= 0 && EXAMPLE_ABOVE.test(clauses[from])) return "";
  return (from < 0 ? clauses : clauses.slice(0, from)).join(",");
};

// A limit or a running total next to the amount ("以轉帳為限", "已繳利息合計…") may or may not change it: ask, don't drop it.
const restricted = (clause: string) => summed(clause) || limited(clause.replace(NO_LIMIT, ""));
// "違約金不設上限" is the opposite of a cap; "不設上限,但最高以總價 20% 為限" still has one.
const capped = (sentence: string) => {
  const rest = sentence.replace(NO_LIMIT, "");
  const clauses = rest.split(",");
  const fine = clauses.findIndex((clause) => FINE_WORD.test(clause)); // "每逾一日罰款 5,000 元,最高以總價 20% 為限"
  const at = unconditional(clauses).findIndex((clause, i, all) => aboutLateness(clause, i, all) && (chargedOnce(clause) ||
    (totalCap(clause) && (PENALTY_CAPPED.test(clause) || ((rest !== sentence || (fine >= 0 && fine < i && !INTEREST_WORD.test(clause))) && limited(clause))))));
  return at >= 0 && !clauses.slice(at + 1).some((clause) => RESTRICTS.test(clause) && !limited(clause));
};
const waivesInterest = (raw: string, clause = raw.replace(NOT_WAIVED, "")) => INTEREST_WAIVED.test(clause) || (!NOT_FULL.test(clause) &&
  ((NO_INTEREST.test(clause) && !OTHER_DEBT.test(clause) && !OTHER_CHARGE.test(clause)) || (INTEREST_WORD.test(clause) && WAIVES.test(clause) && WHOLE.test(clause))));
const waivesFine = (raw: string, clause = raw.replace(NOT_WAIVED, "")) => PENALTY_WAIVED.test(clause) || (!NOT_FULL.test(clause) && !OTHER_PENALTY.test(clause) &&
  FINE_WORD.test(clause) && WAIVES.test(clause) && WHOLE.test(clause));
// "若如期清償,並完成結算,利息免收" is a conditional discount: the stated rate still applies otherwise.
const waived = (sentences: string[], waives: (clause: string) => boolean) => sentences.some((sentence, i) => {
  const clauses = sentence.split(",");
  if (clauses.some((clause) => TAKEN_BACK.test(clause)) || LIMITS_WAIVER.test(sentences[i + 1] ?? "")) return false;
  const at = unconditional(clauses).findIndex((clause) => waives(clause));
  return at >= 0 && !clauses.slice(at + 1).some((clause) => RESTRICTS.test(clause));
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
const NOT_REAL = /試算|舉例|例示|假設|示範|誤載|誤植|筆誤|刪除|無效|無涉|牴觸|不生|失其效力|未成立|未來|尚未|未就|未定案|草稿|初擬|擬|參考|原載|載為|載有|譯本|他案|舊|曾(?!經?(?:給付|支付|繳|付))|原約|沿革|歷史|背景|過去|(?<!不得)另行/;
const notReal = (clause: string) => NOT_REAL.test(clause) && !STILL_APPLIES.test(clause);
const NOT_THE_DEAL = new RegExp("未定案|草稿|初擬|無拘束力|不具(?:法律)?拘束力|(?:無|未|未達成|尚未|未予)(?:達成)?合意|婉拒|" +
  "未(?:予)?(?:採用|採納|援引|同意)|(?:早[於已]|業[已於]|已於)[^,]{0,10}清償(?=$|,|完|全[部數額]|了結|本[金息]|借款)|與(?:他人|第三人)[^,]{0,4}(?:簽訂|約定)|(?:全條|本條|該條|全文)[^,]{0,8}刪除");
const LESSENED = /免|減|並非|不再|不予[計收]|不計|不課|概不|上限|最多|為限|為準|一次|乙次|終結|其餘(?!利息應)/;
const SUPPOSING = /日後|倘|若|如(?!期|下|數|實|上)|待|除外|除非|不在此限/;
// Handling and service fees are left out on purpose: added to a loan they are a usual way to disguise interest (民法 §206).
const OTHER_DEBT = /代墊|墊付|貨款|租金|租賃費|維修費|押金|保證金|報酬|價金|工資|醫療費|學費|積欠|尚欠|前欠|賠償|稅/;
// The amount each sentence is measured against. A supposed or replaced loan ("若日後另行簽約,借款 200,000 元")
// has its own, which also covers the sentences after it until the current one is stated again.
function basePerSentence(terms: string[], originals: string[], doubted: boolean[], pattern: RegExp, findNumbers: FindNumbers) {
  const has = (sentence: string) => sentence.split(",").some((clause) => pattern.test(clause));
  const states = originals.map(has);
  const elsewhere = states.map((stated, i) => stated && (doubted[i] || !has(terms[i]))); // the second: dropped as an example or a replaced term
  const current = states.some((stated, i) => stated && !elsewhere[i])
    ? { value: uniqueBase(terms.filter((_, i) => !elsewhere[i]), pattern, findNumbers), doubted: false, other: false }
    : { value: uniqueBase(terms, pattern, findNumbers), doubted: elsewhere.some(Boolean), other: false };
  let base = current;
  return terms.map((_, i) => {
    if (states[i]) base = elsewhere[i] && !current.doubted ? { value: uniqueBase([originals[i]], pattern, findNumbers), doubted: true, other: true } : current;
    return base;
  });
}

const POINTS_BACK = /該|此[項筆]|本罰|前[開揭述]|上[開述]|以上|其中|差額|多出|逾額|罰則/;
const ENDS_IN_MONEY = /[元圓]整?$/;
// "借款…,每月利息 5,000 元,若日後另行簽約,借款…": from the third clause on, it is about another agreement.
const SUPPOSED_DEAL = /^(?:但|惟|且|又)?(?:(?:若|如|倘|嗣後|日後|將來)[^,]{0,12}(?:另行|另訂|另定|另立|續約|重新)|以下[^,]{0,6}(?:舉例|例示|範例))/;
const OLD_DEAL = /^(?:但|惟|且|又)?(?:舊約|舊合約|舊契約|原約|草案|(?:雙方|[甲乙]方)?(?:過去|先前|之前)?曾)/;
const splitOffOtherDeal = (sentence: string) => {
  const clauses = sentence.split(",");
  const at = clauses.findIndex((clause, i) => i > 0 && ENDS_IN_MONEY.test(clauses[i - 1]) &&
    (SUPPOSED_DEAL.test(clause) || OLD_DEAL.test(clause)));
  return at < 0 ? [sentence] : [clauses.slice(0, at).join(","), clauses.slice(at).join(",")];
};

// Returns a check for one amount: does its own sentence, the next one, or any sentence about the same charge
// cast doubt on it? A sentence that states its own amount only speaks for that amount.
function doubts(sentences: string[], terms: string[], originals: string[], charge: RegExp, base: RegExp, findNumbers: FindNumbers) {
  const others = charge === INTEREST_WORD ? FINE_WORD : INTEREST_WORD;
  const rows = sentences.map((sentence) => {
    const clauses = sentence.split(",");
    const index = new Map<string, number>();
    let firstDoubt = Infinity;
    let about = false; // stays on for the rest of the sentence: "本罰款不問日數,僅計收一次"
    let aboutNear = false;
    let hedge = false;
    let hedgeNear = false;
    let onOther = false; // "前述違約金,全部免收" says nothing about the interest
    let pointsBack = false;
    clauses.forEach((raw, i) => {
      if (!index.has(raw)) index.set(raw, i);
      const clause = raw.replace(NO_LIMIT, "").replace(NOT_WAIVED, "");
      const namesOther = (others.test(clause) || OTHER_CHARGE.test(clause)) && !charge.test(clause) && !ENDS_IN_MONEY.test(clause);
      const back = POINTS_BACK.test(clause) && !namesOther;
      onOther = namesOther || (onOther && !back && !charge.test(clause) && !base.test(clause));
      hedgeNear ||= NOT_THE_DEAL.test(clause) && !onOther;
      pointsBack ||= back;
      if (namesOther) about = aboutNear = false;
      about ||= charge.test(clause) && !ENDS_IN_MONEY.test(clause) && !OTHER_PENALTY.test(clause);
      aboutNear ||= about || back;
      const unreal = notReal(clause) || (SUPPOSING.test(clause) && !LATE.test(clause));
      if (unreal) firstDoubt = Math.min(firstDoubt, i);
      const doubtful = unreal || LESSENED.test(clause) || forbidden(clause, i, clauses) || (back && OTHER_DEBT.test(clause));
      hedge ||= about && doubtful;
      hedgeNear ||= aboutNear && doubtful;
    });
    const at = clauses.findIndex((clause) => base.test(clause));
    const statesOwn = !pointsBack && clauses.some((clause) => ENDS_IN_MONEY.test(clause) && (charge.test(clause) || REPAYMENT.test(clause)));
    // What a supposed agreement would waive or cap ("若日後另行簽約,利息全部免收") is about that agreement only.
    const elsewhere = SUPPOSED_DEAL.test(sentence) && !pointsBack && !NOT_THE_DEAL.test(sentence);
    return { index, firstDoubt, hedge, hedgeNear, statesOwn: statesOwn || elsewhere, hasBase: at >= 0, baseDoubted: firstDoubt < at };
  });
  const bases = basePerSentence(terms, originals, rows.map((row) => row.baseDoubted), base, findNumbers);
  const casts = rows.map((row, i) => !bases[i].other && !row.baseDoubted && !row.statesOwn &&
    (row.hasBase || rows[i - 1]?.hasBase ? row.hedgeNear : row.hedge));
  const total = casts.filter(Boolean).length;
  const doubted = (at: number, clause: string) => {
    const row = rows[at];
    const next = rows[at + 1];
    return row.hedgeNear || row.firstDoubt < (row.index.get(clause) ?? 0) ||
      (next !== undefined && bases[at + 1] === bases[at] && !next.statesOwn && next.hedgeNear) || total > Number(casts[at]);
  };
  return { doubted, bases };
}

type Rates = { sure: MoneyRate | null; unclear: MoneyRate | null };

export function findMoneyRates(text: string[], findNumbers: FindNumbers, oneTime: RegExp,
  stated: { loan: number | null; penalty: number | null } = { loan: null, penalty: null }): {
  loan: Rates; penalty: Rates;
} {
  const all = joinExamples(text).map((sentence) => sentence.replace(EXCEPT_CHARGE, "")).flatMap(splitOffOtherDeal);
  const sentences = all.map((sentence) => currentPart(agreedPart(sentence))); // every scan below shares this list: amounts, rates, waivers and caps
  const loan: Rates = { sure: null, unclear: null };
  const penalty: Rates = { sure: null, unclear: null };
  // An example or a replaced term casts no doubt either, unless it looks back: "以上係舊約內容", "前述利息僅為舉例".
  const remarks = all.map((sentence, i) => POINTS_BACK.test(sentence) || NOT_THE_DEAL.test(sentence) ? sentence : sentences[i]);
  const { doubted: loanDoubted, bases: principals } = doubts(remarks, sentences, all, INTEREST_WORD, LOAN_BASE, findNumbers);
  const { doubted: fineDoubted, bases: prices } = doubts(remarks, sentences, all, FINE_WORD, PRICE_BASE, findNumbers);
  // Waivers and caps written under a supposed agreement do not touch the current one.
  const loanTerms = sentences.map((sentence, i) => principals[i].other ? "" : sentence);
  const fineTerms = sentences.map((sentence, i) => prices[i].other ? "" : sentence);
  const noInterest = waived(loanTerms, waivesInterest);
  const noFine = waived(fineTerms, waivesFine) || fineTerms.some(capped);
  const daysIn = (text: string[]) => new Set(text.flatMap((sentence) => sentence.split(","))
    .map((clause) => clause.match(PERIOD_DAYS)?.[1]).filter((v): v is string => Boolean(v)).map((v) => amount(v, findNumbers)));
  // A period set in its own sentence belongs to the loan being described there, not to the whole text.
  const periodText = new Map<object, string[]>();
  sentences.forEach((sentence, i) => {
    if (!periodText.has(principals[i])) periodText.set(principals[i], []);
    if (sentence.includes("為一期") && !SUPPOSING.test(sentence) && !NOT_REAL.test(sentence)) periodText.get(principals[i])!.push(sentence);
  });
  const periods = new Map([...periodText].map(([base, text]) => [base, daysIn(text)]));

  for (const [at, sentence] of sentences.entries()) {
    const clauses = sentence.split(",");
    // A discount after "若…" does not change the rate stated before it.
    const always = unconditional(clauses, clauses.findIndex((clause) => FINE_WORD.test(clause) || INTEREST_WORD.test(clause)) + 1);
    // A limit on one charge says nothing about the other. A clause that names neither belongs to the last one named.
    let named = "";
    const dropped = new Set<string>();
    const asked = new Set<string>();
    always.filter(aboutLateness).forEach((clause, i, own) => {
      const [interest, fine] = [INTEREST_WORD.test(clause), FINE_WORD.test(clause)];
      if (interest || fine) named = interest && fine ? "" : interest ? "loan" : "fine";
      const into = forbidden(clause, i, own) ? dropped : NOT_AGREED.test(clause) || restricted(clause) ? asked : null;
      for (const on of named ? [named] : ["loan", "fine"]) into?.add(on);
    });
    const principal = noInterest || dropped.has("loan") ? null : principals[at].value;
    const price = noFine || dropped.has("fine") ? null : prices[at].value;
    const addLoan = (yuan: number, periods: number, clause: string, from = clause) => {
      const kind = asked.has("loan") || principals[at].doubted || loanDoubted(at, clause) ? "unclear" : "sure";
      if (principal !== null) loan[kind] = higher(loan[kind], yuan, principal, periods, from, stated.loan);
    };
    const ownDays = daysIn([sentence]);
    const anyDays = ownDays.size > 0 ? ownDays : periods.get(principals[at])!;
    const [days = null] = anyDays.size === 1 ? anyDays : [];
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
          if (value !== null) addLoan(value, period, clause);
        }
        const periodInterest = clause.match(PERIOD_INTEREST);
        if (days !== null && Number.isInteger(days) && days > 0 && periodInterest) {
          const value = amount(periodInterest[1], findNumbers);
          if (value !== null) addLoan(value, 365 / days, clause, `每${days}日一期、${clause}`);
        }
        const repayment = clause.match(REPAYMENT);
        if (repayment) {
          const months = amount(repayment[1], findNumbers);
          const value = amount(repayment[2], findNumbers);
          if (months !== null && value !== null) addLoan(value - principal, 12 / months, clause);
        }
      }
      if (price !== null) {
        const match = clause.match(PENALTY);
        const value = match ? amount(match[1], findNumbers) : null;
        if (value !== null && !onceFrom[i]) {
          const kind = asked.has("fine") || prices[at].doubted || fineDoubted(at, clause) ? "unclear" : "sure";
          penalty[kind] = higher(penalty[kind], value, price, 1, clause, stated.penalty);
        }
      }
    }
  }
  for (const rates of [loan, penalty]) {
    if (rates.sure && rates.unclear && rates.unclear.rate <= rates.sure.rate) rates.unclear = null;
  }
  return { loan, penalty };
}
