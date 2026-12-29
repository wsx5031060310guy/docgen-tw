// Lease rules: deposit over two months' rent, clauses that stop the tenant from claiming tax, household
// registration or rent subsidies, and a landlord who may walk in at any time.
// 只認最直接的寫法，範圍與原因見 direct-clauses.ts。
//
// Sources (checked 2026-12-27):
// - 租賃住宅市場發展及管理條例 §4、§5、§7 https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=D0060125
// - 土地法 §99 https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=D0060001&flno=99
// - 消費者保護法 §2、§16、§17 https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=J0170001
// - 民法 §423 https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=B0000001&flno=423
// - 住宅租賃定型化契約應記載及不得記載事項 https://www.ey.gov.tw/File/43BC094940995CFC

import { LEADING_NUMBER, TERM, directSentences, harmless, whole } from "./direct-clauses";
import type { RiskCheckInput, RiskFinding } from "./risk-rules";

type FindNumbers = (s: string) => { value: number; start: number; end: number }[];

// ----- 這份租約租的是什麼 -----
// home：看得出是住宅或房屋；other：店面、辦公室、廠房、土地、車位、設備等；unknown：看不出來或兩種都有。
type Subject = "home" | "other" | "unknown";

const LAW_NAMES = /租賃住宅(?:市場發展及管理條例|服務業)/g;
// 「不得供營業使用」「不得遷入戶籍」 do not tell what the place is for.
const NEGATED = /(?:不得|不可|不能|禁止|不供|不作|非供|非作|非屬)[^,。;\n]*/g;
const SIDE_MENTION = /(?:附|含|及|與|和|、|贈|另)[^,。;、\n]{0,6}車位|(?:至|到|管理|[甲乙]方[之的]?)辦公室/g;
// 「出租人辦公室地址」是當事人的聯絡處，不是租的東西。
const PARTY_OFFICE = /(?:[甲乙]方|[出承]租[人方]|房[東客])(?:(?!租|將|有)[^,。;\n]){0,8}?(?:辦公[室處]所?|營業所)[之的]?(?:地址|住址|電話|傳真|聯絡|:)/g;
const LIVING = /住宅|住家|居住(?!地)|自住|套房|雅房|公寓|宿舍|民宅|租來住/;
// 「房東」「戶籍」在車位、設備租約裡也會出現，不能證明另外租了房子。
const ROOM = /房屋|房間|屋內|租屋/;
const HOUSE = /房屋|房東|房客|房間|屋內|租屋|戶籍(?!地)|租金補貼/;
const BUSINESS_WORDS = "店[面鋪舖]|商店|辦公|廠房|工廠|倉庫|攤位|商場|專櫃|營業場所|商業(?!銀行|同業|本票|登記)|商用|營業用|供營業|營業使用|作為?營業";
const BUSINESS = new RegExp(BUSINESS_WORDS);
const BUSINESS_FLOOR = new RegExp(`樓[之的]?(?:${BUSINESS_WORDS})`);
// 要在講租的是什麼、租來做什麼才算；「附近有便利商店」「位於商店街」只是環境。
const NEARBY = "附近|旁|鄰|近|對面|樓下|樓上|隔壁|位於|周[邊圍]|距|有";
const BUSINESS_USE = new RegExp(
  `(?:出租|承租|租用|租賃標的|租賃物|標的|房屋|用途|供|作為?|做為?|充作|當作?|限)(?:(?!${NEARBY})[^,。;\\n]){0,15}?(?:${BUSINESS_WORDS})`
  + `|(?:${BUSINESS_WORDS})(?:(?!${NEARBY})[^,。;\\n]){0,8}?(?:租賃|出租|承租|租用|租約|租予|租給|使用|用途|之用)`,
);
const THING = "(?:土地|農地|基地|空地|車位|停車[位場]|設備|機[器具台臺]|器材|車輛|汽車|機車)";
const NOT_BUILDING = new RegExp(
  `${THING}(?:之|的)?(?:租賃|出租|承租|租用|租約)|(?:(?:出租|承租|租用)(?![人方])|(?:租賃標的|租賃物|標的物)[^,。;\\n]{0,6}[為係:])[^,。;\\n]{0,12}${THING}(?!上)`,
);
// 開頭就寫明「辦公室租約」「店面租賃契約」：標題說的就是租什麼。
const BUSINESS_TITLE = new RegExp(`^(?:[^。;\\n]{0,12}[。;\\n]+)?(?:${BUSINESS_WORDS})室?(?:租約|租賃(?:契約|合約))書?[。;\\n]`);
// 「非住宅租賃契約」「非供居住使用」：寫明不是住的。「非供居住以外之用途」則還是住的。
// 「不得供非住宅使用」是只能住，也不在此列。
const NOT_LIVING = /(?<!(?:不得|不可|不能|禁止|嚴禁|不供|不作)[^,。;\n]{0,10})非(?:供|作為?|屬|為)?(?:住宅|居住|住家)(?!以外|之外)(?:使用|用途|用|之用)?/g;

