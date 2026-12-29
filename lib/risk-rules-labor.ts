// 勞動契約裡五種常見的違規寫法。只看得出是勞動契約時才判斷，接案、委任、承攬不適用。
// 只認最直接的寫法，範圍與原因見 direct-clauses.ts。

import { TERM, directSentences, harmless, whole } from "./direct-clauses";
import type { RiskFinding } from "./risk-rules";
import { suggestTemplate } from "./template-suggest";

// ----- 說明 -----
type Copy = Omit<RiskFinding, "id">;
const COPY: Record<string, Copy> = {
  "labor-overtime-waiver": {
    level: "red",
    title: "約定放棄加班費或加班不給錢",
    detail: "加班就要給加班費，而且要比平常時薪高：平日前 2 小時至少加給 1/3，再 2 小時至少加給 2/3。先在契約裡叫勞工放棄，違反勞基法的最低標準，勞工仍可請求。",
    legalBasis: ["勞基法 §24"],
    suggestion: "刪掉這條，改成「加班費依勞動基準法第 24 條計算」；要用補休代替，須由勞工在加班後自己選擇並經雇主同意。",
    referLawyer: true,
  },
  "labor-no-insurance": {
    level: "red",
    title: "約定不投保勞保",
    detail: "受僱於五人以上的公司、行號，雇主一定要替員工投保勞保，試用期也一樣，勞工同意不保也不行。未滿五人的公司不強制投保勞保，但原則上仍要替員工投保就業保險。沒保會被罰，勞工因此受的損失也要由雇主賠償。",
    legalBasis: ["勞工保險條例 §6", "勞工保險條例 §72", "就業保險法 §5"],
    suggestion: "改成「甲方自乙方到職日起，依法為乙方投保勞工保險、就業保險及全民健康保險」。未滿五人的公司至少要寫明投保就業保險。",
    referLawyer: true,
  },
  "labor-resignation-penalty": {
    level: "red",
    title: "做不滿一定期間離職就要賠錢",
    detail: "雇主要約定最低服務年限，必須有出錢替勞工做專業技術培訓，或給合理補償。這條前後沒看到這兩項，兩項都沒有的話，這種約定無效；雇主也不能先扣薪水來抵違約金或賠償。",
    legalBasis: ["勞基法 §15-1", "勞基法 §26"],
    suggestion: "刪掉賠償約定，改成「乙方離職應依勞動基準法規定預告」。確實有培訓或補償時，寫明內容、金額與合理的服務期間。",
    referLawyer: true,
  },
  "labor-late-deduction": {
    level: "yellow",
    title: "遲到扣固定金額",
    detail: "遲到而沒工作的時間可以不給薪，但扣的錢比遲到那段時間的薪水還多，就有問題：工資應全額給付，雇主也不能先扣薪水當違約金或賠償。",
    legalBasis: ["勞基法 §22", "勞基法 §26"],
    suggestion: "改成「遲到時間不計薪，按實際遲到分鐘數計算」；想鼓勵準時，可以另外約定全勤獎金。",
    referLawyer: false,
  },
  "labor-pregnancy-marriage": {
    level: "red",
    title: "約定懷孕或結婚就要離職",
    detail: "契約不能事先約定勞工結婚、懷孕、分娩或育兒時要離職或留職停薪，也不能拿來當解僱的理由。這種約定無效，因此終止契約也不生效力。",
    legalBasis: ["性別平等工作法 §11"],
    suggestion: "刪掉這條，改成「乙方懷孕、分娩或育兒時，依法享有產假、育嬰留職停薪等權利」。",
    referLawyer: true,
  },
};
// 英文說明。
export const laborFindingEnglish: Record<string, { title: string; detail: string; suggestion: string }> = {
  "labor-overtime-waiver": { title: "Overtime pay is waived or not paid", detail: "Overtime must be paid at a higher rate: at least one-third extra for the first 2 hours on a workday and two-thirds extra for the next 2. A waiver in the contract falls below the legal minimum, so the employee can still claim the pay.", suggestion: "Delete the clause and state that overtime is paid under Labor Standards Act §24. Compensatory leave must be the employee's own choice after the overtime, with the employer's consent." },
  "labor-no-insurance": { title: "No labor insurance enrollment", detail: "Companies with five or more employees must enroll them in labor insurance, including during probation, even if an employee agrees otherwise. Companies with fewer than five are not required to provide labor insurance, but in general must still enroll employees in employment insurance. Employers that fail to enroll them face fines and must cover the employee's resulting losses.", suggestion: "State that the employer enrolls the employee in labor, employment, and national health insurance as required by law from the first day of work. A company with fewer than five employees should at least state employment insurance." },
  "labor-resignation-penalty": { title: "Penalty for leaving before a set period", detail: "A minimum service period is valid only if the employer paid for professional training or gives reasonable compensation; otherwise it is void. Even then, its length and amount must be reasonable. The employer may not withhold wages in advance as a penalty or damages.", suggestion: "Delete the penalty and require only the statutory notice. If there is real training or compensation, state its content, cost, and a reasonable service period." },
  "labor-late-deduction": { title: "Fixed deduction for being late", detail: "Time not worked may go unpaid, but deducting more than the pay for the time missed is a problem: wages must be paid in full, and an employer may not withhold them in advance as a penalty or damages.", suggestion: "Deduct pay only for the actual minutes missed. To encourage punctuality, consider a separate attendance bonus." },
  "labor-pregnancy-marriage": { title: "Must leave the job on pregnancy or marriage", detail: "A contract may not require an employee to resign or take unpaid leave because of marriage, pregnancy, childbirth, or childcare, or use these as grounds for dismissal. Such a term is void, and a termination based on it has no effect.", suggestion: "Delete the clause and state that maternity leave and parental leave are provided as required by law." },
};