function subjectOf(written: string): Subject {
  if (BUSINESS_TITLE.test(written)) return "other";
  const text = written.replace(NOT_LIVING, "");
  if (text !== written && !LIVING.test(text.replace(LAW_NAMES, "").replace(NEGATED, ""))) return "other";
  const s = text.replace(LAW_NAMES, "").replace(PARTY_OFFICE, "").replace(SIDE_MENTION, "");
  const stated = s.replace(NEGATED, "");
  const living = LIVING.test(stated);
  const house = HOUSE.test(s);
  const thing = NOT_BUILDING.test(stated);
  if (BUSINESS_USE.test(stated)) return living ? (/僅供[^,。;]{0,12}居住|個人居住/.test(stated) ? "home" : "unknown") : "other";
  if (thing) return living || ROOM.test(s) ? "unknown" : "other";
  // 「一樓店面、二樓住家」：兩種都有，或只是樓下有店，看不出來。
  if (living || house) return BUSINESS_FLOOR.test(stated) && !/僅供[^,。;]{0,12}居住/.test(stated) ? "unknown" : "home";
  return BUSINESS.test(stated) ? "other" : "unknown";
}

// ----- 押金超過二個月租金 -----

const LIMIT_BASIS = ["租賃住宅市場發展及管理條例 §7", "土地法 §99"];

function depositFinding(subject: Subject, months: number, amounts?: { deposit: number; rent: number }): RiskFinding | null {
  if (!(months > 2) || !Number.isFinite(months) || subject === "other") return null;
  // 2.001 個月不要顯示成「2 個月」
  const shown = Math.max(2.01, Number(months.toFixed(2)));
  const from = amounts
    ? `押金 NT$${amounts.deposit.toLocaleString()}、月租 NT$${amounts.rent.toLocaleString()}，約等於 ${shown} 個月租金。`
    : `這份租約寫的押金是 ${shown} 個月租金。`;
  const params = { months: shown };
  if (subject === "home") {
    return {
      id: "lease-deposit-over-2-months",
      level: "red",
      title: `押金 ${shown} 個月租金，超過二個月上限`,
      detail: `${from}租來住的房子，押金不得超過二個月租金總額（租賃住宅市場發展及管理條例第 7 條；租期未滿 30 日、休閒旅遊等第 4 條所列情形不適用該條例）。土地法第 99 條也規定，房屋租賃的擔保金不得超過二個月租金總額，已經付的超過部分，承租人可以拿來抵房租。`,
      legalBasis: LIMIT_BASIS,
      suggestion: "把押金改成二個月租金以內；如果已經多付，可以和房東談退還，或用超過的部分抵房租。",
      referLawyer: false,
      params,
    };
  }
  return {
    id: "lease-deposit-over-2-months-if-home",
    level: "yellow",
    title: `押金 ${shown} 個月租金，如果是租來住的就超過上限`,
    detail: `${from}從內容看不出租的是不是住宅。如果是租來住的，押金不得超過二個月租金總額（租賃住宅市場發展及管理條例第 7 條、土地法第 99 條）；店面、辦公室、廠房、土地、車位或設備租賃，不能直接套用這個住宅規定。`,
    legalBasis: LIMIT_BASIS,
    suggestion: "先確認租來做什麼；如果是租來住的，把押金改成二個月租金以內，已經多付的部分可以談退還或抵房租。",
    referLawyer: false,
    params,
  };
}