// ----- 比對 -----
const EMPLOYER = "(?:甲方|公司|本公司|雇主|本(?:店|院|所|廠|行|園|班|餐廳|診所))";
const WORKER = "(?:乙方|(?:新進|正職|兼職|計時|女性)?(?:員工|人員|受僱人|勞工|同仁|職員)|(?:超商|超市|餐廳|飯店|診所|工廠|補習班|安親班|幼兒園|美髮|物流|工程行|早餐店|飲料店)?(?:店員|工讀生|護理師|老師|教師|司機|師傅|助理|作業員|服務生|店長|櫃檯人員|外場人員|廚房人員))";
const ALWAYS = "(?:一律|均|皆|概|將)?";
const N = "(?:\\d+|[一二兩三四五六七八九十百千萬半壹貳參肆伍陸柒捌玖拾佰仟]+)";
const OVERTIME_PAY = "(?:加班(?:費用?|工資)|延長工時(?:之)?工資)";
// 還沒到職或已經離開，本來就不用投保
const LEFT_JOB = /離職|退休|退保|停職|留職|(?:報到|到職)[^,後]{0,3}前/;
// 甲乙角色與慣例相反時，以下樣式中的甲方、乙方不能直接套用。
// 後面要接標點、「以下」或另一方才算角色宣告；「甲方為員工提供制服」的「為」是「替」。
const SWAPPED = /甲方為(?:受僱)?(?:勞工|員工|受僱人)(?=$|[,。;!?\r\n]|以下|乙方)|乙方為(?:雇主|僱主)(?=$|[,。;!?\r\n]|以下|甲方)|(?:^|[,。;:\n書])(?:受僱人|勞工|員工):?[^,。;:(\n公司行號店社單位]{0,5}\(?以下簡稱甲方/;
// 整句比對，不在逗號切開：「試用期滿後，甲方應為乙方投保」只管試用期後。
const INSURANCE_PROMISE = whole("(?:雙方同意)?甲方(?:仍)?應(?:自到職日起)?為乙方投保(?:勞保|勞工保險|勞健保)?");
const EXTRA_WORK = "(?:加班|延長工時|延長工作(?:時間)?|超時工作|逾時工作|(?:每日)?(?:工作|工時)?(?:超過|超出|逾)(?:每日)?[八8]小時)";
// 這些時間本來就不是加班
const NOT_WORK = /休息(?!日)|午休|用餐|通勤|交通|旅遊|聚餐|尾牙|進修|社團|自行/;
// 只是晚一點給或換方式給
const PAID_LATER = /當月|次月|隔月|按月|匯款|轉帳|發放日|結算/;
const WAIVE = "(?:同意|自願|願意|承諾|應|須|需)?(?:自動|無條件)?(?:放棄|拋棄)(?:請求|領取|主張)?(?:任何|一切|所有|全部)?";
const REFUSE = "(?:不|不予|不再|不另|不會|概不|無須|毋須|無需|不須|不必|毋庸)(?:另外|另行|另|再|予|行)?(?:給付|支付|發給|發放|核發|核給|給予|計給|計算|計|給|付|發)";
const OVERTIME = whole([
  `${WORKER}?(?:簽(?:約|署本(?:契?約|合約))即)?${TERM}?${WAIVE}${OVERTIME_PAY}(?:之?請求權?|之?權利)?`,
  `(?:${TERM}?${EMPLOYER}?${TERM}?|${TERM}?${WORKER}?${TERM}?${EXTRA_WORK}(?:時|者|部分)?${EMPLOYER}?)${ALWAYS}${REFUSE}(?:${WORKER}|任何)?${OVERTIME_PAY}`,
  `${WORKER}?${TERM}?${EXTRA_WORK}(?:時|者|部分)?${ALWAYS}(?:不給|沒有|無)加班費`,
  `${WORKER}${TERM}?${ALWAYS}(?:沒有|無)${OVERTIME_PAY}`,
  `(?:${WORKER}(?:之|的)?)?${OVERTIME_PAY}${ALWAYS}${REFUSE}`,
  `${WORKER}?${TERM}?(?:同意|願意?|應|須|需)?(?:配合)?(?:無償|無薪)(?:配合)?(?:加班|延長工時)`,
].join("|"));
const INSURE = "(?:投保|加保|辦理|申報|參加)";
const INSURANCE = "(?:勞保|勞工保險|勞健保)(?:加保|投保)?(?:手續)?(?:[及與和、](?:健保|就業保險|全民健康保險))?";
const NO_INSURANCE = whole(
  `${TERM}?${EMPLOYER}?${TERM}?${ALWAYS}(?:不|不予|不會|暫不|概不|不另|不代)(?:予)?(?:[為替幫](?:其|${WORKER}))?${INSURE}${INSURANCE}` +
  `|${EMPLOYER}${TERM}?${ALWAYS}不負責(?:[為替幫](?:其|${WORKER}))?${INSURE}${INSURANCE}|${WORKER}${TERM}?(?:同意|自願|願意)(?:不|放棄)${INSURE}${INSURANCE}`,
);
const LEAVE = "(?:離職|辭職)";
const EVENT = "(?:懷孕|結婚|分娩|生育)";
// 分成兩段寫也算同一件事：「未滿一年離職者，應賠償二萬元」。第一段要停在「者、時、後」，才接得上後面的結果。
const pair = (first: string, second: string) => ({ one: whole(`(?:${first})即?(?:${second})`), first: whole(first), second: whole(second) });
const RESIGNATION = pair(
  `(?:如|若)?${WORKER}?(?:如|若)?(?:於${EMPLOYER})?(?:任職|到職|服務|工作|受僱|在職|做)?(?:期間)?(?:未|不)滿${N}(?:學?年|個月)(?:就|即|而)?(?:提前|自行|自請|主動)?${LEAVE}(?:者|時)?`,
  `${WORKER}?${ALWAYS}(?:應|須|需)(?:無條件)?(?:賠償|給付|支付|繳納|賠)(?:給|予)?${EMPLOYER}?(?:之?損失|(?:懲罰性|離職|提前離職)?違約金|賠償金|罰款)?(?:共|計|共計|合計|:)?(?:新[臺台]幣|NT\\$)?(?:${N}個月(?:的|之)?(?:薪資|工資|薪水|月薪)|${N}[元圓]整?)(?:的|之)?(?:違約金|賠償金)?(?:作為(?:賠償|補償|違約金|(?:人員)?調度損失))?`,
);
const DIGIT = "[一二兩三四五六七八九]";
const LATE_FINE = pair(
  `${WORKER}?(?:上班|早班|上班打卡)?(?:如|若)?每?(?:遲到|晚到)(?:[、或及]早退)?(?:超過(?:[1-9]|1[0-5]|[一二三四五六七八九]|十[一二三四五]?)分鐘)?(?:每?一次|每次|者|時){0,2}`,
  `(?:每次)?(?:一律|固定)?(?:應|須)?(?:扣|罰)(?:除|款|減|發)?(?:其|當月|該月)?(?:薪資?|工資|薪水|月薪)?(?:新[臺台]幣|NT\\$)?(?:[2-9]\\d\\d|\\d{4,}|(?!一百)${DIGIT}百(?:${DIGIT}十)?|${DIGIT}千(?:${DIGIT}百)?)[元圓](?:罰款)?`,
);
const PREGNANCY = pair(
  `${TERM}?${WORKER}?${TERM}?(?:如有?|若有?|凡|一旦)?${EVENT}(?:[、或及]${EVENT}){0,3}(?:情形)?(?:時|者|後)?`,
  `${WORKER}?(?:應|須|需|即|視為|視同){1,2}(?:自動|無條件|主動|自行|自請|自願|立即|辦理|辦妥){0,3}${LEAVE}(?:手續)?|${EMPLOYER}(?:得|可|有權|將|直接){1,2}(?:逕行|立即|隨時|直接)?(?:予以)?(?:終止(?:本|乙方之?)?(?:勞動|聘僱|僱傭|僱用)?(?:契約|關係)|解僱(?:乙方|員工|勞工)?|辭退)`,
);

function isEmployment(text: string): boolean {
  return suggestTemplate(text)?.templateId === "employ"
    && !/承攬|委任|派遣|居間|合作契約|(?:非|不是|不屬)[^,。;\n]{0,8}(?:員工|勞工|受[僱雇])|(?:非|不|無)[^,。;\n]{0,10}(?:[僱雇]傭|勞[動僱雇資])[^,。;\n]{0,2}(?:關係|契約)/.test(text);
}

export function checkLaborText(text: string): RiskFinding[] {
  if (!isEmployment(text) || SWAPPED.test(text)) return [];
  const found = new Set<string>();
  for (const clauses of directSentences(text)) {
    // 兩段之間最多隔一段看得懂的說明
    const after = (i: number) => clauses.slice(i + 1, harmless(clauses[i + 1] ?? "") ? i + 3 : i + 2);
    const before = (i: number) => clauses.slice(harmless(clauses[i - 1] ?? "") ? Math.max(0, i - 2) : Math.max(0, i - 1), i);
    const ids = clauses.map((c, i) => {
      if (OVERTIME.test(c)) {
        // 「不給加班費」前面另有一段時，那一段要在講加班
        const bare = i > 0 && new RegExp(`^${REFUSE}`).test(c) && !new RegExp(EXTRA_WORK).test(clauses.slice(0, i).join());
        return bare || NOT_WORK.test(clauses.join()) || PAID_LATER.test(clauses.join()) ? null : "labor-overtime-waiver";
      }
      if (NO_INSURANCE.test(c)) return LEFT_JOB.test(clauses.join()) ? null : "labor-no-insurance";
      const is = ({ one, first, second }: ReturnType<typeof pair>) =>
        one.test(c) || (first.test(c) && after(i).some((s) => second.test(s))) || (second.test(c) && before(i).some((s) => first.test(s)));
      if (is(RESIGNATION)) return "labor-resignation-penalty";
      if (is(PREGNANCY)) return "labor-pregnancy-marriage";
      if (is(LATE_FINE)) return "labor-late-deduction";
      return null;
    });
    const last = ids.findLastIndex((id) => id);
    if (last >= 0 && clauses.every((c, i) => ids[i] || harmless(c, i < last))) for (const id of ids) if (id) found.add(id);
  }
  // 可能改用補休、已算在薪資裡，或別條寫了依勞基法計算，不一定沒給
  if (/補休|[內已包]含|勞(?:基|動基準)法[^,。;\n]{0,16}(?:加班|延長工時)|(?:加班|延長工時)[^,。;\n]{0,10}勞(?:基|動基準)法/.test(text)) found.delete("labor-overtime-waiver");
  if (/(?:[僱雇]用|員工|人數)[^,。;\n]{0,10}(?<![\d十百])[一二三四1-4]人/.test(text)) found.delete("labor-no-insurance"); // 四人以下的公司可以不投保勞保
  if (text.split(/[。;!?\r\n]/).some((c) => INSURANCE_PROMISE.test(c))) found.delete("labor-no-insurance");
  if (/培訓|訓練|受訓|研習|課程|證照|出資|進修|補償|津貼|獎金|簽約金/.test(text)) found.delete("labor-resignation-penalty"); // 最低服務年限可能有效
  if (/全勤|獎金|津貼|比例|時薪|每一?分鐘|小時|實際/.test(text)) found.delete("labor-late-deduction"); // 可能只是照時間扣，或扣獎金
  return [...found].map((id) => ({ id, ...COPY[id] }));
}