const amountOf = (v: string | undefined): number | null => {
  const s = String(v ?? "").normalize("NFKC").replace(/[,_\s]/g, "");
  const n = s ? Number(s) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** 建約頁：用填的月租金與押金算。範本沒有問用途，只能從地址看出是不是住宅。 */
export function ruleLeaseDeposit({ templateId, values }: RiskCheckInput): RiskFinding | null {
  if (templateId !== "lease") return null;
  const rent = amountOf(values.rent);
  const deposit = amountOf(values.deposit);
  if (rent === null || deposit === null) return null;
  return depositFinding(subjectOf(String(values.address ?? "").normalize("NFKC")), deposit / rent, { deposit, rent });
}

// ----- 貼上的合約 -----
const SUBSIDY: RiskFinding = {
  id: "lease-no-rent-subsidy",
  level: "yellow",
  title: "禁止承租人申請租金補貼",
  detail: "這一條不讓承租人申請租金補貼。適用條件：租來住的房子，而且這一條是房東事先擬好的制式契約條款。符合時，內政部「住宅租賃定型化契約應記載及不得記載事項」不得記載事項第 10 點規定不能這樣寫，依消費者保護法第 17 條，違反的條款無效，契約其他部分原則上仍有效（同法第 16 條）。個人房東也適用，因為租賃住宅市場發展及管理條例第 5 條把出租人與承租人視為具消費關係。店面、辦公室等不是租來住的租約，不適用這份公告。",
  legalBasis: [
    "住宅租賃定型化契約不得記載事項第 10 點",
    "消保法 §17",
    "租賃住宅市場發展及管理條例 §5"
  ],
  suggestion: "刪掉這一條，或改成「承租人得依規定申請租金補貼」。",
  referLawyer: false
};
const TAX: RiskFinding = {
  id: "lease-no-tax-deduction",
  level: "yellow",
  title: "禁止承租人用租金報稅",
  detail: "這一條不讓承租人把租金支出拿去報稅。適用條件：租來住的房子，而且這一條是房東事先擬好的制式契約條款。符合時，內政部「住宅租賃定型化契約應記載及不得記載事項」不得記載事項第 3 點規定不能這樣寫，依消費者保護法第 17 條，違反的條款無效，契約其他部分原則上仍有效（同法第 16 條）。個人房東也適用，因為租賃住宅市場發展及管理條例第 5 條把出租人與承租人視為具消費關係。店面、辦公室等不是租來住的租約，不適用這份公告。",
  legalBasis: [
    "住宅租賃定型化契約不得記載事項第 3 點",
    "消保法 §17",
    "租賃住宅市場發展及管理條例 §5"
  ],
  suggestion: "刪掉這一條，或改成「承租人得依法申報租賃費用支出」。",
  referLawyer: false
};
const HOUSEHOLD: RiskFinding = {
  id: "lease-no-household-registration",
  level: "yellow",
  title: "禁止承租人遷入戶籍",
  detail: "這一條不讓承租人把戶籍遷進來。適用條件：租來住的房子，而且這一條是房東事先擬好的制式契約條款。符合時，內政部「住宅租賃定型化契約應記載及不得記載事項」不得記載事項第 4 點規定不能這樣寫，依消費者保護法第 17 條，違反的條款無效，契約其他部分原則上仍有效（同法第 16 條）。個人房東也適用，因為租賃住宅市場發展及管理條例第 5 條把出租人與承租人視為具消費關係。店面、辦公室等不是租來住的租約，不適用這份公告。",
  legalBasis: [
    "住宅租賃定型化契約不得記載事項第 4 點",
    "消保法 §17",
    "租賃住宅市場發展及管理條例 §5"
  ],
  suggestion: "刪掉這一條，或改成「承租人得遷入戶籍，租約結束時應遷出」。",
  referLawyer: false
};
const ENTRY: RiskFinding = {
  id: "lease-landlord-enters-anytime",
  level: "yellow",
  title: "房東可以隨時進屋，或不必先通知",
  detail: "這一條讓房東不用先和承租人約時間就能進去。房子交給承租人後，出租人在租期內應保持適合約定使用的狀態（民法第 423 條）；住宅制式租約的公告也寫明，出租人為了修繕要做的必要行為，應在相當期間前先通知（應記載事項第 9 點）。公告沒有逐字規定其他進屋情形，這裡是提醒容易起爭執，不是說這一條一定無效。",
  legalBasis: [
    "民法 §423",
    "住宅租賃定型化契約應記載事項第 9 點"
  ],
  suggestion: "改成事先約時間，例如「出租人因修繕或查看屋況需要進入時，應於三日前通知承租人並約定時間；發生火災、漏水等緊急情況時不在此限」。",
  referLawyer: false
};

const TENANT = "(?:乙方|承租人|承租方|房客|租客)";
const LANDLORD = "(?:甲方|出租人|出租方|房東|屋主)";
// 「承租人（以下簡稱甲方）」：甲乙和一般寫法相反，看不出誰是誰就不判斷。
const SWAPPED = /(?:承租[人方]?|房客)[^。;\n出乙]{0,30}甲方|甲方[^。;\n出乙]{0,20}(?:承租|房客)|甲方為(?:住戶|租客)(?=$|[,。;!?\r\n]|以下|乙方)|乙方為(?:屋主|房東|出租人)(?=$|[,。;!?\r\n]|以下|甲方)/;
const RENT = "(?:租金|房租|租賃費用)";
const HERE = "(?:本|該|此)?(?:租賃|承租|出租)?(?:屋|房屋|住宅|標的|房間|套房|雅房|址|地址|處所)(?:內|地址)?";
const ACTS: [RiskFinding, string][] = [
  [SUBSIDY, "(?:申請|請領|申領|領取|申辦)(?:政府|內政部|中央|任何|各項|各類|形式之?){0,4}(?:租金補貼|租金補助|租屋補貼|租屋補助|房租補貼|房租補助|租屋津貼|租補)(?:之?申請|方案)?"],
  [TAX, `(?:申報|列報)(?:綜合所得稅)?(?:本屋|房屋)?${RENT}(?:支出)?(?:列舉|特別|扣除額?|或){0,4}|${RENT}(?:支出)?(?:用於|作為|拿去|辦理)?(?:報稅|抵稅|節稅|(?:申報|列報|列為)(?:綜合|個人){0,2}(?:所得稅|綜所稅)?[之的]?(?:列舉|特別)?(?:扣除額?)?)(?:扣抵|使用)?`],
  [HOUSEHOLD, `戶[籍口](?:(?:遷入|遷至|設於|登記[於在])(?:${HERE})?)|(?:申請|辦理)?(?:遷入|設立|登記|申報|辦理)(?:其|個人)?戶[籍口](?:遷入|登記)?|設籍(?:[於在]${HERE})?|戶籍(?:遷入)?登記`],
];
const BAN = "(?:均|皆|亦|也|並|且|絕對|一律)?(?:(?:同意|承諾|保證)(?:於(?:租賃|承租)期間)?不得?|不得|不可以?|不能|不准|不許|禁止|嚴禁)";
const ANY_ACT = ACTS.map(([, act]) => act).join("|");
// 整句比對，不在逗號切開：「租期屆滿後，乙方得申請租金補貼」帶條件，不算相反許可。
const PERMISSIONS = ACTS.map(([finding, act]) => [finding, whole(`(?:雙方同意)?${TENANT}(?:得|可|可以)(?:${act})`)] as const);
// 「不得」和被禁止的事中間只認得這些說法：「以本租約向政府」「將其」
const USING = "(?:自行|擅自|逕行|再)?(?:(?:以|用|就|於|在|持|憑|利用|將)(?:本|此|該)?(?:租賃|承租|住宅|房屋|租)?(?:契約|合約|約|房屋|屋|標的|住宅|處所?|地址|址)(?:之|的)?(?:地址|住址|所在地)?)?(?:自行)?(?:向[^,]{0,4}(?:政府|機關|國稅局|內政部|事務所))?(?:將|把)?(?:其|本人|個人|家人|同住家屬)?(?:之|的)?(?:辦理|提出|作為)?";
const BANNED = whole(`${TERM}?(?<who>${TENANT}(?:[及與]其?(?:同住)?家[屬人])?${TERM}?(?:連同家[屬人])?)?${BAN}(?<acts>${USING}(?:${ANY_ACT})(?:[、或及與和並](?:辦理|將)?(?:${ANY_ACT})){0,2})`);
const UNTOLD = "(?:(?:不經|無須|無需|毋須|毋庸|不必|不用|不)(?:事先|事前)?(?:通知|告知|預告))?";
const LOOK = "(?:進行)?(?:檢查|查看|查驗|檢視|巡查|巡視|抄)(?:(?:房屋|屋況|屋內|狀況|使用情形|消防|設備|電表)[與及和、]?){0,3}";
const ANY_TIME = whole(`${TERM}?(?<who>${LANDLORD})?${TERM}?(?:得|可以?|有權)${TERM}?${UNTOLD}(?:隨時|任意時間)${UNTOLD}(?:持(?:備用|備份)?鑰匙)?(?:自由|自行|逕行|直接|開門)?(?:(?:進入|進出)(?:乙方|承租人|房客)?(?:承租)?(?:之|的)?(?:自用)?${HERE}|進入室內|入內|進屋|進房)(?:${LOOK})?`);
// 搬走以後、交屋以前的事，不是租期內的限制
const NOT_DURING = /(?:退租|返還|交還|點交|清空|搬離|搬遷|遷出|交屋|屆滿|期滿|終止|結束|到期)[^,]{0,12}[前後]/;
const NO_NOTICE = whole(`(?:且|並)?(?:無須|無需|毋須|毋庸|不必|不用|不須|不需|免)(?:事先|事前|另行|先行?|提前)?(?:通知|告知|知會)(?:或徵得)?(?:${TENANT})?(?:同意)?`);

const DEPOSIT_WORD = /押|保證金|擔保金/;
const MONEY = "(?:新[臺台]幣|NT\\$|\\$)?";
const N = "\\d[\\d.]*|[零一二兩三四五六七八九十百千萬壹貳參肆伍陸柒捌玖拾佰仟]+";
const PAY = "(?:交付|繳付|繳交|繳納|支付|給付|收取)?";
const SIGNING = "(?:於(?:簽約|簽訂本(?:契約|租約|約)|入住|交屋)(?:時|當日|同時|前))?";
const DEPOSIT = whole(`(?:${TENANT}|${LANDLORD})?(?:應|須)?${SIGNING}(?:應|須)?(?:一次)?${PAY}(?:押租?金|押租保證金|履約保證金)(?:之|的)?(?:金額|數額|總額)?(?:約定|訂)?(?:為|是|計|共計?|合計|相當於|等於|以|收取?|繳納?|:){0,2}(?:(?<months>${N})個月(?:之|的)?(?:租金|房租)?(?:總額)?(?:(?:共|計|共計|即|合計)${MONEY}(?:${N})[元圓]整?)?|${MONEY}(?<amount>${N})[元圓]整?)(?:予${LANDLORD}|作為(?:履約|租賃)?擔保)?`);
const RENT_IS = whole(`(?:(?:甲乙)?雙方約定)?${TERM}?(?:${TENANT})?(?:應|須)?(?:本(?:租賃|契約|租約)?(?:屋|房屋|住宅|標的)?(?:之|的)?)?(?:每個?月|按月)?(?:應)?${PAY}(?:月租金?|租金|房租)(?:每個?月|為|是|計|共|約定|:){0,2}${MONEY}(?<amount>${N})[元圓]整?`);
const NUMBER = new RegExp(N);
const RETURNED_AT_END = /^[^,但免]{0,12}(?:屆滿|期滿|終止|到期)[^,但免]{0,12}(?:返還|退還)[^,但免]{0,6}$/;
// 談到金額會變、會退、可以不收，或租金不是按月算，就看不出最後收幾個月。
const UNSETTLED = /按[週周日季年]|半年|[季年]繳|一次繳|每(?!(?:個|一)?月)[^,。;\n]{0,4}租|(?:租金|房租)[^,。;\n]{0,4}每(?!(?:個|一)?月)|[週周日年季]租(?!賃)|(?:已|業經|全數|全額)[^,。;\n]{0,8}[退返]|調[高漲升降整]|提高|降為|減為|改為|改以|優惠|折|免收|免付|分期|分[\d一二兩三四]{1,2}[期筆次]|補繳|已退|退回|先前|原押金|舊|(?<![臺台])幣|[日美歐英韓港澳加][圓元]|美金|USD|JPY|CNY|RMB|HKD|EUR|US\$|HK\$|[€£¥]/i;

function deposit(text: string, sentences: string[][], find: FindNumbers): RiskFinding | null {
  if (UNSETTLED.test(text)) return null;
  const about = sentences.filter((clauses) => clauses.some((c) => DEPOSIT_WORD.test(c)));
  if (text.split(/[。;!?\r\n]/).filter((s) => DEPOSIT_WORD.test(s)).length !== about.length) return null; // 有提到押金的句子被略過
  const value = (s: string) => {
    if (/十.?千/.test(s)) return null; // 「十五千元」算不準
    const [hit, more] = find(s);
    return hit && !more && hit.start === 0 && hit.end === s.length ? hit.value : null;
  };
  const deposits: { months?: number; amount?: number }[] = [];
  for (const c of about.flat()) {
    const g = c.match(DEPOSIT)?.groups;
    const n = g && value(g.months ?? g.amount);
    if (g && n) deposits.push(g.months ? { months: n } : { amount: n });
    else if (!RENT_IS.test(c) && !RETURNED_AT_END.test(c) && (NUMBER.test(c) || !harmless(c, true))) return null;
  }
  if (deposits.length !== 1) return null;
  const [{ months, amount }] = deposits;
  const subject = subjectOf(text);
  if (months !== undefined) return depositFinding(subject, months);
  // 租金只能寫一次，寫兩次就不知道以哪個為準
  const rents = sentences.flat().flatMap((c) => c.match(RENT_IS)?.groups?.amount ?? []);
  const rent = rents.length === 1 ? value(rents[0]) : null;
  // 用原文數，被略過的句子也算：「月租金應為30000元（以本項為準）」
  const mentions = text.split(/[,。;!?\r\n]/).filter((c) => /(?<!押)租金|月租|房租/.test(c) && NUMBER.test(c.replace(LEADING_NUMBER, ""))).length;
  return rent && amount && mentions === 1 ? depositFinding(subject, amount / rent, { deposit: amount, rent }) : null;
}

export function checkLeaseText(text: string, find: FindNumbers): RiskFinding[] {
  if (!/租賃|租約|出租|承租|房東|房客/.test(text) || SWAPPED.test(text) || /買賣|勞動契約|聘僱|僱傭|僱用|受僱|員工|勞工/.test(text)) return [];
  const sentences = directSentences(text);
  const found = new Set<RiskFinding>();
  const permissions = text.split(/[。;!?\r\n]/).map((c) => c.replace(LEADING_NUMBER, ""));
  const over = deposit(text, sentences, find);
  if (over) found.add(over);
  if (subjectOf(text) === "other") return [...found];
  // 別的地方另外寫了進屋的條件或限制，就不能說可以隨時進屋。
  const asksFirst = text.split(/[,。;!?\r\n]/).some((c) => /通知|告知|知會|同意|授權|許可|預約|約定時間|進屋|進入|入內|僅限|限於|始得/.test(c) && !NO_NOTICE.test(c) && !ANY_TIME.test(c));
  for (const clauses of sentences) {
    const bans = clauses.map((c) => c.match(BANNED)?.groups);
    if (NOT_DURING.test(clauses.join())) continue;
    const landlordAbove = (i: number) => new RegExp(LANDLORD).test(clauses[i - 1] ?? "");
    const enters = clauses.map((c, i) => { const m = c.match(ANY_TIME); return m !== null && (Boolean(m.groups?.who) || landlordAbove(i)); });
    const last = clauses.findLastIndex((_, i) => bans[i] || enters[i]);
    if (!clauses.every((c, i) => bans[i] || enters[i] || NO_NOTICE.test(c) || harmless(c, i < last))) continue;
    if (enters.includes(true) && !asksFirst) found.add(ENTRY);
    bans.forEach((ban, i) => {
      // 這一段沒寫是誰，就要前面寫的是承租人、而且沒提到房東
      const before = clauses.slice(0, i).join();
      if (!ban || new RegExp(LANDLORD).test(clauses[i]) || (!ban.who && (new RegExp(LANDLORD).test(before) || !new RegExp(TENANT).test(before)))) return;
      for (const [finding, act] of ACTS) if (new RegExp(act).test(ban.acts)) found.add(finding);
    });
  }
  for (const [finding, permission] of PERMISSIONS) {
    if (permissions.some((c) => permission.test(c))) found.delete(finding);
  }
  return [...found];
}
