// Lease rules: deposit over two months' rent, clauses that stop the tenant from claiming tax, household
// registration or rent subsidies, and a landlord who may walk in at any time.
//
// Sources (checked 2026-12-27):
// - 租賃住宅市場發展及管理條例 §4、§5、§7 https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=D0060125
// - 土地法 §99 https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=D0060001&flno=99
// - 消費者保護法 §2、§16、§17 https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=J0170001
// - 民法 §423 https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=B0000001&flno=423
// - 住宅租賃定型化契約應記載及不得記載事項 https://www.ey.gov.tw/File/43BC094940995CFC
//
// The number parser is passed in by risk-rules-text.ts, so this file has no runtime import back to it.

import type { RiskCheckInput, RiskFinding } from "./risk-rules";
import { joinWrapped } from "./wrapped-lines";

interface NumberHit {
  value: number;
  start: number;
  end: number;
}
type FindNumbers = (s: string) => NumberHit[];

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

const DEPOSIT = /押(?:租(?:保證金|金)?|金)|租賃(?:押金|保證金|擔保金額?)|履約保證金|寵物押金|(?:保證金|擔保金)(?!額)/g;
// 鑰匙、門禁卡、寵物等另外收的小額押金；「返還押金」說的是退多少。
const NOT_THE_DEPOSIT = /(?:鑰匙|磁扣|磁卡|門禁卡?|遙控器|裝[潢修]|水電|電費|清潔|設備|退[還回]?|返還|歸還|沒收|扣除|抵充|原)[之的]?$/;
const REACH = 40;
// 「一萬五」是 15,000、「八千五」是 8,500：口語省掉最後一個單位。共用的數字解析照字面讀成 10,005，只在租約這裡補。
const SHORT_NUMBER = /([萬千仟百佰])([\d一壹二貳兩三參叁四肆五伍六陸七柒八捌九玖])$/;
const TENTH: Record<string, number> = { 萬: 1000, 千: 100, 仟: 100, 百: 10, 佰: 10 };
const colloquial = (find: FindNumbers): FindNumbers => (s) =>
  find(s).map((h) => {
    const m = s.slice(h.start, h.end).match(SHORT_NUMBER);
    const digit = m ? find(m[2])[0]?.value : undefined;
    return m && digit ? { ...h, value: h.value - digit + digit * TENTH[m[1]] } : h;
  });
// 「押金：□一個月 ☑三個月」：同一段有勾選時只留有勾的。只有一個空框、沒有勾的多半是項目符號，原文照看。
const TICKED = /☑|☒|✓|✔|■|▣|\[[xv]\]|\([xv]\)/i;
const BOX = /☑|☒|✓|✔|■|▣|\[[xv]\]|\([xv]\)|□|☐|\[\s*\]|\(\s*\)/gi;
const HAS_BOX = new RegExp(BOX.source, "i");
// 「( )年( )月」是填空，不是選項。
const EMPTY_BOX = "(?:□|☐|\\[[ \\t]*\\]|\\([ \\t]*\\)(?![年月日個元號]))";
const EMPTY_BOXES = new RegExp(EMPTY_BOX, "g");
const EMPTY_OPTION = new RegExp(`${EMPTY_BOX}(?:(?!${EMPTY_BOX})[^,])*`, "g");
/** 同一段有兩個以上空框、沒有一個打勾：還沒選，選項都不算約定。 */
const dropUnchosen = (text: string) => text.split(/([。;\n])/)
  .map((part) => ((part.match(EMPTY_BOXES)?.length ?? 0) > 1 ? part.replace(EMPTY_OPTION, "") : part)).join("");
function keepTicked(text: string): string {
  if (!TICKED.test(text)) return dropUnchosen(text);
  const lines = text.split("\n");
  const result: string[] = [];
  for (let i = 0; i < lines.length;) {
    if (!HAS_BOX.test(lines[i])) { result.push(lines[i++]); continue; }
    let end = i + 1;
    while (end < lines.length && HAS_BOX.test(lines[end]) && !/\S/.test(lines[end].slice(0, lines[end].search(HAS_BOX)))) end++;
    const group = lines.slice(i, end).join("\n");
    if (!TICKED.test(group)) {
      result.push(dropUnchosen(group)); // 別的欄位有打勾，不影響這一組還沒選
    } else if (!/(?:□|☐|\[\s*\]|\(\s*\))/.test(group)) {
      result.push(group.replace(BOX, ""));
    } else {
      const matches = [...group.matchAll(BOX)];
      let kept = group.slice(0, matches[0].index);
      matches.forEach((m, k) => {
        const option = group.slice(m.index + m[0].length, matches[k + 1]?.index ?? group.length);
        // 沒勾的只丟掉選項本身；「□三個月租金。乙方不得申請租金補貼。」句號後面是別的條款
        const sentence = option.search(k + 1 < matches.length ? /[。\n]/ : /[。;\n]/);
        kept += TICKED.test(m[0]) ? option.replace(/^\n/, "") : sentence < 0 ? "" : option.slice(sentence);
      });
      result.push(kept);
    }
    i = end;
  }
  return result.join("\n");
}
// 「個月」後面接這些字，說的是期限或別的錢，不是押金幾個月。
// 「兩個月半」的半寫在月後面；要整個認出來，不可以退回去當成兩個月。
const MONTHS = /^個(半)?月(?:(半)(?![數價年])|(?!半(?![數價年])))(?:份)?(?!以?[內前後]|之[內前後]|[起時]|為[限期上]|以[下上]|[之的]?(?:薪|工資|報酬|貨款|管理費|利息|電費|通知|期)|分期|[繳付](?!清後)|(?:租金|房租)?(?:調整|調[降為]|改|降|減)|(?:無息)?[返退]還)/;
const TIMES_RENT = /^倍(?!以?[內下]|為限)/;
const CAP = /(?<!應)(?:超過|逾|高於|大於)|上限|最高|至多/;
// 外幣代碼、符號：沒有匯率，不能和新臺幣比。
const FOREIGN = "(?<![A-Z])(?:USD|JPY|CNY|RMB|HKD|EUR|GBP|KRW|VND|THB|SGD|AUD|CAD|MYR|IDR)|(?:US|HK)\\$|[€£¥]|歐元|英鎊|韓[元圜幣]|越南盾|泰銖|澳[幣元]|加拿大幣|紐幣|新加坡幣|瑞士法郎|馬幣|外幣";
const FOREIGN_MONEY = `(?:${FOREIGN}|美[金元]|人民幣|日[圓幣元]|円|港[幣元]|披索)`;
const IN_FOREIGN = new RegExp(FOREIGN_MONEY, "i");
const ENDS_FOREIGN = new RegExp(`${FOREIGN_MONEY}$`, "i");
// 「30000 元（日幣）」「30000 元日幣」「30000 元,以日幣計」：幣別寫在後面。「60000 元（約美金 2000 元）」是新臺幣，不算。
const FOREIGN_AFTER = new RegExp(`^[元圓]?整?[,(]?(?:均|皆|一律)?(?:以|為)?${FOREIGN_MONEY}(?:計[價算]?|支付)?(?:[),]|$)`, "i");
const OTHER_TALK = new RegExp(`${FOREIGN}|租期|租賃期|期[間限]|屆滿|期滿|退|還|歸|終止|通知|提前|遲|欠|違約|扣|罰|沒收|抵|搬|解約|每日|分期|保留|保管|無息|免|費|利息|[定訂]金|第.期|[及與和]|美[金元]|人民幣|日[圓幣]|港[幣元]`, "i");
// 逗號後面還在講同一筆押金：「押金,雙方約定為四個月」「押金,乙方應於簽約時一次付清 60,000 元」。
// (?=(…))\1 讓每個詞只有一種切法：「共計」「給付」「NT$」拆開也符合，重複很多次時會算到當機。
const SAME_DEPOSIT =
  /^(?:(?=(雙方|約定|同意|[甲乙]方|承租人|出租人|房東|房客|應|須|需|於|在|簽約|簽訂|本約|本契約|之?同時|當[日天]|時|一次|交付|給付|繳付|支付|付清|繳[納交清]|預?付|收取|共計|共(?!計)|合計|計|為|即|相當於|等於|以|新[臺台]幣|NT\$|NT(?!\$)|\$|金額|現金|給(?!付)|向|[:()]))\1){0,24}$/;
const CONNECTS = /^整?[,(]{0,4}(?:即|相當於|等於|等同|約當|約為|合計|共計|共(?!計)|為|=){0,4}$/;
// 「押金分期繳清,共計 60,000 元」講的是總額；「分期繳付,每期 15,000 元」不是。
const INSTALLMENT_TOTAL = /分[^,]{0,2}期[^,]{0,6},?(?=(?:總共|共計?|合計|總計|總額))/;

function sameDeposit(raw: string): boolean {
  const gap = raw.replace(INSTALLMENT_TOTAL, "");
  if (/^於[^,]{0,28}?(?:保管|留存),?(?:金額|數額)(?:約定)?為?(?:新[臺台]幣|NT\$?)?$/.test(gap)) return true;
  if (OTHER_TALK.test(gap) || /後$/.test(gap)) return false;
  const clauses = gap.split(",");
  return !CAP.test(clauses[clauses.length - 1]) && clauses.slice(1).every((c) => SAME_DEPOSIT.test(c) || CAP.test(c));
}

const CURRENCY = /(?:新[臺台]幣|NT\$?|\$)[:為]?$/;
const NOT_AMOUNT = /(?:帳[號戶]|銀行|郵局|分行|代[碼號]|電話|手機|統編|編號|字號|證號|卡號|票號|號碼)[^元圓,]{0,14}$/;
function isMoney(s: string, h: NumberHit): boolean {
  if (FOREIGN_AFTER.test(s.slice(h.end, h.end + 14))) return false;
  const after = s.slice(h.end, h.end + 2);
  if (/^[元圓]|^\/月/.test(after)) return true;
  if (/^[年月日號個%倍坪.\/-]/.test(after)) return false;
  // 「押金匯入帳號123456789012」：帳號、電話、統編不是金額。沒寫「元」又上億的數字也不是。
  if (h.value >= 1e8 || NOT_AMOUNT.test(s.slice(Math.max(0, h.start - 24), h.start))) return false;
  return CURRENCY.test(s.slice(Math.max(0, h.start - 5), h.start)) || (h.value >= 1000 && /^(?:整|[,、()]|$)/.test(after));
}
// 「四個月租金作為押金」「四個月押金」
const MONTHS_FIRST = /^(?:個(半)?月(半)?(?:份)?|月份(?=[之的]?(?:月?租金|房租)))[之的]?(?:月?租金|房租)?(?:總額|金額)?\)?(?:[之的]|,?(?:作為?|做為?|充作|充當|當作|當|為)[之的]?)?$/;
// 「支付新臺幣 60,000 元作為押金」「60,000 元之押金」。金額前面同一句說的是租金，就不是押金。
const MONEY_FIRST = /^[元圓]整?(?:[之的]|,?(?:作為|做為|充作|充當|當作|當|為|併入)[之的]?)?$/;
// 別的錢（租金、其他幣別、清潔費…）或逐日、逐期的金額。
const OTHER_MONEY_BEFORE = new RegExp(`(?:${FOREIGN}|租金|房租|費|薪|美[金元]|人民幣|日[圓幣]|港[幣元]|每|違約|遲|欠)[^,]*$`, "i");
const NOT_AGREED_BEFORE = /(?:不得|不可|不能|不准|禁止|嚴禁|無權|拒絕|超過|逾|上限|最高|至多|退|返還|後|滿|屆|前|租期|期間|沒收|扣|賠)[^,]{0,12}$/;
// 「應於簽約前支付 60,000 元作為押金」「提前支付」「五日前付清」說的是何時付，不是假設或排除這筆錢；「租期屆滿三十日前」仍有「屆滿」擋著。
const PAY_WHEN = /(?:簽約|訂約|簽訂(?:本?[租契合]約)?|入住|進住|搬入|遷入|交屋|起租|(?:租[期約賃]|契約|合約)(?:期間)?(?:開始|起算|生效))日?(?:之|以)?[前後]|(?:房屋)?點交(?:完成)?(?:之|以)?[前後]|(?:入住|進住|搬入|起租)滿[\d一二兩三四五六七八九十]{1,3}個?月後|日(?:之|以)?前|提前(?=[^,]{0,4}(?:付|繳|給|交))/g;
const notAgreed = (lead: string) => NOT_AGREED_BEFORE.test(lead.replace(PAY_WHEN, ""))
  || /(?:不得|不可|不能|無權|禁止)[^,]{0,36}?(?:要求|請求|索取)[^,]{0,8}?(?:給付|交付|支付|繳納|付|繳|交)$/.test(lead)
  || /(?:若|如(?!期|實|數|同)|倘|將來|未來|日後|(?<!同意|合意)改(?:為|作))[^,]{0,18}?(?:時|後|才)[^,]{0,8}$/.test(lead);
// 「四萬五押金」：口語省略「元」
const SHORT_MONEY_FIRST = /^[之的]?(?:作為|充當|當作?)?$/;
// 「押金分兩次繳,每次 27,000 元」：要相乘才是總額。
const EACH_TIME = /^[^,\d元圓]{0,8}?分([\d一二兩三四五六七八九十壹貳參叁肆伍陸柒捌玖拾]{1,2})[次期][^,\d元圓]{0,8},?每[次期][^,\d元圓]{0,8}?(?=[\d一二兩三四五六七八九十壹貳參叁肆伍陸柒捌玖拾])/;
// 「租金連同押金共 45,000 元」：這是租金加押金的總數。
const RENT_INCLUDED = /(?:租金|房租)(?:連同|加上?|以?及|與|和|、|\+)$/;
const SUM_FIRST = /^(?:應付)?(?:一共|總共|共計?|合計|總計)/;
// 「押金原收三個月,現退回一個月,剩餘兩個月續作押金」：原本的數字已經不是現在的押金。
const FORMERLY = /^原(?:收|付|為|繳)[^。]{0,40}?(?:退回|退還|剩餘|剩下)/;

/** 寫明 JPY、日幣等外幣的不算。 */
const isNtMoney = (s: string, h: NumberHit) => isMoney(s, h) && !ENDS_FOREIGN.test(s.slice(Math.max(0, h.start - 8), h.start));

interface StatedDeposit {
  months?: number;
  amount?: number;
  additive?: boolean;
  /** 已經退過一部分、現在還留著的：取代前面寫過的原數。 */
  remaining?: boolean;
}
// 退回一部分以後還留著的，才是現在的押金：先看「剩餘三個月」，只寫「剩餘部分」就用原收減退回。
const MONEY_LEAD = "(?:押金|部分|新[臺台]幣|NT\\$|[的之為計即共了有:]){0,4}$";
const ORIGINAL = new RegExp(`^原(?:先|本|已)?(?:收取?|付|為|繳[納交]?|交付?)${MONEY_LEAD}`);
const GIVEN_BACK = new RegExp(`(?:退回|退還|返還)${MONEY_LEAD}`);
const OFFSET_RENT = /(?:已|現)?(?:抵充?|折抵)(?:月?租金|房租)(?:計|共|為|了|:)?$/;
const LEFT = new RegExp(`(?:剩餘|剩下|尚剩|餘)${MONEY_LEAD}`);
// 剩下的拿去抵房租，或也要還，就不是續留的押金；「租約屆滿時返還」則是還留著。
const NOT_KEPT = /抵|沒收|(?:作為?|充作?|轉為)(?:月?租金|房租)/;
const NOT_USED = /(?:不(?:得|可|能|准)?|禁止|嚴禁|無權)[^,]{0,6}?(?:抵充?|沒收)/g;
// 「剩餘三個月不得退還」「尚未退還」：錢還在房東手上
const NOT_REFUNDED = /(?:不得|不可以?|不能|不予|不再|不會|概不|恕不|不|免|無須|無需|尚未|未|拒絕)(?:要求|請求|主張|辦理)?(?:甲方|房東|出租人)?(?:無息)?(?:退還|退回|返還|歸還|退|還)/g;
const givenBack = (rest: string) => /退|還/.test(rest.replace(NOT_REFUNDED, "")) && !LEASE_END.test(rest);
const LEASE_END = /屆滿|期滿|終止|退租|到期|遷出|搬|解約/;
const NOT_YET = /若|如|倘|將|應|得|可|有權|[時後]/;
// 「若無違約則退回」「屆滿時退回」「滿一年後退回」：還沒退，現在留著的是原本收的全部。「前次租約屆滿時已退回」則是退了。
const REFUND_IF = /若|如(?![數期實上下前])|倘|俟|除非/;
const REFUND_LATER = /屆滿|期滿|終止|退租|到期|遷出|搬|日後|將來|屆時|次年|第[二三四五\d]年|滿[^,]{0,8}[後時]/;
// 「尚未退回二個月」：還沒退。「尚未退還之二個月」說的是剩下的部分，不在此列。
const NOT_GIVEN_BACK = /(?:未|不|沒有?|無[須需]|毋須|拒絕?|暫緩|延後)(?:曾|經|予|能|獲|再|實際|依約|如期|按時|全[數額部]){0,2}(?:退回|退還|返還)(?:押金|部分|新[臺台]幣|NT\$|[為計共了有:]){0,4}$/;
const GAVE_BACK_ALREADY = /^[^。;]{0,30}?(?:已經?|業經)[^,。;]{0,6}(?:退回|退還|返還|抵充?|折抵)/;
const pendingRefund = (between: string) => REFUND_IF.test(between) || NOT_GIVEN_BACK.test(between) || (REFUND_LATER.test(between) && !/已|業經/.test(between));

// 「管理費已退回30000元」「已退回訂金30000元」：退的不是押金
const OTHER_REFUND = /管理費|水電|電費|水費|瓦斯|網路費|清潔費|停車|車位|修繕費|家具|傢俱|仲介費|違約金|利息|[訂定]金|預付|搬[家運]費|鑰匙費/;

/** `text` 從「原收…」開始。讀不出現在還留多少回傳 null。 */
function keptDeposit(written: string, find: FindNumbers): StatedDeposit | null {
  const text = written.replace(/(?<![個\d一二兩三四五六七八九十零點.又])半個月/g, "零點五個月");
  if (!/^原/.test(text)) return null;
  const measure = (h: NumberHit): StatedDeposit | null => {
    const after = text.slice(h.end);
    const month = after.match(MONTHS);
    if (month) return /^[之的]?租[期賃]/.test(after.slice(month[0].length)) ? null : { months: h.value + (month[1] || month[2] ? 0.5 : 0) };
    // 「原收 90000 元（日幣）」後面的退回、剩餘也是日幣；「（約日幣 450000 元）」只是換算
    return isMoney(text, h) && !IN_FOREIGN.test(text.slice(0, h.start).replace(/\(約[^()]*\)/g, "")) ? { amount: h.value } : null;
  };
  const remaining = (d: StatedDeposit | null) => d && { ...d, remaining: true };
  const all = find(text);
  const hits = all.filter((h, i) => !i || !OTHER_REFUND.test(text.slice(all[i - 1].end, h.start).split(",").pop()!));
  if (!hits.length || !ORIGINAL.test(text.slice(0, hits[0].start))) return null;
  // 「滿一年後退回二個月」：「一年」也是數字，要找真正寫退多少的那一個
  const refund = hits.slice(1).find((h) => GIVEN_BACK.test(text.slice(0, h.start)));
  if (refund && /(?:另加|外加|再加|加上|另付|再付|再繳|補收)/.test(text.slice(hits[0].end, refund.start))) return null;
  if (refund && pendingRefund(text.slice(hits[0].end, refund.start))) return measure(hits[0]);
  const left = hits.find((h) => LEFT.test(text.slice(0, h.start)));
  if (left) {
    const rest = text.slice(left.end).split(",")[0];
    return NOT_KEPT.test(rest.replace(NOT_USED, "")) || givenBack(rest) ? null : remaining(measure(left));
  }
  const was = measure(hits[0]);
  if (!was) return null;
  const returned = { months: 0, amount: 0 };
  let previous = hits[0].end;
  let counted = false;
  for (const h of hits.slice(1)) {
    const lead = text.slice(previous, h.start);
    previous = h.end;
    // 「已退回一個月租金及15000元」：後面那筆也是退回的
    const also: boolean = counted && ALSO_RETURNED.test(lead);
    const back = also || GIVEN_BACK.test(lead);
    counted = false;
    if (!back && !OFFSET_RENT.test(lead)) continue;
    // 「屆滿時抵充租金」「得抵充租金」「尚未抵充」：還沒抵，跟還沒退一樣，押金還在房東手上
    if (pendingRefund(lead) || LEASE_END.test(lead) || (!back && /[未不]/.test(lead)) || NOT_YET.test(lead.replace(/(?:已|現|再)?(?:退回|退還|返還)/, ""))) continue;
    const part = measure(h);
    if (!part) return null;
    returned.months += part.months ?? 0;
    returned.amount += part.amount ?? 0;
    counted = true;
  }
  if (!returned.months && !returned.amount) return null;
  const kept = { months: (was.months ?? 0) - returned.months, amount: (was.amount ?? 0) - returned.amount };
  // 「原收四個月,已退回15000元」：單位不同，負的那一份交給外面用月租換算再相減。
  if (was.months ? returned.amount : returned.months) return remaining({ ...kept, additive: true });
  return remaining(was.months ? { months: kept.months } : { amount: kept.amount });
}
const ALSO_RETURNED = /^(?:[元圓]整?|個半?月(?:的?(?:租金|房租|押金))?),?(?:以?及|與|和|暨|並?加|另加|外加|再加|並)(?:退[回還]|返還)?(?:現金|新[臺台]幣)?$/;
// 「雙方同意免收押金 60000 元」：沒有收這筆押金。
const WAIVED = /(?:免(?:除|收|付|繳|予|再|另){0,4}(?:收取|支付|繳[付納]|交付|給付)?|(?<![尚仍還迄])未(?:另|再|予){0,3}收取?|不(?:另|再|需|須|予|用|必){0,4}(?:要?付|給|收取?|支付|繳[付納]?|交付|給付)|無(?:須|需)(?:收取|支付|繳[付納]|交付|給付)?)(?:乙方|承租人|房客)?[之的]?(?:任何|原|全部|全額)?$/;
// 「押金為60000元,但免予收取」：寫了金額卻不收。後面還接別的字（「免付利息」「續約時免收」）就不是免收押金。
const WAIVED_AFTER =
  /^(?:[元圓]整?|半?倍|%|個半?月(?:的?(?:租金|房租))?)?[,(]?(?:但|惟|然|而)?(?:甲乙雙方|兩造|雙方|[甲乙]方|出租人|承租人|房東|房客|同意|約定|現|已|本次|此次|茲){0,4}(?:全[數額部]?|一律|均)?(?:予以)?(?:免(?:予|除|於|再){0,3}(?:收取?|支?付|繳[納交付]?|交付|給付)?|(?:不|無須|無需|毋須|毋庸)(?:予|另|再){0,3}(?:收取?|支付|繳[納交付]?|交付|給付))(?:押租保證金|押租金|租賃保證金|履約保證金|(?:[\u4e00-\u9fff]{1,4})?押金|押租|保證金|擔保金)?(?:$|[,()])/;
// 「押金以三個月租金為上限」「不超過…三個月以內」說的是上限，不是這次收多少；「60,000 元應於七日內繳付」說的是期限，不是上限。
const FOR_OTHER_FEE = /^[元圓]?整?(?:作為?|當作|用作?|是|為|之|的)?[^,押]{0,6}(?:租金|房租|管理費|水電|電費|清潔費|搬[家運]|運費|鑰匙|家具|傢俱|預[繳付])/;
const EACH_CEILING = /^[^,]{0,6}?(?:上限|為限|以下|以內|之內)/;
const CEILING_AFTER = /^(?:個半?月|倍|%|[元圓]整?)[^,\d日天週周於]{0,8}?(?:上限|為限|以下|以內|之內|內)/;
// 「押金由 60,000 元調降為 30,000 元」：後面那個才是現在的押金。
const REVISED = /^(?:[元圓]整?|個半?月半?(?:份)?(?:租金|房租)?),?(?:現|今|嗣|後|經|雙方|合意|同意|協議|約定|議定){0,3}(?:調[降整升高漲]?|降|減|改|變更|下?修[正改]?)[低少]?(?:為|至|成|到|收為?)/;
// 「押金於滿一年後由60000元調降為30000元」「若續約則由…」：調整還沒發生，現在收的是前面那個數字。
const CHANGES_LATER = /(?:若|如(?!下)|倘|續約|滿|次年|第[二三四五\d]年)[^,()]{0,12}$/;
// 「押金不得按三個月租金收取,應按二個月租金收取」：禁止的那個數字不是約定；「不得低於三個月」則真的要收這麼多。
const NOT_THIS_MUCH = /(?:不得|不可|不能|不應|不准|禁止|並非|不是|而非)(?![^,]{0,8}(?:低於|少於|不足|小於))[^,]*$/;
// 上限或調整前的金額後面，仍在講這筆押金實際付多少：「實收每次 15,000 元」「合計 30,000 元」。
const PAID_AFTER_CAP = /每[次期]|[收付繳]|共|合計|總[計額]/;
// 「以 60,000 元作為押金上限,本次實收 30,000 元」：上限寫在「押金」後面，實收在更後面。「已達上限」「不設上限」不算。
const LABEL_CEILING = /^(?:,?(?:此|該)|[(])?[^,()\d元圓日天週周月達超逾無不]{0,6}?(?:上限|限額|最高額|為限|以下|以內|之內)/;
// 「押金上限90000元,本次實收60000元」：上限寫在數字前面，後面才是實收。
const ACTUAL_NEXT = /^[^,]*,(?:但|惟)?(?:甲方|雙方)?(?:本次|此次|這次|實際|實收|現收|目前)/;
const PAID_NOW = new RegExp(`${PAID_AFTER_CAP.source}|實際|本次|此次`);
// 「60,000 元作為押金,雙方同意調降為 30,000 元」：REVISED 從金額的「元」看起，這裡「元」在押金前面，補一個再比。
const revisedAfterLabel = (slice: string): number => (`元${slice}`.match(REVISED)?.[0].length ?? 1) - 1;
// 「甲方不得要求乙方支付押金三個月」：禁止寫在「押金」前面，這個數字不是約定。
// 「不得拒絕支付」「不得遲延繳付」是要付；「不得挪用乙方支付之押金」「不得調漲租金並得收取押金」管的是別件事。
const NOT_TO_COLLECT =
  /(?:不得|不可以?|不能|不應|不准|不許|無權|禁止|嚴禁)(?:(?!拒|遲|延|未|免|不|退|還|扣|抵|沒收|挪|動用|使用|調|漲|轉租|已|將|把|但|惟|[且並而][^,]{0,4}(?:得|應|須|需|可))[^,]){0,16}?(?:收取?|收受|要求|請求|索取?|支付|給付|交付|繳[付納交]?|付|提供)(?:任何|其他|(?:乙方|承租[人方]|房客|租客)(?:將|就|以|把|[之的])?)?$/;
// 「不得收取押金三個月以外之費用」：押金就是三個月。
const BEYOND = /^[^,]{0,8}?(?:以外|之外)/;

// 「已全數退還」「業經全額無息返還乙方」寫在最後：押金已經不在房東手上。退的是管理費、前約押金的不算。
const ALL_RETURNED = /(?:已經?|業經|業已)(?:於[^,]{1,10}?)?(?:全數|全額|全部)(?:無息)?(?:退還|退回|返還)(?:予|給)?(?:乙方|承租[人方]|房客|租客)?(?:押金|保證金)?$/;
function allReturned(text: string): boolean {
  const last = text.split(",").pop() ?? "";
  return ALL_RETURNED.test(last) && !OTHER_REFUND.test(last) && !/前約|舊約|前次|若|倘|[未不]/.test(last);
}

/** 金額寫在「押金」前面，後面卻說那是上限或已經調整：找後面實際付的。讀不出來回傳 null。 */
function paidAfterLabel(slice: string, find: FindNumbers): StatedDeposit | null {
  const change = revisedAfterLabel(slice);
  let seen = change || (slice.match(LABEL_CEILING)?.[0].length ?? 0);
  let revised = change > 0;
  for (const h of find(slice)) {
    if (h.start < seen) continue;
    const gap = slice.slice(seen, h.start);
    if (OTHER_TALK.test(gap) || /租/.test(gap) || !(revised || PAID_NOW.test(gap))) return null;
    const after = slice.slice(h.end, h.end + 40);
    if (WAIVED_AFTER.test(after)) return null;
    const next = after.match(REVISED);
    const cap = next ?? after.match(CEILING_AFTER) ?? (CAP.test(gap) || NOT_THIS_MUCH.test(gap) ? after.match(/^[^,]*/) : null);
    if (cap) {
      seen = h.end + cap[0].length;
      revised = next !== null;
      continue;
    }
    const month = after.match(MONTHS);
    if (month) return { months: h.value + (month[1] || month[2] ? 0.5 : 0) };
    return isMoney(slice, h) ? { amount: h.value } : null;
  }
  return null;
}

// 「各付20000元,合計60000元,但免予收取」：中間重講一次總額，後面的免收、上限仍管整筆。
const RESTATED_SUM = /^([元圓]整?),?(?:合計|共計?|總計|總共|一共)為?(?:新[臺台]幣|NT\$?)?[\d一二兩三四五六七八九十百千萬,]{1,12}[元圓]整?/;
/** 分次繳付的總額：每次的上限、調整前的金額都不算實收。讀不出實收多少回傳 null。 */
function installmentTotal(slice: string, parts: RegExpMatchArray, find: FindNumbers): StatedDeposit | "waived" | null {
  const times = find(parts[1])[0]?.value ?? 0;
  const from = parts[0].length;
  let seen = 0; // 已經看過、不算實收的金額到哪裡
  let revised = false;
  for (const h of find(slice)) {
    if (h.start < from) continue;
    const gap = seen ? slice.slice(seen, h.start) : slice.slice(parts[0].search(/每[次期][^每]*$/), h.start);
    if (seen ? OTHER_TALK.test(gap) || /租/.test(gap) || !(revised || PAID_AFTER_CAP.test(gap)) : h.start !== from) return null;
    // 「押金分三次繳,每次一個月租金」：用幾個月租金寫的也要加總。沒寫「租金」的可能是「每次間隔一個月」，不算。
    const rent = !seen && slice.slice(h.end, h.end + 12).match(/^個(半)?月(半)?(?:份)?的?(?:租金|房租)/);
    if (rent && times > 0) {
      const tail = slice.slice(h.end, h.end + 40);
      if (WAIVED_AFTER.test(tail)) return "waived";
      if (REVISED.test(tail) || CEILING_AFTER.test(tail) || CAP.test(gap) || NOT_THIS_MUCH.test(gap)) return null; // 上限、調整前的月數不是實收
      return { months: times * (h.value + (rent[1] || rent[2] ? 0.5 : 0)) };
    }
    if (!isMoney(slice, h) || !(times > 0) || IN_FOREIGN.test(slice.slice(0, h.start))) return null;
    const after = slice.slice(h.end, h.end + 40);
    if (WAIVED_AFTER.test(after)) return "waived";
    const change = after.match(REVISED);
    const cap = change ?? after.match(CEILING_AFTER) ?? (CAP.test(gap) || NOT_THIS_MUCH.test(gap) ? after.match(/^[元圓]?整?/) : null);
    if (cap) {
      seen = h.end + cap[0].length;
      revised = change !== null;
      continue;
    }
    if (!seen) return { amount: h.value * times };
    // 「每次以 30,000 元為上限,實收 30,000 元」沒說是每次還是全部：當作全部，寧可少報。
    return { amount: !/共|合計|總[計額]/.test(gap) && (revised || /每[次期]/.test(gap)) ? h.value * times : h.value };
  }
  return null;
}
// 「押金60000元,但免收履約保證金」：免的是另一筆。換成等長的字，後面的位置不變。
const WAIVES_NAMED = /(免(?:除|收|付|繳|予){0,3}|(?:不|無須|無需|毋須)(?:另|再)?(?:收取?|支付|繳[納交付]?))(履約保證金|寵物押金|擔保金)/g;

function depositAt(text: string, from: number, to: number, nextLabel: number, find: FindNumbers): StatedDeposit | null {
  const label = text.slice(from, to);
  // 只取這個押金前後用得到的一段，整句很長、押金重複上千次時才不會每次都重抄整句。
  const base = Math.max(0, from - 60);
  const [start, end, next] = [from - base, to - base, nextLabel - base];
  const s = text.slice(base, to + REACH + 100).replace(WAIVES_NAMED, (all, waive: string, name: string) => (name === label ? all : waive + "費".repeat(name.length)));
  const before = s.slice(Math.max(0, start - 30), start);
  if (ENDS_FOREIGN.test(before)) return null;
  // 「押金原收四個月」「原收四個月押金」「原押金四個月」
  const former = before.match(/原[^,原]{0,12}$/)?.[0] ?? "";
  const rest = s.slice(end, Math.min(next, end + 80));
  const left = find(rest).find((h) => LEFT.test(rest.slice(0, h.start)));
  const beforeLeft = left ? rest.slice(0, left.start) : "";
  if (left && /(?:已經?|業經|現)(?:退回|退還|返還)/.test(beforeLeft) && !pendingRefund(beforeLeft) && !IN_FOREIGN.test(beforeLeft)) {
    const tail = rest.slice(left.end).split(",")[0];
    if (NOT_KEPT.test(tail.replace(NOT_USED, "")) || givenBack(tail)) return null;
    const month = MONTHS.exec(rest.slice(left.end));
    if (month) return { months: left.value + (month[1] || month[2] ? 0.5 : 0), remaining: true };
    if (isNtMoney(rest, left)) return { amount: left.value, remaining: true };
  }
  // 「押金60000元,已退回30000元,剩餘30000元續作押金」：沒寫「原收」，但已經退了一部分，也看現在留著的。
  const kept = keptDeposit(`${former === "原" || (!former && !/^原/.test(rest) && GAVE_BACK_ALREADY.test(rest)) ? "原為" : former}${rest}`, find);
  if (kept) return kept;
  const continuing = /原$/.test(before) && /^(?:[^,]{0,18})續(?:由|留|存|作)|^(?:[^,]{0,18})沿用/.test(rest);
  const refundableLater = /(?:屆滿|期滿|終止|到期)[^,]{0,20}後,?(?:甲方|房東|出租人)?(?:始|才)?(?:無息)?(?:退還|退回|返還)$/.test(before) && !/(?:已經?|業經)/.test(before);
  const collateral = /(?:設備|水電(?:結算)?|家具|傢俱|寵物)(?:履約)?保證金$/.test(s.slice(Math.max(0, start - 8), end));
  if ((NOT_THE_DEPOSIT.test(before) && !collateral && !continuing && !refundableLater && !/(?:維持|沿用|續留)原/.test(before)) || WAIVED.test(before)) return null;
  // 房東自己向上手房東繳的擔保金，不是本約房客支付的押金。
  if (/(?:甲方|房東|出租人)[^,]{0,30}?(?:向|給)(?:原|前)?(?:屋主|房東|出租人)[^,]{0,12}?(?:繳|付|交)[^,]{0,4}$/.test(before)) return null;
  if (/(?:若|如|倘)(?:甲方|房東|出租人)[^,]{0,24}?(?:要求|請求|索取)[^,]{0,6}$/.test(before) && /(?:拒絕|不構成違約)/.test(s.slice(end))) return null;
  if (/(?:甲方|房東|出租人)(?:(?!乙方|承租人|房客|租客)[^,]){0,12}(?:提供|給付|交付|支付|繳交|繳納|付予)[^,]{0,10}$/.test(before)) return null;
  if (/(?:甲方|房東|出租人)(?:(?!乙方|承租人|房客|租客)[^,]){0,30},(?:另|再)?(?:提供|給付|交付|支付|繳交|繳納)[^,]{0,10}$/.test(s.slice(Math.max(0, start - 60), start))) return null;
  const afterLabel = s.slice(end, Math.min(next, end + REACH + 20));
  if (/^[之的]?(?:文字|條款|約定)[^,]{0,12}(?:刪除|作廢|撤銷)/.test(afterLabel)) return null;
  const firstClause = afterLabel.replace(/^,/, "").split(",")[0];
  const firstValue = find(firstClause)[0];
  const slice = NAMED_FEE.test(firstClause.slice(0, firstValue?.end ?? firstClause.length)) || /^(?:月租|每月房租|每月租金|房租每月)/.test(firstClause) ? "" : afterLabel;
  if (/半個月(?:寵物|設備|家具|傢俱|水電(?:結算)?)?$/.test(before) && !/(?:退還|退回|返還)[^,]{0,12}$/.test(before)) return { months: 0.5 };
  const forbidden = NOT_TO_COLLECT.test(before) || /(?:不得|不可|不能|不准|無權|禁止|嚴禁)[^,]{0,8}(?:提高|調[高升漲]|增加)[^,]{0,4}$/.test(before)
    || /(?:不得|不可|不能|不准|無權|禁止|嚴禁)(?:將|把)?$/.test(before) && /^(?:調[高升漲]|提高|增加|增收)[^,]{0,8}/.test(slice);
  // 「甲方不得要求乙方押金分三筆各付…」：禁止管到同一子句；逗號後面「,應分三筆各付…」才是約定。
  const barred = (at = 0) => (forbidden && !slice.slice(0, at).includes(",")) || /(?:不得|不可以?|不能|不應|不准|無權|禁止|嚴禁)(?:要求|請求)?(?:乙方|承租[人方]|房客|租客)?(?:將|以)?$/.test(slice.slice(0, at));
  // 分期、分筆付清後又全部退還的，也是沒有押金；要在下面各種分期寫法之前先看。
  if (slice && allReturned(s.slice(end, Math.min(next, end + 140)))) return null;
  const splitPayments = slice.match(/分([\d一二兩三四五六七八九十]{1,2})筆[^。;]{0,32}?各(?:付|繳|交|給)[^,]{0,5}?([\d一二兩三四五六七八九十萬千百,]+)[元圓]/);
  if (splitPayments && !barred(splitPayments.index)) {
    const upTo = (splitPayments.index ?? 0) + splitPayments[0].length;
    if (IN_FOREIGN.test(slice.slice(0, upTo).replace(/\(約[^()]*\)/g, "")) || FOREIGN_AFTER.test(s.slice(end + upTo, end + upTo + 14))) return null;
    // 換成「分三次,每次20000元…」交給 installmentTotal：免收、上限、調整前的金額都不是實收。
    const lead = splitPayments[0].slice(0, -1 - splitPayments[2].length);
    const limit = lead.split(",").pop() ?? "";
    const tail = s.slice(end + upTo - 1, Math.min(next, end + upTo + 100)).replace(RESTATED_SUM, "$1").replace(/每筆|各(?=[付繳交給收])/g, "每次");
    const each = `分${splitPayments[1]}次,每次${CAP.test(limit) || NOT_THIS_MUCH.test(limit) ? "最高" : ""}${splitPayments[2].replace(/^,+/, "")}${tail}`;
    const parts = each.match(EACH_TIME);
    const paid = parts && installmentTotal(each, parts, find);
    return paid === "waived" ? null : paid;
  }
  // 押金三個月分期繳清：三個月是總額，不是三個月後才支付。
  const totalMonths = slice.match(/^\s*([\d一二兩三四五六七八九十]{1,3})個月(?:租金)?分(?:期|[\d一二兩三四五六七八九十]{1,2}[次期])(?:繳|付|交)(?:清|完)/);
  if (totalMonths && !barred()) return WAIVED_AFTER.test(slice.slice(totalMonths[0].length)) ? null : { months: find(totalMonths[1])[0]?.value ?? 0 };
  // 保管期限之後明訂金額；日後退租才返還，不是已退還。
  const keptAmount = slice.match(/^(?:由|交由)[^,]{0,16}?(?:保管|留存)[^,]{0,25}?,?(?:金額|數額)(?:約定)?為(?:新[臺台]幣|NT\$?)?/);
  if (keptAmount) {
    const h = find(slice.slice(keptAmount[0].length))[0];
    if (h && h.start <= 2 && isNtMoney(slice, { ...h, start: h.start + keptAmount[0].length, end: h.end + keptAmount[0].length })) return { amount: h.value };
  }
  const installments = slice.match(/分[\d一二兩三四五六七八九十]{1,2}期/);
  if (installments) {
    if (barred(installments.index)) return null;
    const count = find(installments[0])[0]?.value ?? 0;
    const paymentText = s.slice(end, Math.min(next, end + 140));
    const payments = [...paymentText.matchAll(/第([\d一二兩三四五六七八九十]{1,2})期[^,]{0,24}?(?:給付|交付|繳納|支付|付|繳|交)[^,]{0,6}?[\d一二兩三四五六七八九十萬千仟百佰壹貳參叁肆伍陸柒捌玖拾,]+[元圓]/g)];
    // 「每期一個半月」等不是逐項列金額，留給下面一般規則。
    if (payments.length) {
      const ordinals = new Set(payments.map((p) => find(p[1])[0]?.value ?? 0));
      const last = payments.at(-1)!;
      const afterLast = paymentText.slice(last.index + last[0].length - 1);
      if (WAIVED_AFTER.test(afterLast)) return null;
      // 只有明寫實收總額才優先採用；不把上限、其他費用或幣別不明的總額當成實收。
      const total = afterLast.match(/(?:^|[,，])(?:但|惟|而)?(?:本次|此次|目前)?(?:實際(?:收取?|繳納|支付)|實收|已(?:收取?|繳納|支付))(?:合計|總額|總計|共計?)(?:為)?(?=[\d一二兩三四五六七八九十萬千百零壹貳參叁肆伍陸柒捌玖拾]|新[臺台]幣|NT)/);
      if (total) {
        const label = total.index! + total[0].length;
        // 貨幣符號及千位逗號跟數字一起解析，後面的子句不算入此總額。
        const rest = afterLast.slice(label);
        const h = find(rest)[0];
        if (h && h.start <= 8 && isNtMoney(rest, h)
          && !CEILING_AFTER.test(rest.slice(h.end)) && !FOR_OTHER_FEE.test(rest.slice(h.end))
          && !/^[元圓]整?(?:至|到|[-~～])/.test(rest.slice(h.end))) return { amount: h.value };
        return null;
      }
      // 任何一期缺少、重複、是外幣或只寫上下限，就沒有足夠資訊可合計。
      const ambiguous = payments.some((p, i) => {
        const h = find(p[0]).at(-1);
        if (!h) return true;
        const before = p[0].slice(p[1].length + 2, h.start).replace(/\(約[^()]*\)/g, "");
        const after = paymentText.slice(p.index + p[0].length - 1, payments[i + 1]?.index).replace(/\(約[^()]*\)/g, "");
        return IN_FOREIGN.test(before) || FOREIGN_AFTER.test(after.slice(1, 15))
          || (i === 0 && IN_FOREIGN.test(paymentText.slice(0, p.index).replace(/\(約[^()]*\)/g, "")))
          || CAP.test(before) || NOT_THIS_MUCH.test(before) || CEILING_AFTER.test(after)
          || /^[元圓]整?(?:至|到|[-~～])/.test(after);
      });
      if (ambiguous || count <= 1 || count !== payments.length || ordinals.size !== count
        || [...ordinals].some((n) => n < 1 || n > count)) return null;
      return { amount: payments.reduce((sum, p) => sum + (find(p[0]).at(-1)?.value ?? 0), 0) };
    }
  }
  // 「三位室友平均分擔,每人各出一個月（15000元）」「三位室友各付15000元作為押金」：人數乘上每人那份。
  // 「每人各出一個月租金為上限,實收合計二個月」「…,但免收」：每人那份只是上限或不收，就不相乘。
  for (const [text, people, tail] of [
    [slice, /([\d一二兩三四五六七八九十]{1,3})(?:名|位|人)[^,]{0,12},?每(?:人|位)(?:分別|各)?(?:支付|給付|出|繳|付|交|負擔)/, ""],
    [before, /([\d一二兩三四五六七八九十]{1,3})(?:名|位|人)[^,]{0,10}?(?:各|分別)(?:支付|給付|出|繳|付|交|負擔)(?=[^,]*$)/, slice],
  ] as const) {
    const sharers = text.match(people);
    if (!sharers) continue;
    const from = (sharers.index ?? 0) + sharers[0].length;
    const each = find(text).find((h) => h.start >= from && h.start <= from + 5);
    const month = each && MONTHS.exec(text.slice(each.end));
    if (!each || !(month || isNtMoney(text, each))) continue;
    const rest = text.slice(each.end + (month?.[0].length ?? 0)).replace(/^(?:租金|房租)?(?:作為?|當作?|充作?)?/, "") + tail;
    if (WAIVED_AFTER.test(rest)) return null;
    if (EACH_CEILING.test(rest)) continue;
    const count = find(sharers[1])[0]?.value ?? 0;
    const cash = month && find(rest).find((h) => isNtMoney(rest, h) && /^(?:及|與|和|另加|加上)(?:現金|新[臺台]幣)?$/.test(rest.slice(0, h.start)) && !FOR_OTHER_FEE.test(rest.slice(h.end, h.end + 12)));
    return month ? { months: count * (each.value + (month[1] || month[2] ? 0.5 : 0)), ...(cash ? { amount: count * cash.value, additive: true } : {}) } : { amount: count * each.value };
  }
  if (/^半個月(?:租金|房租)?(?:$|,)/.test(slice)) return { months: 0.5 };
  if (/^(?:[^,]{0,20})(?:係|為|屬)?(?:舊約|前約|前次租約)[^,]{0,12},?(?:已經?|業經)(?:退清|全數退還)/.test(slice)) return null;
  // 分期各筆用月數寫時，照實際繳的各筆相加；「分三個月繳清」沒有各筆月數，不在此列。
  if (/(?:先[付繳收交]|(?:首次|簽約時)[付繳收交])/.test(slice) && /(?:補收?|再補[付繳收交]|再[付繳收交]|追加)/.test(slice) && !NOT_TO_COLLECT.test(before)) {
    const parts = find(slice).filter((h) => (MONTHS.test(slice.slice(h.end)) || (isNtMoney(slice, h) && !FOR_OTHER_FEE.test(slice.slice(h.end, h.end + 18)))) && /(?:先[付繳收交]|(?:首次|簽約時)[付繳收交]|補收?|再補[付繳收交]|再[付繳收交]|追加)$/.test(slice.slice(Math.max(0, h.start - 4), h.start)));
    const tails = parts.map((h) => s.slice(end + h.end, end + h.end + 40));
    if (tails.length >= 2 && WAIVED_AFTER.test(tails[tails.length - 1])) return null;
    const cash = parts.filter((h) => !MONTHS.test(slice.slice(h.end)));
    // 全部都寫金額的，交給後面照金額加。
    if (parts.length >= 2 && cash.length < parts.length && !tails.some((t) => CEILING_AFTER.test(t))) return {
      months: parts.reduce((sum, h) => {
        const month = MONTHS.exec(slice.slice(h.end));
        return month ? sum + h.value + (month[1] || month[2] ? 0.5 : 0) : sum;
      }, 0),
      ...(cash.length ? { amount: cash.reduce((sum, h) => sum + h.value, 0), additive: true } : {}),
    };
  }
  if ((RENT_INCLUDED.test(before) && SUM_FIRST.test(slice)) || FORMERLY.test(s.slice(end, end + 60))) return null;
  // 同一筆押金分兩次交付，或月數之外明寫另加現金，須合計。
  const moneyHits = find(slice).filter((h) => isNtMoney(slice, h));
  const firstMoney = moneyHits[0];
  // 「先付…,交屋再付…,入住再付…」：每一筆都要加；「再付15000元租金」是租金
  const added = !firstMoney ? [] : moneyHits.slice(1).filter((h, k) => /(?:再補[付繳收交]?|再繳|再付|再交|另加|外加|再加|加上|另付|另繳)(?:現金|新[臺台]幣|NT\$)?$/.test(slice.slice(Math.max(moneyHits[k].end, h.start - 16), h.start))
    && !FOR_OTHER_FEE.test(slice.slice(h.end, h.end + 18)));
  const addedMoney = added.at(-1);
  const monthExtra = firstMoney && !FOR_OTHER_FEE.test(slice.slice(firstMoney.end, firstMoney.end + 18)) && /(?:另加|外加|再加|加上|以?及|與|和|暨|並加?收?)(?:現金|新[臺台]幣|NT\$)?$/.test(slice.slice(Math.max(0, firstMoney.start - 16), firstMoney.start));
  // 免收、不得收、上限、改過金額的，交給下面逐筆判斷。
  const settled = !forbidden && !LABEL_CEILING.test(slice) && !revisedAfterLabel(slice) && !(addedMoney && (WAIVED_AFTER.test(s.slice(end + addedMoney.end, end + addedMoney.end + 40)) || /^[^,]{0,8}(?:為限|以內|之內|上限)/.test(slice.slice(addedMoney.end))));
  if (settled && firstMoney && addedMoney && !monthExtra && !/(?:月租金|每月租金|房租)[^,]{0,10}$/.test(slice.slice(0, firstMoney.start))) return { amount: added.reduce((n, h) => n + h.value, firstMoney.value) };
  const parts = slice.match(EACH_TIME);
  const paid = parts && installmentTotal(slice, parts, find);
  if (paid !== null) return paid === "waived" ? null : paid;
  let amount: number | undefined;
  let ceilingEnd = 0;
  let timesRent = false;
  for (const h of find(slice)) {
    if (h.start > REACH) break;
    if (h.start < ceilingEnd) continue;
    if (forbidden && !slice.slice(0, h.start).includes(",") && !BEYOND.test(slice.slice(h.end))) {
      ceilingEnd = h.end + slice.slice(h.end).search(/,|$/); // 同一子句的數字都是禁止的；逗號後面才可能是實收
      continue;
    }
    const gap = slice.slice(ceilingEnd, h.start).replace(/^,(?=.)/, ceilingEnd ? "" : ",");
    const after = s.slice(end + h.end, end + h.end + 16);
    if (WAIVED_AFTER.test(s.slice(end + h.end, end + h.end + 40))) return null;
    const ceiling = after.match(CEILING_AFTER) ?? (/百分之$/.test(gap) ? after.match(/^[^,\d]{0,4}?(?:上限|為限|以下|以內|之內)/) : null) ?? (CHANGES_LATER.test(gap) ? null : after.match(REVISED)) ?? (NOT_THIS_MUCH.test(gap) || (CAP.test(gap) && ACTUAL_NEXT.test(s.slice(end + h.end, end + h.end + 40))) ? after.match(/^[^,]*/) : null);
    if (ceiling) {
      ceilingEnd = h.end + ceiling[0].length; // 上限、調整前的金額後面才是實收：「…為上限,本次收取 30000 元」
      continue;
    }
    // 「押金為月租金15000元之四倍」：前面那個數字是租金，不是押金。
    const base = /租/.test(gap) && after.match(/^[元圓]整?(?:之|的|乘以?|×|x)(?=[^,]{1,6}(?:倍|個半?月))/i);
    if (base) {
      ceilingEnd = h.end + base[0].length;
      timesRent = true;
      continue;
    }
    // 「押金按月租金乘以2.5計收」
    if (/^按(?:月租金?|房租|每月租金)(?:乘以?|[x×])$/i.test(gap) && !/^[%元圓萬千]/.test(after)) return WAIVED_AFTER.test(s.slice(end + h.end, end + h.end + 40).replace(/^(?:計[收算]|收取?)/, "")) ? null : { months: h.value };
    // 「按月租額之百分之三百計收」「月租的 300%」
    if (/租[^,]{0,6}$/.test(gap.replace(/百分之$/, "")) && (/百分之$/.test(gap) || /^%/.test(after)) && sameDeposit(gap)) return { months: h.value / 100 };
    const later = CHANGES_LATER.test(gap) && REVISED.test(after) ? after.match(/^個(半)?月(半)?/) : null;
    const month = after.match(MONTHS) ?? later;
    if (month && /(?:分[成為作]?|第)$/.test(gap)) continue; // 「押金分三個月繳清」「於第三個月支付」說的是怎麼付、何時付
    if (month || (TIMES_RENT.test(after) && (timesRent || /租/.test(gap + after)))) {
      // 「押金 60,000 元（即四個月租金）」可以；「押金 30,000 元,租期四個月」不行。
      const parts = gap.split(/[元圓]/);
      const linked = parts.length === 1 ? !/[,、].*租金/.test(gap) : CONNECTS.test(parts[parts.length - 1]) && /[^,]$/.test(gap);
      if (linked && (sameDeposit(gap) || later)) return { months: h.value + (month?.[1] || month?.[2] || (!month && /^倍半/.test(after)) ? 0.5 : 0), amount: monthExtra ? added.reduce((n, cash) => n + cash.value, firstMoney.value) : undefined, additive: Boolean(monthExtra) };
    } else if (amount === undefined && isNtMoney(s, { value: h.value, start: end + h.start, end: end + h.end })) {
      if (sameDeposit(gap) && !/[元圓]|[,、].*租金/.test(gap)) amount = h.value;
    }
  }
  if (amount !== undefined) return { amount };
  const notFinal = LABEL_CEILING.test(slice) || revisedAfterLabel(slice) > 0 || WAIVED_AFTER.test(slice);
  for (const h of find(before)) {
    const m = before.slice(h.end).replace(/(?:寵物|設備|家具|傢俱|水電(?:結算)?)$/, "").match(MONTHS_FIRST);
    const lead = before.slice(0, h.start);
    if (notAgreed(lead) || WAIVED.test(lead.replace(CURRENCY, ""))) continue;
    if (m) return notFinal ? paidAfterLabel(slice, find) : { months: h.value + (m[1] || m[2] ? 0.5 : 0) };
    const short = h.value >= 1000 && /[萬千仟]/.test(before.slice(h.start, h.end)) && SHORT_MONEY_FIRST.test(before.slice(h.end));
    if ((short || MONEY_FIRST.test(before.slice(h.end))) && (!OTHER_MONEY_BEFORE.test(lead) || /(?:並|且)[^,]{0,20}(?:給付|交付|支付|繳納|付|繳|交)[^,]{0,4}$/.test(lead))) return notFinal ? paidAfterLabel(slice, find) : { amount: h.value };
  }
  return null;
}
// 「押四付一」；「不得押三付一,應採押二付一」前面那個不是約定
const PLEDGE_AND_PAY = /(?<!(?:不得|不可|不能|不應|不採|禁止|避免|並?非|不是)[^,]{0,8})押(?=[\d一二兩三四五六七八九十]{1,2}(?:個月[,、]?)?付[\d一二兩三四五六七八九十])/g;
// 「美元月租金1000元」「以美元計價,月租金1000元」：幣別寫在前面，不能拿來跟新臺幣押金比。
const FOREIGN_BEFORE = new RegExp(`(?:${FOREIGN}|美[金元]|人民幣|日[圓幣]|港[幣元])(?:計[價算]?,?)?[^,元圓]{0,10}$`, "i");

const RENT_BEFORE =
  /(?:(?<!押|個|[一二兩三四五六七八九十\d])月租金?|每個?月[^年季坪週]{0,20}?(?<!押)(?:租金?|房租)|(?<!押)(?:租金|房租)[^年季坪週,]{0,12}?(?:(?:每個?|一個)月|月[付繳])|(?<![押第\d一二兩三四五六七八九十]|押金|保證金|擔保金|租賃保證金|為|於|以|付|收)一個月(?:的|之)?(?:租金|房租))([^元圓]{0,25})$/;
// 「每月繳納 15,000 元之租金」
const RENT_AFTER = /^[元圓]整?[之的]?(?:租金|房租)/;
const MONTHLY_PAY = /每個?月(?:[^,年季坪週押]{0,12})$/;
const RENT_ONLY_BEFORE = /(?<!押|[個])(?<!月)(?:租金|房租)([^元圓]{0,15})$/;
const MONTHLY_AFTER = /^(?:[元圓]整?)?(?:[,(]?(?:\/|每|按)個?月|,[^,元圓]{0,10}(?:每個?月|按月))/;
const NOT_RENT = new RegExp(`${FOREIGN}|帳|匯|電話|手機|統編|統一編號|身分證|號碼|押|保證金|擔保|違約|罰|遲|逾|坪|年|季|費|調|漲|減|補貼|扣|%|倍|週|個月|美[金元]|人民幣|日[圓幣]|港[幣元]`, "i");

const SUM_NEXT = /^[元圓]整?,?(?:一共|總共|共計?|合計|總計)/;
const INCLUDED_FEE = /,?[內包]?含[^,()元圓]{0,20}[元圓]整?,?(?=一共|總共|共|合計|總計)/g;
// 「不得將月租金虛報為30000元」「不得將月租金調漲超過20000元」：不是約定的租金。「不得遲延繳納月租15000元」才是。
// 「月租金15000元,不得調高為30000元」：沒有真的改，租金還是 15000
const NOT_REVISED = /(?:不得|不可以?|不能|不應|不會|不予|無權|禁止|嚴禁|未|不)[^,]{0,8}(?:調|漲|升|提高|降|減|改|變更)/;
const NOT_AGREED_RENT = /[虛謊浮偽假]報|(?:不得|不可|不能|禁止|不應)[^,]*(?:申報|填報|登載|記載|漲|調[高整升降]|提高|改為|改收|變更為|升[為至到]|超過|逾)/;

const NAMED_FEE = /管理費|水電|電費|水費|瓦斯|網路費|清潔費|停車|車位|修繕費|家具|傢俱|仲介費|違約金|賠償金|補償金|利息/;

// 租金改過好幾次時，用最後講定的那一個。第 1 組是調高：只在先前調降過時才需要看，其他情形本來就取最高的。
const REVISED_TO = "(?:(調[高升漲增]|上調|提高|漲|升|增加|恢復|回復|調回|改[定訂]|重[定訂])|調降|調減|調整|變更|減|降|改)(?:為|成|至|到)";
const RENT_REVISED = new RegExp(`(?:月租金?|每月房租|房租每月|每月租金)[^押保,]{0,24}?${REVISED_TO}`, "g");
// 「調降為10000元,嗣後又調高為20000元」：後面省略「月租金」，仍在講同一筆租金。
const REVISED_AGAIN = new RegExp(`^(?:[元圓]整?)?,?(?:甲乙|雙方|兩造|嗣|隨|其|之|最|後|終|又|再|復|另|現|已|經|並|而|但|惟|同意|合意|協議|約定|將|月?租金|房租){0,10}${REVISED_TO}`);
const RAISED_LATER = /若|如|倘|續|滿|次年|第[二三四五\d]年|得|日後|將來/;

/** 每月租金。寫了好幾個（例如逐年調漲）就用最高的，寧可少報。讀不到回傳 null。 */
function findMonthlyRent(sentences: string[], find: FindNumbers): number | null {
  let best: number | null = null;
  let revisedRent: number | null = null;
  let rentJustRevised = false;
  for (const written of sentences) {
    const cutLater = settled(written).search(REVISED_LATER);
    const raiseLater = written.search(RAISED_LATER);
    // 記下這次改成多少，回傳金額後面的位置；讀不到金額回傳 null。
    const apply = (m: RegExpMatchArray, at: number): number | null => {
      const from = at + m[0].length;
      const tail = written.slice(from, from + 40);
      const current = find(tail).find((h) => h.start <= 8 && isNtMoney(tail, h));
      if (!current) return null;
      const later = m[1] ? raiseLater : cutLater;
      if (!(later >= 0 && later < from) && !NOT_REVISED.test(m[0]) && !NAMED_FEE.test(m[0]) && (!m[1] || revisedRent !== null)) revisedRent = current.value;
      return from + current.end;
    };
    const followUps = (from: number | null) => {
      for (let at = from; at !== null;) {
        const again = written.slice(at, at + 60).match(REVISED_AGAIN);
        at = again && apply(again, at);
      }
    };
    if (rentJustRevised) followUps(0);
    const revisions = [...written.matchAll(RENT_REVISED)];
    for (const m of revisions) followUps(apply(m, m.index));
    // 下一句「嗣又調高為…」接著講租金；這一句還提到押金或別的費用就看不出是哪一筆。
    rentJustRevised = (revisions.length > 0 || (rentJustRevised && REVISED_AGAIN.test(written))) && !/押|保證金|擔保金/.test(written) && !NAMED_FEE.test(written);
    // 已調租時，舊金額不再是換算押金的分母；新金額常省略「月租」。「月租金15000元,管理費改為1000元」改的是管理費。
    const s = written.replace(/(?:月租金?|每月房租|房租每月|每月租金)[^押保。;]{0,40}?(?:(?:調[整高漲升]|提高|漲|升|改|變更)(?:為|成|至|到)|改收)/, (cut) => (cut.split(",").length > 2 || NAMED_FEE.test(cut) || NOT_REVISED.test(cut) ? cut : "月租金"))
      // 調降只認已經講定的；「若續約」「第二年起」才降的，現在還是原本的租金。
      .replace(/(?:月租金?|每月房租|房租每月|每月租金)[^押保。;]{0,40}?(?:調降|降|減|調減)(?:為|成|至|到)/, (cut) => (cut.split(",").length > 2 || REVISED_LATER.test(settled(cut)) || NAMED_FEE.test(cut) || NOT_REVISED.test(cut) ? cut : "月租金"));
    if (!/租/.test(s)) continue;
    for (const h of find(s)) {
      if (h.value <= (best ?? 0) || !isMoney(s, h)) continue;
      if (/^[元圓]整?(?:作為|充作|充當)(?:押金|保證金|擔保金)/.test(s.slice(h.end, h.end + 18))) continue;
      // 「每月租金15000元至20000元」：前一個金額的「元」不是斷句，範圍要看到高的那一頭。
      // 「每月租金(含管理費1000元)共15000元」：括號裡是其中一項，後面的總額才是租金。
      const lead = s.slice(Math.max(0, h.start - 50), h.start).replace(/\([^()]*\)/g, "").replace(INCLUDED_FEE, "");
      const said = lead.split(",").pop() ?? "";
      if (!/租/.test(said) && /(?:押金|保證金|擔保金)[^,]{0,25}?個月(?:租金|房租)/.test(lead)) continue;
      if (FOREIGN_BEFORE.test(lead) || NOT_AGREED_RENT.test(said) || (/不得|不可|不能|禁止/.test(said) && /^[元圓]?整?[^,]{0,4}(?:[虛謊浮偽假]報|申報|填報|登載)/.test(s.slice(h.end, h.end + 14)))) continue;
      // 「每坪月租金1000元」「月租金每人5000元」「月租金1000元/坪」是單價，不是整間的月租。
      if (/每[坪人房間床][^,元圓]{0,16}$/.test(lead) || /^[元圓]?整?(?:\/|每|\(每)[坪人房間床](?!\d)/.test(s.slice(h.end, h.end + 7))) continue;
      if (/\([^()]*含[^()]*$/.test(lead) || (/含[^,()元圓]*$/.test(lead) && SUM_NEXT.test(s.slice(h.end, h.end + 8)))) continue;
      const before = lead.replace(/[元圓](?=(?:至|到|~|～|-|–|—|或)(?:新[臺台]幣|NT\$?|\$)?$)/, "").split(/[元圓]/).pop() ?? "";
      const m = before.match(RENT_BEFORE) ?? (MONTHLY_AFTER.test(s.slice(h.end, h.end + 20)) ? before.match(RENT_ONLY_BEFORE) : null);
      if (!m && RENT_AFTER.test(s.slice(h.end, h.end + 6)) && MONTHLY_PAY.test(before) && !NOT_RENT.test(before)) best = h.value;
      if (m && !(/\d{4}|\d,\d{3}/.test(m[1]) && !/[至到~～\-–—或]$/.test(m[1])) && !NOT_RENT.test(m[1].replace(/[不內包]?含[^,)為]{0,12}/g, ""))) best = h.value;
    }
  }
  return revisedRent ?? best;
}
// 「另收租賃保證金」是多收一筆，要加總；「或另付」「改收」是擇一，不加。
const ONE_MORE = /(?:另(?:外|行)?|再|加|額外|外加|並)(?:應|須|需|要)?(?:加)?(?:收|付|繳|給|交|支)[^,]{0,12}$|(?:另外?|尚|還)(?:有|計|加|附)[^,]{0,8}$|(?:[元圓]整?|月|租金)(?:以?及|與|和|暨|、|加上?|另)$/;
const INSTEAD = /或|擇一|改(?:收|付|以|為)|代替|取代|抵充|不(?:另|再)|不得|無須|無需/;
// 「押金原為60000元,雙方同意將押金調降為30000元」：後面那個才是現在的押金。有條件的（續約、滿一年後才調）不算，原來的仍要看。
const NOW_REVISED = /^(?:(?:金額|數額|總額)?(?:已|經|業經)?(?:調[整降升高低]?|變更|修[改正]|下修|更正|改|降低?|減[少收]?)(?:為|成|至|到)|改收|僅收|只收|實收)/;
const REVISED_LATER = /若|如|倘|續|滿|後|(?<!即日)起|次年|第[二三四五\d]年|得/;
// 「另收履約保證金15000元,連同押金共30000元」「(即押金二個月)」「該保證金」：說的是同一筆或總數，不是又一筆。
const SAME_OR_SUM = /(?:連同|加上|包含|包括|含|即|稱|為|該|此|上[述開]|前[述開揭]|[兩二三各]筆)[^,]{0,4}$|\($/;
const INCLUDES = /^[(,]?(?:已|內)?(?:包含|包括|含)/;
// 「押金及履約保證金各30000元」：兩筆都是這個數字，拆成兩筆來算。
const EACH_ALIKE = new RegExp(`(${DEPOSIT.source})(?:以?及|與|和|暨|、)(${DEPOSIT.source})(?:應|均|皆|須|需)?(?:分別)?各(?:別)?(?:應|須|需)?(?:為|是|計|收取?|付|繳[納付]?|交付)?([^,]{1,30})`, "g");
// 「押金原為60000元。雙方同意免收押金。」：另起一句講好不收，前面那筆就不算；有條件的（續約、滿一年、信用良好者）不算。
const AGREED = "(?:甲乙雙方|雙方|兩造|合意|同意|協議)[^,\\d]{0,8}";
const NO_LONGER = "(?:免(?:予|除)?(?:收取?|支?付|繳[納交付]?)|不(?:予|再)?(?:收取?|支付|繳[納交付]?))";
const WAIVER_DECIDED = `(?:${AGREED}|(?:本次|此次|現在|現已)[^,]{0,4})`;
const WAIVED_BEFORE_NAME = new RegExp(`${WAIVER_DECIDED}${NO_LONGER}$`);
const WAIVED_AFTER_NAME = new RegExp(`^${WAIVER_DECIDED}${NO_LONGER}(?:,|$)`);
const waivedInFull = (s: string, start: number, end: number) =>
  !/者|時/.test(s.slice(0, start)) && !REVISED_LATER.test(s.slice(0, start))
  && (WAIVED_AFTER_NAME.test(s.slice(end, end + 30)) || (WAIVED_BEFORE_NAME.test(s.slice(Math.max(0, start - 30), start)) && /^(?:,|$)/.test(s.slice(end, end + 1))));

// 「雙方嗣後已同意…調降」「簽約後雙方業經協議…」：「後」說的是過去，事情已經講定，不是還沒發生的條件。
const SETTLED_AFTER = new RegExp(
  "後(?=[^。;調降減改]{0,20}?(?:已經?|業[已經])(?:經|由|甲乙|雙方|兩造|書面|共同|達成){0,3}(?:同意|合意|協議|議定|約定|調|降|減|改|將?月?租|將?房租|將?押金))"
  + "|(?<=嗣|其)後(?=(?:甲乙|雙方|兩造|又|再|另){0,3}(?:同意|合意|協議|議定)|[^。;]{0,40}?即日起)", "g");
const STILL_AHEAD = /明年|來年|隔年|下個?[月期年]|屆|日後|將來|未來/;
/** 把說過去的「後」換掉（長度不變），剩下的才拿去比 REVISED_LATER。 */
const settled = (s: string) => (STILL_AHEAD.test(s) ? s : s.replace(SETTLED_AFTER, "_"));

/** 分期或分攤先算出總額，再扣同一筆押金已退的部分。 */
function afterRefund(d: StatedDeposit | null, portion: string, find: FindNumbers): StatedDeposit | null {
  if (!d || d.remaining) return d;
  let current = d;
  for (const m of portion.matchAll(/(?:已經?|業經)(?:退回|退還|返還)/g)) {
    const lead = portion.slice(Math.max(0, portion.lastIndexOf(",", m.index) + 1), m.index);
    const tail = portion.slice(m.index + m[0].length);
    const h = find(tail)[0];
    if (OTHER_REFUND.test(lead + tail.slice(0, h?.start ?? 0).split(",")[0]) || pendingRefund(lead)) continue;
    if (!h || h.start > 6) return null;
    const month = MONTHS.exec(tail.slice(h.end));
    if (month) current = { ...current, months: (current.months ?? 0) - h.value - (month[1] || month[2] ? 0.5 : 0), additive: current.additive || current.months === undefined, remaining: true };
    else if (isNtMoney(tail, h)) current = { ...current, amount: (current.amount ?? 0) - h.value, additive: current.additive || current.amount === undefined, remaining: true };
    else return null;
  }
  return current;
}

/** 同筆月數加現金之後明訂新總額，應以新總額取代舊組成。 */
function afterCurrentChange(d: StatedDeposit | null, portion: string, find: FindNumbers): StatedDeposit | null {
  if (!d || (!d.additive && !/先[付繳收交][^,]{0,24},?再[付繳收交]/.test(portion))) return d;
  for (const m of portion.matchAll(/(?:雙方|甲乙雙方)?(?:議定|協議|同意)?(?:改收|改為|調整為|調降為|調高為)/g)) {
    const before = portion.slice(0, m.index);
    if (NAMED_FEE.test(before) || /(?<!個)月租|每月房租|每月租金/.test(before) || REVISED_LATER.test(before.slice(-12))) continue;
    const tail = portion.slice(m.index + m[0].length);
    const h = find(tail)[0];
    if (!h || h.start > 4) return null;
    const month = MONTHS.exec(tail.slice(h.end));
    return month ? { months: h.value + (month[1] || month[2] ? 0.5 : 0), remaining: true }
      : isNtMoney(tail, h) ? { amount: h.value, remaining: true } : null;
  }
  return d;
}

const OTHER_CHARGE = new RegExp(`(?<!個半?)月租|(?<!個半?月半?[之的]?)(?:租金|房租)|${NAMED_FEE.source}`);
const REPLACE_OLD_DEPOSIT = new RegExp(`(?:${DEPOSIT.source})(?:(?!${DEPOSIT.source})[^。;]){0,25}?(?:個月|元)(?:(?!${DEPOSIT.source})[^。;]){0,35}?(?:改(?:為|成|收)|調整為|變更為|(?:更正|修正|(?<!調)降)為|僅收|只收|實際(?:押金|保證金)|現版僅收|(?:僅供|只供)[^,]{0,18}?(?:參考|參照),?(?:本期|本次|現|目前)?(?:實際)?(?:收|收取))(?=[^,]{0,12}?(?:個月|元))`);

// 「前次租約採押三付一,該租約已終止」：前一份租約收多少跟這一份無關。「前次租約押金三個月轉作本約押金」則還在。
const OLD_LEASE = /(?:[^,。;]{0,20}(?:係|屬於?|是))?(?:(?:前一[份次]|前次|上一?[份次期]|舊|先前|之前)[之的]?(?:房屋)?(?:租賃)?(?:租約|契約|草約|草案)|前約|舊約|(?:前任|前一任|上一[任位個])[之的]?(?:租客|房客|承租人))[^。;]*?(?=,?(?:本|新|此)(?:次|份)?(?:租賃)?(?:租約|契約|約|租賃)|$)/g;
const CARRIED_OVER = /沿用|延用|轉|續(?!約|租)|留|移作|充作|作為|抵作|併入|計入/;
const currentLeaseOnly = (s: string) => (CARRIED_OVER.test(s) ? s : s.replace(OLD_LEASE, ""));
// 「押金已全數退還」：現在手上沒有押金了
const WITHDRAWS = /^(?:(?!甲方|出租人|房東|屋主|要求|通知|請求|應|須|不得?|未|拒).)*(?:撤回|取消|停止|中止)(?:其|已提出的?|原)?[^,]{0,4}$/;
const REFUNDED_ALL = /^[^,若如倘]{0,12}?(?:(?:已經?|業經)[^,未不]{0,6}(?:(?:全數|全額|全部|如數|悉數)[^,]{0,6}(?:退還|退回|返還)|退清|還清|(?:退還|退回|返還)(?:全部|全額|完畢))|(?:全數|全額|全部|如數|悉數)(?:已經?|業經)(?:退還|退回|返還))/;

function checkDeposit(written: string[], subject: Subject, find: FindNumbers): RiskFinding | null {
  const sentences = written.map((line, index) => {
    let s = /(?:押金|保證金|擔保金)/.test(written[index - 1] ?? "")
      ? line.replace(/^(?:前項|上述|該筆|此筆)(?:金額|數額)[^,]{0,12}?(?:約定|議定|同意)?為/, "押金為") : line;
    if (/(?:押金|保證金|擔保金)/.test(written[index - 1] ?? ""))
      s = s.replace(/(?:將)?(?:該筆|此筆|前述|上述)(?:款項|金額|數額)[^,]{0,8}?(?:調[整升高降]?|補齊|改)(?:並補齊)?至(?=[\d一二兩三四五六七八九十萬千百,]+[元圓])/, "押金");
    // 草案或口頭談過的押金，已由後面實際約定取代。
    s = s.replace(REPLACE_OLD_DEPOSIT, (old) => (
      // 「押金60000元,管理費原為2000元,雙方同意改為1000元」：改的是管理費，押金沒變。
      // 「押金60000元,未經同意不得改收30000元」：沒有真的改。
      /(?:若|如|倘|續約|將來|未來|日後)[^,]{0,16}?(?:改|收|議定)/.test(old) || /(?:不得|不可以?|不能|不應|不會|不予|無權|禁止|嚴禁|不同意|未同意)[^,]{0,10}(?:改|調|變更|更正|修正|降)[^,]{0,3}$/.test(old) || OTHER_CHARGE.test(old.slice(old.match(DEPOSIT)?.[0].length ?? 0)) ? old : old.match(DEPOSIT)?.[0] ?? "押金"));
    const paid = s.match(/(?:簽約|訂約|交屋)時付([\d一二兩三四五六七八九十萬千仟百佰壹貳參叁肆伍陸柒捌玖拾拾佰仟萬]+元)[(]([\d一二兩三四五六七八九十萬千仟百佰壹貳參叁肆伍陸柒捌玖拾]+元)是首月租金,其餘全是(?:押金|保證金|租賃保證金)[)]/);
    if (paid) return `${s},押金${(find(paid[1])[0]?.value ?? 0) - (find(paid[2])[0]?.value ?? 0)}元`;
    const lower = s.match(/(?:不必|不用|無須)(?:交|付|繳)?[\d一二兩三四五六七八九十]{1,3}個月(?:押金|保證金),(?:只|改)?收([\d一二兩三四五六七八九十]{1,3}個月)/);
    if (lower) return `押金${lower[1]}`;
    return currentLeaseOnly(s).replace(/[定訂]金([^,。]{1,18})轉作押金,?/, "押金$1,")
      .replace(/((?:先|首次)[收付繳交])([\d一二兩三四五六七八九十]{1,3}個月)(押金|租賃保證金|保證金)/, "$3$1$2")
      .replace(EACH_ALIKE, "$1$3,另收$2$3")
      .replace(/押(?=[\d一二兩三四五六七八九十]{1,2}個月(?:租金|房租))/, "押金")
      .replace(/(押金):[\r\n]+(?=相當於|等於|約定為)/, "$1")
      .replace(/(押金|保證金|租賃保證金)(?:不用|不必|無須)(?:付|繳|交|收)?[\d一二兩三四五六七八九十]{1,3}個月,([\d一二兩三四五六七八九十]{1,3}個月)(?:就好|即可|為準)/, "$1$2")
      .replace(/原議(?=押金)/, "原收");
  });
  let months = 0;
  let amount = 0;
  let additive = false;
  const clearMain = () => { months = amount = 0; additive = false; };
  let main = ""; // 主押金寫的是哪個名稱
  let early: { name: string; sentence: string } | null = null; // 目前的主押金其實是先寫的「另收…」
  let knownRent: number | null | undefined;
  const rentOf = () => (knownRent === undefined ? (knownRent = findMonthlyRent(sentences, find)) : knownRent);
  const more = new Map<string, { months: number; amount: number; additive: boolean }>(); // 另收的各筆，同名再提到算同一筆
  for (const s of sentences) {
    const terms = [...s.matchAll(DEPOSIT)];
    // 「原約定押四付一,押金調降為二個月」「押金原為四個月,改為押二付一」：照寫的先後算，後改的才算數。
    const pledges = [...s.matchAll(PLEDGE_AND_PAY)];
    const pledgesBefore = (at: number) => {
      while (pledges.length && pledges[0].index < at) {
        const m = pledges.shift()!;
        const lead = s.slice(Math.max(0, m.index - 12), m.index);
        if (/(?:改|調[降整高]|變更|降|議定|約定|採)(?:為|成|採|以)?$/.test(lead) && !REVISED_LATER.test(s.slice(Math.max(0, m.index - 30), m.index).replace(/最後|最終/g, ""))) clearMain();
        months = Math.max(months, find(s.slice(m.index + 1, m.index + 3))[0]?.value ?? 0);
      }
    };
    terms.forEach((m, i) => {
      pledgesBefore(m.index);
      const nextLabel = terms[i + 1]?.index ?? s.length;
      const d = afterCurrentChange(afterRefund(depositAt(s, m.index, m.index + m[0].length, nextLabel, find), s.slice(m.index + m[0].length, nextLabel), find), s.slice(m.index + m[0].length, nextLabel), find);
      if (!d && (more.has(m[0]) || main === m[0]) && (waivedInFull(s, m.index, m.index + m[0].length) || REFUNDED_ALL.test(s.slice(m.index + m[0].length, nextLabel)))) {
        if (!more.delete(m[0])) {
          clearMain();
          main = "";
          early = null;
        }
        return;
      }
      const lead = s.slice(Math.max(0, m.index - 20), m.index).split(",").pop() ?? "";
      const added = d !== null && (ONE_MORE.test(lead)
        || /(?:另加|外加|加收|多付|額外|另須加付|及|與|跟)[^,]{0,18}?(?:設備|水電|家具|傢俱|寵物|履約)?(?:結算)?$/.test(lead)
        || /(?:另|再|追加)[^,]{0,24}(?:補繳|補付|給付|交付)[^,]{0,16}(?:作為|充作|併入)?$/.test(s.slice(Math.max(0, m.index - 36), m.index))) && !INSTEAD.test(lead);
      if (added && !months && !amount) early = { name: m[0], sentence: s };
      else if (added) {
        const was = more.get(m[0]) ?? { months: 0, amount: 0, additive: false };
        // 「簽約時另收擔保金10000元,交屋時再收擔保金10000元」：同名但寫明「再收」，是兩筆。
        const join = /再(?:另|行)?(?:應|須|需|要)?加?(?:收|付|繳|給|交|支)/.test(lead) ? (a: number, b: number) => a + b : Math.max;
        more.set(m[0], { months: (d.months ?? 0) < 0 ? d.months! : join(was.months, d.months ?? 0), amount: (d.amount ?? 0) < 0 ? d.amount! : join(was.amount, d.amount ?? 0), additive: was.additive || Boolean(d.additive) });
        return;
      }
      // 「上述兩筆押金合計30000元」：這是總數，前面各筆不要再加一次。
      const after = s.slice(m.index + m[0].length, m.index + m[0].length + 6);
      if (d && more.size && (/[兩二三各]筆|(?:合計|總計|共計|總共|一共)[之的]?$/.test(lead) || /^(?:的?(?:總額|總數)|合計|總計|共計|總共|一共)/.test(after))) {
        // 「押金30000元,另收履約保證金…,履約保證金合計15000元」：只是另收那一筆的小計
        if (more.has(m[0]) && main && main !== m[0] && !/[兩二三各]筆/.test(lead)) {
          more.set(m[0], { months: d.months ?? 0, amount: d.amount ?? 0, additive: Boolean(d.additive) });
          return;
        }
        more.clear();
        months = d.months ?? 0;
        amount = d.amount ?? 0;
        return;
      }
      // 「另收履約保證金15000元,押金30000元」：另收的寫在前面，後面不同名的才是主押金，兩筆都要算。
      if (d && early && m[0] !== early.name) {
        const rent = rentOf() ?? 0;
        const inMonths = (x: StatedDeposit) => x.months || (rent ? (x.amount ?? 0) / rent : 0);
        const equal = (d.months ?? 0) === months && (d.amount ?? 0) === amount || (inMonths(d) > 0 && inMonths(d) === inMonths({ months, amount }));
        // 換一句又寫同樣的數額，多半是用另一個名稱再講同一筆；寫明是履約保證金、又不是在講退還的才算兩筆。
        const own = s.slice(m.index + m[0].length).split(",")[0];
        const retold = equal && (/退|還/.test(own) || (s !== early.sentence && (![m[0], early.name].includes("履約保證金") || /退|還|抵|扣/.test(s))));
        if (!retold && !SAME_OR_SUM.test(lead) && !INSTEAD.test(lead) && !INCLUDES.test(after) && !(equal && /^(?:共|合計|總計|計)/.test(after))) {
          more.set(early.name, { months, amount, additive });
          clearMain();
          early = null;
        }
      }
      // 「另收擔保金20000元。擔保金20000元於退租時返還」：再提到另收的那一筆，不是主押金
      const again = more.get(m[0]);
      if (d && again && (d.months ?? 0) === again.months && (d.amount ?? 0) === again.amount) return;
      if (d && /(?:目前|現|實際)[^,]{0,6}(?:續留|留存|剩餘|尚存)$/.test(lead)) clearMain();
      if (d && /(?:本次|此次|現在|現已|雙方)[^,]{0,22}(?:合意|同意|協議)?(?:改收|調整|改為)[^,]{0,12}$/.test(s.slice(Math.max(0, m.index - 50), m.index))) clearMain();
      if (d && NOW_REVISED.test(s.slice(m.index + m[0].length, m.index + m[0].length + 12)) && !REVISED_LATER.test(settled(s.slice(0, m.index + m[0].length)).slice(Math.max(0, m.index - 30), m.index))) {
        // 「另收擔保金15000元,擔保金調降為5000元」：調降的是另收的那一筆，主押金不變
        if (again) {
          more.set(m[0], { months: d.months ?? 0, amount: d.amount ?? 0, additive: Boolean(d.additive) });
          return;
        }
        clearMain();
      }
      // 「押金四個月。押金原收四個月,已退回二個月」：後面講的是現在還留多少，前面的原數不再算。
      if (d?.remaining) {
        if (again) {
          more.set(m[0], { months: d.months ?? 0, amount: d.amount ?? 0, additive: Boolean(d.additive) });
          return;
        }
        clearMain();
      }
      if (d && !added && !main) main = m[0];
      if (d?.additive) additive = true;
      if (!d) return;
      // 負的是已退回、單位不同的那一部分，留著等換算後相減。
      months = (d.months ?? 0) < 0 ? d.months! : Math.max(months, d.months ?? 0);
      amount = (d.amount ?? 0) < 0 ? d.amount! : Math.max(amount, d.amount ?? 0);
    });
    pledgesBefore(s.length);
  }
  // 一筆寫幾個月、另一筆寫金額（另收擔保金）：兩筆都要看，不能因為其中一筆沒超過就算了。
  const extras = [...more.values()];
  const extraMonths = extras.reduce((n, e) => n + e.months, 0);
  const extraAmount = extras.reduce((n, e) => n + e.amount, 0);
  const byMonths = months + extraMonths > 0 ? depositFinding(subject, months + extraMonths) : null;
  // 「押金 30000 元,另收履約保證金三個月租金」：知道月租就換算後加總，不知道才只報寫明的月數。
  if (amount + extraAmount === 0 || (byMonths && !extras.length && !additive)) return byMonths;
  const rent = rentOf();
  if (rent === null) return amount < 0 ? null : byMonths;
  // 一筆寫幾個月、另收的寫金額：換成同一種再加
  const total = (additive ? months + amount / rent : Math.max(months, amount / rent)) + extras.reduce((n, e) => n + (e.additive ? e.months + e.amount / rent : Math.max(e.months, e.amount / rent)), 0);
  return depositFinding(subject, total, months + extraMonths > 0 && extras.length > 0 ? undefined : { deposit: amount + extraAmount + (additive ? months * rent : 0), rent });
}

// ----- 禁止承租人報稅、遷戶籍、申請租金補貼 -----
// 「未經甲方同意不得遷入戶籍」的「同意不」不是承諾不做，禁止詞是「不得」。
// 「不供設籍」「恕不接受租補」「謝絕報稅」是房東不讓人辦，口語一樣是禁止。
// 「本屋無法申請租補」說的是房子；「乙方無法申請」是申請不到，不算。
const NOT_OFFERED = "(?<=(?:本[屋址房戶約]|物件|租約|這[間裡]|套房|雅房|房屋)[^,]{0,6})(?:無法|沒辦法|沒有辦法)|無法(?:配合|受理)|不願意?(?:配合)?|不予配合|不供|不接受|不受理|不開放|不提供|不配合|不給|恕不|恕難|謝絕|婉拒";
const BAN = `(不得|不可以|不可|不能|不准|不許|無權|禁止|嚴禁|勿|不同意|不予同意|不允許|不予允許|放棄|拋棄|${NOT_OFFERED}|(?:同意|承諾|保證|切結|約定|答應)[^,不未得]{0,8}?不(?![得可能准許須需必用另再論因影]))`;
// 「不得拒絕承租人遷入戶籍」「不得轉租但得遷入戶籍」 are no ban on the tenant's right.
// 「不得轉租且得申請租金補貼」：「且得」「並可」後面是准許，前面的禁止管不到。
const ALLOWED_NEXT = "[且並而亦也](?:[甲乙]方|[承出]租[人方]|房[東客]|(?:同住)?(?:親友|家屬|家人)|第三人|他人|室友)?[仍亦也均皆]?(?:得|可|有權)";
const GAP = `(?:(?!取消|註銷|撤銷|撤回|塗銷|廢止|拒絕|禁止|限制|阻|妨|干涉|反對|刁難|異議|要求|不得|未能|無法|但|應|${ALLOWED_NEXT})[^,]){0,30}?`;
const RENT_PAID = "(?:租金(?!所得|收入)|房租|租賃費用|租賃支出|租屋支出|租屋費用)";
// 次數要有上限：BAN 重複很多次時，每次都往後掃到句尾會很慢。
const OTHER_FEES = "(?:押金|保證金|押租金|管理費|水電|電費|水費|瓦斯|網路費|修繕費|裝潢|傢俱|家具|仲介費|違約金|清潔費|停車)";
const OTHER_MONEY = `(?:(?!租金(?!所得|收入)|房租|租賃|租屋|租約|契約|合約)[^,]){0,30}?${OTHER_FEES}(?:(?!租金(?!所得|收入)|房租|租賃費|租賃支|租屋)[^,]){0,30}?(?:報稅|抵稅|節稅|扣抵|扣除額)`;
// 「不得將保險費列為扣除額」「不得將醫療支出報稅」：寫明是哪一項，而且不是租金、不是「此項」「收據」。
const OTHER_ITEM = "[^,將把]{0,10}(?:將|把)(?!此|該|其|上[述開]|前[述開揭]|本)(?:(?!租|屋|房|契約|合約|收據|發票|憑證|單據|支付予)[^,]){2,20}?(?:列|作|申報|報稅|抵|扣|充)";
const SUBSIDY = "(?:(?:租金|房租|租屋|住宅|住屋)(?:費用)?(?:補貼|補助|津貼)|租補)";
// 「不得將戶籍遷至別處」是不准遷走，不是不准遷進來。
const NOT_ELSEWHERE = "(?!(?:遷)?(?:至|到|往)?(?:別|他處|他址|他地|其他|外))";
const HOUSEHOLD = "(?:戶籍|戶口)";
const WHO = "(?<who>[甲乙]方|承租[人方]|房[東客]|出租[人方]|租客|屋主)?";
const ALL = "(?:均|亦|也|皆|一律|一概|全部|約定|都|絕對?|請|,)?";
// 「租補及報稅均不接受」：好幾項並列在前面，後面一次說不行。
const LISTED = "(?:[及與和或、](?:申請|辦理?)?(?:租補|租金補[貼助]|報稅|抵稅|設籍|入籍|遷戶[籍口]|遷入戶籍)){0,3}";
const NOT_OK = `(?:${BAN}|不行)`;
// 主題後面直接說不行，後面沒有別的事：「設籍:不可」「報稅一律不行」「租補恕不接受」
const FLAT_NO = "(?:辦理?|受理|接受|配合|開放|提供|同意|可以)?(?=$|[,、)])";
// 「不租補、不報稅、不入戶籍」：沒有「得」「可」的簡短寫法
const PLAIN_NO = "(?<![如若倘是否可得須需必並非要能會無])不(?:再)?";

interface BanRule {
  finding: RiskFinding;
  indirect: RiskFinding; // 要房東同意、一做就受罰
  patterns: RegExp[];
  act: RegExp; // 申請租補、報稅、遷入戶籍這件事本身
}
const BANS: BanRule[] = [];

function addBan(id: string, title: string, clause: string, point: string, right: string, extra: string, suggestion: string, patterns: string[], act: string) {
  BANS.push({
    act: new RegExp(act, "g"),
    // 公告原文只寫「不得記載承租人不得……」，沒有寫到「須房東同意」「一做就受罰」，所以只說是變相限制，不說無效。
    indirect: {
      id,
      level: "yellow",
      title: `變相限制承租人${right}`,
      detail: `這一條沒有直接說不行，但要先經房東同意，或一做就算違約、漲租、終止租約、扣押金或收取費用，等於變相限制承租人${right}。內政部「住宅租賃定型化契約應記載及不得記載事項」不得記載事項${point}寫的是不能約定承租人不得這樣做，沒有逐字寫到這種寫法；算不算違反，要看完整條文與實際情形，這裡是提醒，不是說這一條一定無效。這份公告適用於租來住、而且由房東事先擬好的制式契約；個人房東也適用（租賃住宅市場發展及管理條例第 5 條）。${extra}`,
      legalBasis: [`住宅租賃定型化契約不得記載事項${point}`, "租賃住宅市場發展及管理條例 §5"],
      suggestion,
      referLawyer: false,
      params: { variant: "indirect" },
    },
    finding: {
      id,
      level: "yellow",
      title,
      detail: `${clause}適用條件：租來住的房子，而且這一條是房東事先擬好的制式契約條款。符合時，內政部「住宅租賃定型化契約應記載及不得記載事項」不得記載事項${point}規定不能這樣寫，依消費者保護法第 17 條，違反的條款無效，契約其他部分原則上仍有效（同法第 16 條）。個人房東也適用，因為租賃住宅市場發展及管理條例第 5 條把出租人與承租人視為具消費關係。${extra}`,
      legalBasis: [`住宅租賃定型化契約不得記載事項${point}`, "消保法 §17", "租賃住宅市場發展及管理條例 §5"],
      suggestion,
      referLawyer: false,
    },
    patterns: patterns.map((p) => new RegExp(p, "g")),
  });
}

const NOT_HOME_NOTE = "店面、辦公室等不是租來住的租約，不適用這份公告。";
addBan(
  "lease-no-rent-subsidy", "禁止承租人申請租金補貼", "這一條不讓承租人申請租金補貼。", "第 10 點", "申請租金補貼", NOT_HOME_NOTE,
  "刪掉這一條，或改成「承租人得依規定申請租金補貼」。",
  [
    `${BAN}${GAP}(?:申請|請領|申領|領取|領|申辦|辦理?)[^,]{0,15}?${SUBSIDY}`,
    `${BAN}${GAP}${SUBSIDY}[之的]?(?:申請|請領)`,
    `${SUBSIDY}[^,]{0,4}(?:不得|不可|不能|不准|禁止|嚴禁)(?:送件|提出申請)`,
    `${BAN}租補`,
    `(${NOT_OFFERED}|禁止|嚴禁)[^,]{0,6}?${SUBSIDY}`,
    `${SUBSIDY}[之的]?(?:申請)?${LISTED}[:,]?${WHO}${ALL}${NOT_OK}(?:(?:再|自行)?(?:申請|請領|申領|領取|申辦|辦)|${FLAT_NO})`,
    `${PLAIN_NO}(?:(?:申請|申辦|辦理?|請領)[^,]{0,6}?)?${SUBSIDY}`,
    `不(?:出)?租(?:給|予)[^,]{0,6}?(?:申請|辦理?|領取?)[^,]{0,4}?${SUBSIDY}`,
  ],
  `(?:申請|請領|申領|領取|申辦|辦理?|請)[^,]{0,10}?${SUBSIDY}|${SUBSIDY}[之的]?(?:申請|申辦|辦理)?`,
);
addBan(
  "lease-no-tax-deduction", "禁止承租人用租金報稅", "這一條不讓承租人把租金支出拿去報稅。", "第 3 點", "用租金報稅", NOT_HOME_NOTE,
  "刪掉這一條，或改成「承租人得依法申報租賃費用支出」。",
  [
    // 「不得將押金列為所得稅扣除額」管的是別的錢，不是租金
    `${BAN}(?!${OTHER_MONEY})(?!${OTHER_ITEM})${GAP}(?:報稅|抵稅|節稅|(?:所得稅[之的]?扣抵|扣抵(?:所得稅|綜所稅))|扣除額|扣除項目|(?:特別|列舉)扣除|所得稅[之的]?申報|(?:申報|抵繳?|列報)[^,]{0,6}?(?:所得稅|綜所稅)|(?:申請|辦理)[^,]{0,8}?(?:租金|房租)(?:支出)?扣除)`,
    `${BAN}${GAP}(?:申報|列報)[^,]{0,10}?${RENT_PAID}`,
    `${BAN}${GAP}${RENT_PAID}[^,]{0,12}?(?:申報|列報|所得稅|綜所稅)`,
    `${RENT_PAID}(?:支出)?,?${WHO}${ALL}${BAN}[^,]{0,14}?(?:申報|列報|報稅|抵稅|扣除額|扣除項目|(?:特別|列舉)扣除|報所得稅)`,
    `(?:報稅|抵稅|節稅)(?:使用|用途)?${LISTED}[:,]?${WHO}${ALL}${NOT_OK}${FLAT_NO}`,
    `${PLAIN_NO}(?:(?:得|可)以?)?(?:報稅|抵稅|列報(?:所得稅|綜所稅)|申報(?:所得稅|綜所稅|${RENT_PAID}))`,
    `(?:不要|請勿)[^,]{0,20}?${RENT_PAID}[^,]{0,12}?(?:報稅|抵稅|申報)`,
    `${BAN}${GAP}${RENT_PAID}[^,]{0,20}?(?:稅|報稅)[^,]{0,10}?(?:扣減|減免|扣除)`,
  ],
  // 「乙方如將押金列報扣除額,甲方得終止租約」：報的是別的錢；「將租金及管理費報稅」仍是租金
  `(?<!(?:將|把|以)(?:(?!租|及|與|和|、)[^,]){0,8}${OTHER_FEES}(?:(?!租|及|與|和|、)[^,]){0,6})(?:報稅|抵稅|節稅|(?:申報|列報)[^,]{0,12}?(?:${RENT_PAID}|扣除額|所得稅))|${RENT_PAID}[^,]{0,12}?(?:申報|列報|扣除額)`,
);
addBan(
  "lease-no-household-registration", "禁止承租人遷入戶籍", "這一條不讓承租人把戶籍遷進來。", "第 4 點", "遷入戶籍", NOT_HOME_NOTE,
  "刪掉這一條，或改成「承租人得遷入戶籍，租約結束時應遷出」。",
  [
    `${BAN}${GAP}(?:遷入|遷移|遷|設立|設定|設|辦理|登記|申請|申辦|入)[^,出]{0,10}?${HOUSEHOLD}${NOT_ELSEWHERE}`,
    `${BAN}${GAP}${HOUSEHOLD}[^,出]{0,8}?(?:遷入|遷移|遷至|遷進|遷來|遷過來|遷到|移入|移至|移到|報在|報到|放在|設|登記)${NOT_ELSEWHERE}`,
    `${BAN}${GAP}(?:設籍|入籍|寄籍|寄戶[籍口])`,
    `${BAN}${GAP}(?:作為|做為|當作?|列為)[^,]{0,10}?${HOUSEHOLD}(?:地址|所在地|地$|使用)`,
    `${BAN}${GAP}${HOUSEHOLD}地址(?:改|變更|更改)(?:為|成|到|至)(?:本|此|這[間棟])[^,]{0,8}?(?:地址|房屋|租屋|屋|址)`,
    `${HOUSEHOLD}(?:遷入|登記)?[:,]?${WHO}${ALL}${BAN}(?:遷入|遷移|遷至|遷進|遷來|遷過來|遷到|移入|移至|移到|設|登記|報在)${NOT_ELSEWHERE}`,
    `(?:設籍|入籍|遷戶[籍口]|遷入戶[籍口]|設戶[籍口]|戶[籍口]遷入)${LISTED}[:,]?${WHO}${ALL}${NOT_OK}${FLAT_NO}`,
    `${PLAIN_NO}(?:設籍|入籍|(?:遷入|遷|設|入)${HOUSEHOLD})`,
    // 「戶籍留在原址,不遷入本屋」
    `${HOUSEHOLD}[^,出]{0,12},(?:${PLAIN_NO}|不得|不可以?|不能)(?:遷入|遷進|遷來|移入)`,
  ],
  `設籍|入籍|(?:遷入|移入|遷|設|入|寄|辦理)[^,出]{0,6}?${HOUSEHOLD}(?![^,]{0,4}遷出)|${HOUSEHOLD}[^,出]{0,6}?(?:遷入|遷進|遷來|遷過來|遷到|遷至|移入|設)`,
);
// 甲方通常是房東；寫明「承租人（以下簡稱甲方）」或「甲方（承租人）」時才反過來。
// 只有身分欄與「以下簡稱」等定義才換甲乙方；「為甲方保管鑰匙」不是定義。
const isPartyA = (role: string, verb: string) =>
  new RegExp([
    `(?:${role})[^乙。;\\n]{0,40}?(?:簡|下)稱為?[(「『: ]*甲方`,
    `(?:${role})(?:: ?[^乙。;,\\n()]{0,30}|(?![得為不])[^乙。;,\\n()應須願向替幫]{0,12})\\(甲方\\)`,
    `(?:${role})(?:即甲方|[係為]甲方(?=[。;,、()\\n]|$))`,
    `甲方(?![得可不])[^乙。;,\\n()應予給向將]{0,12}\\([即係為]?(?:${role})\\)`,
    `甲方[: ]{0,2}[即係]?(?:${verb})|甲方為(?:${role})(?=[。;,、()\\n]|$)`,
  ].join("|"));
// 「甲方承租本房屋後轉租予乙方」：甲方是二房東，在這份約裡是出租的一方。
const TENANT_IS_A = isPartyA("承租人|承租方|房客", "承租(?![^。;\\n]{0,30}(?:轉租|分租|出租)[^。;\\n]{0,8}乙方)|房客");
const LANDLORD_IS_A = isPartyA("出租人|出租方|房東|屋主", "出租|房東|屋主");

interface Parties {
  landlord: string;
  tenant: string;
}
const LANDLORD = "出租人|出租方|房東|屋主|甲方";
const TENANT = "承租人|承租方|房客|租客|住戶|訪客|乙方";
const PARTIES: Parties = { landlord: LANDLORD, tenant: TENANT };
const LEASE_WORDS: [RegExp, string][] = [
  [/(?:不受此限制?|不在此列|(?:則)?不適用(?:之|(?:前[項述段]|本[項條]|此)[之的]?(?:規定|約定|限制))?|(?<!排)除外|(?:則)?(?:為|屬|是|作為)?例外)(?=[,，。;；\n]|$)/g, "不在此限"],
  [/發還/g, "退還"], [/賠付|補償(?=乙方|承租人|房客|租客|損失)/g, "賠償"], [/算作違約|構成違約/g, "視為違約"],
  [/抑或|或者/g, "或"], [/並且/g, "且"], [/先行(?=通知|告知|知會|同意|許可|允許|准許)/g, "事先"], [/毋[須需庸]|無庸|不需要/g, "無須"], [/不許/g, "不准"],
  [/外加(?=[^,。;]{0,12}(?:押金|保證金|擔保金))/g, "另收"], [/收下(?=[^,。;]{0,8}(?:押金|保證金))/g, "收取"],
  [/(?:給付|支付|交付|付給?)(甲方|出租人|出租方|房東|屋主)(?:賠償|補償)金?/g, "賠償$1"],
  [/(?:不論|無論|不問|不管)[^,。;]{0,6}(?:經|獲|得|通知|告知|知會)(?:乙方|承租人|承租方|房客|租客)?(?:同意|許可|允許)?(?=[,。;])/g, "無須通知乙方"],
  [/(?:以|將|就)?(?:本約|本屋)?(?:租金|房租)(?:支出)?列舉扣除(?:額)?/g, "申報租金支出"], [/(?<=[,，])押金(?=(?:已經?|業經)(?:退回|退還|返還))/g, ""], [/列舉扣除租金/g, "申報租金支出"], [/加租/g, "調漲租金"], [/參個月/g, "三個月"],
  [/租期結束/g, "租約終止"], [/扣稅/g, "抵稅"], [/辦理戶籍登記(?!資料)/g, "設籍"],
  [/((?:每月)?(?:月租金?|房租|租金)[^,。;]{0,30}?)改收(?=[^,。;]{0,16}[元圓])/g, "$1改為"],
  [/([戶籍口]{2})(?:禁止|嚴禁|不准)(?=掛|遷|設)/g, "$1不能"], [/有權擅自/g, "得擅自"],
  [/(?:禁止|嚴禁)(?=於(?:不|未)[^,。;]{0,10}(?:資格|條件|要件))/g, "不得"],
  [/(甲方|出租人|出租方|房東|屋主)(?:禁止|嚴禁)(?=因(?:乙方|承租人|房客|租客))/g, "$1不准"],
  [/(甲方|出租人|出租方|房東|屋主)(?:不准|不能|不可|無權|禁止|嚴禁)(?=終止|解除|解約|沒收|扣|調高|提高|加收)/g, "$1不得"],
  [/(?<![不無毋])(?:必須|需要)(?=返還|退還|賠償|補償|給付|撤回|取消|補繳|支付|多付|加付|補貼)/g, "應"],
  [/不過(?=不|得|應|須|甲方|乙方|房東|出租人|承租人|租金|房租|押金|修繕|檢查|僅|只|限|以|免)/g, "但"],
  [/撤銷(?=[^,。;\n]{0,4}(?:租金補貼|租屋補助|租補|補貼|戶籍|設籍)[^,。;\n]{0,4}申請)/g, "撤回"], [/未(?=(?:撤回|取消)[^,。;\n]{0,10}申請)/g, "不"],
  [/(?:甲方|出租人|房東|屋主)(?:得|可以?|有權)要求(乙方|承租人|房客|租客)(?=(?:撤回|取消)[^,。;\n]{0,10}申請)/g, "$1應"],
  [/(?<=不得|不可|不能|無權)(?:防止|避免|防範|制止|禁止|攔阻|阻擋)(?=(?:甲方|出租人|房東|屋主)[^,。;\n]{0,8}(?:進|入))/g, "阻止"],
  // 「乙方不得：／1. 飼養寵物。／2. 申請租金補貼。」
  [/(乙方|承租人|房客|租客)(?:不得|不可以?|不能|不准|禁止|嚴禁)[:：][ \t]*\n?(?=[ \t]*[(（]?[1一][)）.、．])/g, "$1不得有下列行為:\n"],
  // 「甲方得因此終止租約」：中間插的字不影響意思
  [/(?<=得|可以?|有權|應|即|將)(?:因此|據此|依此|藉此|以此為由|單方面?|片面|主動|即時|當場|自行)(?=(?:立即|隨時|逕行|提前|無條件)?(?:終止|解除|解約|收回|調[漲高]|漲|提高|加收|沒收|扣))/g, ""],
  [/(?<=[,，;；])然(?=得|可以?|有權|應|須|甲方|乙方|房東|屋主|租客|房客|出租人|承租人|租金|房租|押金|修繕|檢查|僅|只|限|以|免)/g, "但"],
  [/惟(?=(?:得|可以?|有權)隨時|限於)/g, "但"],
  [/(乙方|承租人|房客|租客)(?:無權|禁止|嚴禁)(?=主張[^,。;]{0,8}無效)/g, "$1不得"],
  [/(?:承租人|房客|租客)(?=(?:事先|事前|預先)?(?:同意|許可|允許|准許))/g, "乙方"],
  [/(?:無權|禁止|嚴禁|不准|不能)(?=不(?:申請|請領|申報|列報|報稅|設籍|遷入|配合|讓))/g, "不得"],
  [/(?:禁止|嚴禁|不准)(?=(?:自行|擅自)?(?:撤回|取消)(?:租金補貼|租屋補助|租補)?申請)/g, "不得"],
  [/無權(?=有(?:下列|以下|左列)行為)/g, "不得"],
  [/可以(?=申請租金補貼|申報租金支出|設籍)/g, "得"],
  [/(?:一旦|凡)(?=乙方|承租人|房客|租客|申請|請領|報稅|設籍)/g, "若"],
];
const canonicalWords = (text: string) => LEASE_WORDS.reduce((s, [word, equivalent]) => s.replace(word, equivalent), text);
/** 合約寫明甲方是承租人時，先把甲乙方對調，後面的規則一律當作甲方是房東。 */
const landlordFirst = (text: string) =>
  TENANT_IS_A.test(text) && !LANDLORD_IS_A.test(text) && !/甲方[^。;]{0,30}?(?:向|給)(?:原|前)(?:屋主|房東|出租人)/.test(text)
    ? text.replace(/[甲乙](?=方)/g, (c) => (c === "甲" ? "乙" : "甲")) : text;

const ABUSE_ONLY = /修改|塗改|竄改|更改|空白|虛列|高報|多報|代(?:為|替)?(?:[甲乙]方|[出承]租|房[東客])|(?:他人|別人|第三人)[^,]{0,4}(?:支付|繳|負擔)|未(?:實際|曾)[^,]{0,4}(?:支?付|繳)|虛設|偽造|變造|虛偽|虛假|假(?:資料|收據|發票|憑證)|別人[之的]租約|不實|造假|重複|重覆|冒名|冒用|冒充|詐|浮報|虛報|溢報|超額|逾越|再(?:申請|請領|申領)其他/;
// 「不得使用偽造文件或申請租金補貼」：造假是「或」前面另一件完整的事，後面的申請、遷入本身也被禁止。
// 「不得偽造收據或契約申請」「不得冒名申請或領取」「不得以偽造文件…」造假管的還是申請，不拆。
const RIGHT_WORDS = "(?:租金|房租|租屋)?補[貼助]|租補|申請|請領|申領|領取|申辦|辦理|申報|列報|報稅|抵稅|設籍|入籍|戶籍|戶口|遷入";
const RIGHT_PAPERS = new RegExp(`(?:${RIGHT_WORDS}){1,3}[之的]?(?:所需)?(?:文件|資料|書|表|證明|收據|憑證|單據)`, "g");
const RIGHT = new RegExp(RIGHT_WORDS);
const ACT_FIRST = /^(?:擅自|私自|自行|任意|逕自|逕行|另行|向[^,]{1,8}?)?(?:[將把以持用][^,]{1,10}?)?(?:申請|請領|申領|領取?|申辦|辦理?|申報|列報|報稅|抵稅|節稅|設籍?|入籍|寄籍|遷)(?!書|文件|資料|表|證明|憑證|據|備|施|計)/;
/** 造假與 `ban` 最後那個動作無關時，只回傳最後那個動作；其他情形原樣回傳。`ban` 到申請、遷入為止。 */
function withoutOtherFraud(ban: string, after: string): string {
  if (/^者?[之的]|^[^,或及與和且並]{0,6}(?:姓名|名單|資料|資訊|內容|文件|書|紀錄|記錄|證明|收據|憑證)/.test(after)) return ban;
  const at = Math.max(...["或", "及", "、"].map((c) => ban.lastIndexOf(c)));
  if (at < 0) return ban;
  const [earlier, own] = [ban.slice(0, at), ban.slice(at + 1)];
  return ABUSE_ONLY.test(earlier) && !/以[^,]{0,20}$/.test(earlier) && !RIGHT.test(earlier.replace(RIGHT_PAPERS, "文件")) && ACT_FIRST.test(own)
    && !ABUSE_ONLY.test(own + after.split(/[,或及、且並]/)[0]) ? own : ban;
}
// 「不得於尚未符合申請資格時申請」：只限制還不符合資格的時候。
const NOT_ELIGIBLE = /(?:未|不)(?:符合?|具備?|合於?|達)([^,]{0,36}?)(?:資格|條件|要件|規定)/;
// 前一個逗號子句整句就是資格條件：「乙方不符合申請資格時,不得申請」。房東自己定的條件、「不論是否符合」不算。
const UNQUALIFIED =
  /(?:(?<!符)(?:未|不)(?:符合?|具備?|合於?|達)|無|沒有|喪失|欠缺)([^,]{0,36}?)(?:資格|條件|要件)(?:[之的]?(?:情形|情況|期間))?[時者前]?$|(?:資格|條件|要件)(?:不符合?|不合|未符合?)[時者前]?$/;
const ANY_CASE = /[不無]論|不管|不問|即使|即便|縱|(?:或|及|、)[^,]{0,4}符合?|是否/;
const OTHER_QUALIFICATION = /甲方|[出承]租|房東|屋主|本[契租]?約|轉租|續[租約]|優惠/;
const TOPICS = [/補[貼助]|津貼|租補/, /戶[籍口]|設籍|入籍/, /稅|扣除/];
/** 條件寫在禁止句裡面。「不符合甲方所定條件時」是房東自己設的限制，仍算禁止。 */
function inlineUnqualified(clause: string): boolean {
  const m = clause.match(NOT_ELIGIBLE);
  if (m === null || OTHER_QUALIFICATION.test(m[1]) || ANY_CASE.test(clause.slice(0, (m.index ?? 0) + m[0].length))) return false;
  // 「不得於不符合租金補貼資格時遷入戶籍」：條件和禁止的不是同一件事
  const ban = clause.replace(m[0], "");
  const about = TOPICS.filter((t) => t.test(m[0]));
  return !about.length || about.some((t) => t.test(ban)) || !TOPICS.some((t) => t.test(ban));
}
function onlyUnqualified(previous: string, before: string, ban: string): boolean {
  const m = previous.match(UNQUALIFIED);
  if (!m || ANY_CASE.test(previous) || OTHER_QUALIFICATION.test(m[1] ?? "")) return false;
  // 禁止那一句只能有主詞：「甲方得終止租約且乙方不得申請」是另一件事
  if (!/^(?:則|即|就)?(?:[甲乙]方|承租[人方]|房客|租客)?(?:則|即|就|自|均|皆|仍|如|若|倘|而|逕行?|擅自|自行){0,3}$/.test(before)) return false;
  // 「不符合租金補貼資格時,不得遷入戶籍」：條件和禁止的不是同一件事
  const about = TOPICS.filter((t) => t.test(previous));
  return !about.length || about.some((t) => t.test(ban));
}
// 「不得隱瞞已申請租金補貼之事實」「不得未告知甲方即申請」：禁的是不講，不是申請。
const HIDE = "(?:隱瞞|隱匿|瞞著|謊報|謊稱|未(?:據實|如實|主動|事先|事前|先)?(?:告知|通知|知會|告訴|陳報))";
const HIDDEN = new RegExp(`${HIDE}((?:(?!${HIDE})[^,]){0,80})$`);
const THEN_HIDDEN = new RegExp(`^[後而卻]?(?:故意|刻意)?${HIDE}`);
const IS_FACT = /^[^,]{0,6}?(?:事實|情[形事況]|一事|狀況|結果|紀錄)/;
/** `act` 到申請、遷入這個動作為止，`after` 是同一子句後面的字。 */
function isHiding(act: string, after: string): boolean {
  if (THEN_HIDDEN.test(after)) return true;
  const between = act.match(HIDDEN)?.[1];
  if (between === undefined || /同意|許可|允許/.test(between)) return false;
  // 「不得隱瞞轉租情形或申請租金補貼」：「或」後面是另一件被禁止的事；「或已申請…」「…之事實」仍是隱瞞的內容
  return !/[或及與和且並、](?!已)/.test(between) || IS_FACT.test(after);
}
// 「將戶籍遷入後擅自轉租」：受罰的是轉租、欠租、毀損。「轉租或遷入戶籍」是任一件都受罰，遷戶籍仍然被限制。
const BREACH =
  "(?:轉租(?![人契])|分租(?!套|雅|房(?!屋)|公寓|住宅|[人契型])|頂讓|欠租|[積拖]欠|欠[繳付]|遲[繳付]|(?:未|不)(?:按時|按期|依約|如期|準時)?(?:繳[納付交]?|支付|給付|付)[^,]{0,4}(?:租金|房租)|[毀損][損壞毀]|破壞)";
const OWN_BREACH_NEXT = new RegExp(`^(?:${TENANT})?[^,]{0,4}${BREACH}[^,]{0,8}(?:時|者|後)`);
const BREACH_AFTER = new RegExp(`^([^,]{0,20}?)${BREACH}`);
const BREACH_BEFORE = new RegExp(`^(.*)${BREACH}([^,]{0,20})$`);
const SEPARATE = /[或、及視算則就應須]|[與和](?!他人|別人|第三)|(?<!隨)即|等同|如|若|倘|一旦/;
const NOT_DONE = /(?:不得|不可|不能|禁止|不論|無論|是否|[未無非不]|沒有?)[^,]{0,3}$/;
function breachAfter(after: string): boolean {
  const between = after.match(BREACH_AFTER)?.[1];
  return between !== undefined && !SEPARATE.test(between) && !NOT_DONE.test(between);
}
function breachBefore(before: string): boolean {
  const m = before.match(BREACH_BEFORE);
  return m !== null && !SEPARATE.test(m[2]) && !NOT_DONE.test(m[1]);
}
// 「不得洩漏承租人申請租金補貼之個人資料」「不得將戶籍登記資料提供他人」是保密，不是不准申請、不准遷入。
const CONFIDENTIAL = /洩[漏露]|外洩|外流|透露|揭露|公開|散[布佈播]|(?:資料|資訊|文件|紀錄|記錄)[^,]{0,8}(?:提供|交付|轉交|告知|利用|使用|蒐集)/;
// 「不得申請租金補貼且不得公開本契約」：後面是另一條義務，不能拿來解釋前面的禁令。
const NEXT_DUTY = /[,;]|[且並而及或亦]?(?:不得|不可|不能|不應|應|須|禁止)/;
// 稅務的「扣除額」是申報內容，不是房東的扣押處罰。
const COMPENSATE = "賠償|補償|賠付|給付違約金";
const RETALIATE = new RegExp(`^(?!,?(?:否則|違))[^,]{0,8},?(?:而|就|即|逕|任意|要求|請求|主張){0,4}(?:調|漲|加|增|提高|終止|解除|解約|拒|減|限制|收回|驅|沒收|扣(?!除(?:額|項目))|罰|處|收取|違約金|${COMPENSATE}|遭|受|被|有?不利|歧視|差別)`);
const CONSEQUENCE = /(?:租金|房租|押金|保證金|甲方|房東|出租人)?(?:應|得|可|須|隨|立|即|就|便|則|逕|自動){0,5}(?:調[高漲升]|漲|加[收價租]|多收|提高|終止|解除|解約|收回|沒收|扣|罰)/;
// 「不得申請租金補貼以免洩漏甲方資料」：洩漏是理由，禁止的還是申請
const REASON = /(?:以免|以防|免得|為免|[以為]?避免|[以為](?:保護|維護|確保))[^,]*/g;
// 「乙方或同住親友」「親友或乙方本人」：承租人自己也受限
const TENANT_TOO = /(?:承租人|承租方|乙方|房客|租客)(?:本人|自己)?(?:或|及|與|和|暨|、|連同)|(?:或|及|與|和|暨|、|連同)(?:承租人|承租方|乙方|房客|租客)/;
// 禁止或受罰的主詞若明確是房東、親友等人，不把那人的行為算在承租人身上。
const NON_TENANT_SUBJECT = /(?<![經向跟由得獲])(?:出租人|出租方|房東|屋主|甲方|第三人|第三者|他人|別人|親友|朋友|家屬|家人|同住者|室友|訪客)(?:本人)?(?:如|若|倘|一旦)?(?:不得|不可|不准|不能|不許|得|可)?$/;
const PROTECTS_RIGHT = new RegExp(`(?:${LANDLORD})(?:不得|不可|不能|不准|無權|禁止|嚴禁)[^,]{0,12}(?:拒絕|阻止|不同意|禁止|嚴禁|不准|限制|妨礙|約定|記載|要求)[^,]{0,8}(?:${TENANT})?`);
const LANDLORD_REACTS = new RegExp(`^(?:不得|不可|不能|不准|禁止)(?:於|在|因|以|對)(?:${TENANT})[^,]*(?:後|時|而|即|為由)[^,]{0,8}(?:終止|解除|解約|漲|調高|加收|沒收|扣|驅離)`);
const ACTOR_ROLE = new RegExp(`(${TENANT})|(${LANDLORD}|第三人|第三者|他人|別人|親友|朋友|家屬|家人|同住者|室友)`, "g");
const PROVIDED_DOCUMENT = new RegExp(`(?:${LANDLORD})(?:提供|交付|出具|開立)[之的]?(?:本)?(?:租約|租賃契約|契約書|(?:租金|繳租)?收據|發票|憑證)`, "g");
// 「租賃期間或租約終止後」：租期內也算
const LEASE_TOO = /期[間內中]內?(?:或|及|與|和|暨|、|以及)|存續|自始|[不無]論|自[^,]{0,16}?(?:生效|起租)[^,]{0,4}起[^,]{0,8}?(?:至|到)[^,]{0,8}?(?:屆滿|期滿|終止)/;
const THIRD_PARTY =
  /(?:他人|第三人|第三者|別人|其他人|親友|外人|[非未][^,]{1,8}?[人者]|(?:非|未|沒有?)[^,]{1,16}?(?:親屬|家屬|親友|朋友|友人|同事))(?:如|若|倘)?(?:[之的]?(?:戶籍|戶口|名義)|(?:把|將)戶[籍口]|辦理?|作為?|使用|用|寄|遷|設籍|設戶籍|入籍|寄籍|申請|申報|報稅)/;
// 「租約終止後不得繼續設籍」：租期中可以，結束後本來就要遷出。「租賃期間及終止後均不得」仍是禁止。
const ENDED = /(?:終止|屆滿|期滿|到期|解除|結束|消滅|搬離|搬遷(?!入住|進住|入居)|遷出|遷離|退租)[^,前]{0,10}?(?:後|時|之日起|日起)/;
const DURING = /期[間內]|租期|存續|自始/;
// 「不得於租約生效前遷入戶籍」：還沒起租，本來就不能遷。「生效前後均不得」「生效前及租賃期間」仍是禁止。
const NOT_STARTED = /(?:生效|起租|起始|開始|點交|交屋|入住|簽約|簽訂|訂約)日?之?前(?!後)/;
const ALREADY_ENDED = /(?:租約|契約|合約|租期|租賃)[^,]{0,4}已經?(?:終止|屆滿|期滿|到期|解除|結束|消滅)/;
function outsideLease(s: string, start: number, ban: string): boolean {
  if (/租(?:期|約|賃)[^,]{0,8}?(?:屆滿|期滿|到期|終止)[^,]{0,8}?(?:未續租|不續租)(?:[之的])?者/.test(s.slice(Math.max(0, start - 40), start))) return true;
  // 「不得於租約期滿後繼續設籍」：期滿寫在禁止詞後面；「不得於租賃期間及期滿後」則租期內也禁止
  if ((ENDED.test(ban) || NOT_STARTED.test(ban)) && !/期[間內中]|存續|自始|[不無]論/.test(ban)) return true;
  const said = s.slice(Math.max(0, start - 60), start).split(",");
  const own = said.pop() ?? "";
  if (/(?:清空|騰空|點交|交還|返還)[^,]{0,24}(?:後|翌日|次日)$/.test(said[said.length - 1] ?? "")) return true;
  if (DURING.test(own) || LEASE_TOO.test(own)) return false;
  if (new RegExp(`${NOT_STARTED.source},?(?:[甲乙]方|承租[人方]|房客)?(?:均|皆|亦)?$`).test(s.slice(Math.max(0, start - 60), start)) && !DURING.test(said[said.length - 1] ?? "")) return true;
  if (ALREADY_ENDED.test(own) || ALREADY_ENDED.test(said[said.length - 1] ?? "")) return true;
  return ENDED.test(own) || (new RegExp(`${ENDED.source}$`).test(said[said.length - 1] ?? "") && !LEASE_TOO.test(said[said.length - 1] ?? "")) || (/繼續|仍/.test(ban) && said.some((c) => ENDED.test(c)));
}
// 「不得申請租金補貼或公開本契約內容」是兩件事，後半的保密蓋不掉前半；「…登記資料複製或提供他人」才是同一件。
function ownObject(rest: string): string {
  const first = rest.split(/[或及與和且並](?=(?:對外|向|擅自|任意|私自|自行|將|把)|公開|洩|外洩|揭露|散[布佈播]|提供|透露|外流)/)[0];
  return /資料|資訊|內容|文件|個資|紀錄|情形/.test(first) ? rest : first;
}
// 「不得公開本契約內容或申請租金補貼」：保密只管「或」前面，後面是另一件禁止的事。
// 「不得公開姓名或申請租金補貼之紀錄」公開的對象包含後半，仍是保密。
function ownAct(ban: string, after: string): string {
  if (/^者?[之的]|^[^,或及與和且並]{0,6}(?:姓名|名單|資料|資訊|內容|文件|個資|紀錄|記錄|情[形況事]|事實|證明|結果)/.test(after)) return ban;
  return ban.split(/[或且並、](?=[^或且並、]*$)/).pop() ?? ban;
}
// 「不得向申請租金補貼者收取額外費用」：申請的人是被保護的對象，禁的是對他收費、漲租、趕人。
const AIMED_AT = /^(?:不得|不可以?|不能|不准|不應|禁止|嚴禁)(?:任意|擅自|藉故|另行?)?(?:向|對於?|針對|加收|多收|調[漲高]|提高|沒收|扣留|驅[離趕逐]|終止|解除)(?:任何|已經?|曾|有|依法|合法|為){0,3}(?=申|請|領|辦|列|報|遷|移|設|入|寄|將|把|以|租|房|住|戶)/;
const SUCH_PERSON = /^(?:支出|扣除額?)?(?:者|[之的](?:人|乙方|承租[人方]|房客|租客|住戶|室友))/;
// 「不得向申請租金補貼之室友收費」「不得為申請租金補貼而修改金額」「不得將補貼申請書交予他人」「不得以戶籍登記取代點交」：
// 禁的是別的動作，申請、遷入只是用來形容人、目的或文件。
const OTHER_VERB = /^[^,]{1,6}?(?:調閱|查詢|查閱|索取|蒐集|影印|複製|歧視)/;
const OTHER_OBJECT = /^(?:[之的](?:室友|房客|承租人|租客|人|住戶)|書(?!面)|表|案件|結果|[之的]?(?:所需|需要)|[^,]{0,4}(?:文件|證明|收據|資料|表格|單據)|[^,]{0,2}(?:取代|代替|替代))/;
const OTHER_FEE_AS_RENT = new RegExp(`^(?:不得|不可|不能|不准|禁止|嚴禁)(?:將|把)?(?:(?!租金|房租)[^,]){0,8}${OTHER_FEES}[^,]{0,8}?(?:列入|列為|計入|併入)${RENT_PAID}`);
const PURPOSE = /^(?:不得|不可以?|不能|不准|禁止)為/;
// 「押金於屆滿時退還,乙方不得把它當房租報稅」：「它」是押金。
const DEPOSIT_AS_IT = /^(?:不得|不可以?|不能|不准|禁止)(?:把|將)(?:它|其|之)/;
const PERMIT = /^(?:如|若|倘|是否|即使)|(?:如|若|倘|是否)[^,]{0,8}$/;

// A prohibition quoted alongside an affirmative removal is not evidence of a live restriction.
const REMOVED_CLAUSE = /^\s*(?:本|此|該|前述|上述|本項|前項)(?:一|項|條|款)*(?:約定|條款|記載|規定|特約)?(?:業|已|經|為|由|雙方|當事人|合意|同意|共同|協議){1,7}(?:刪除|撤銷|作廢)(?:$|[，,]|生效)/;

function isBan(s: string, m: RegExpMatchArray, landlordOnly: RegExp, tenant: RegExp): boolean {
  const start = m.index ?? 0;
  const before = s.slice(Math.max(0, start - 30), start).split(",").pop() ?? "";
  const after = s.slice(start + m[0].length, start + m[0].length + 20);
  if (/(?:已|業經)(?:終止|屆滿|失效|作廢)[^,]{0,8}?(?:舊|前)(?:租約|契約)/.test(m[0])) return false;
  if (/(?:非|未|沒有)[^,]{0,20}?(?:親屬|家屬|親友|朋友|同事|第三人|他人),$/.test(s.slice(Math.max(0, start - 40), start))) return false;
  if (PROTECTS_RIGHT.test(before + m[0])) return false;
  // 「甲方不得禁止設籍,亦不得於乙方設籍後解除契約」：乙方做的事只是時間點，禁止的是解約。
  if (LANDLORD_REACTS.test(s.slice(start).split(",")[0])) return false;
  if (/^(?:不得|不可|不能|不准|不許|無權|禁止|嚴禁)/.test(m[0]) && NON_TENANT_SUBJECT.test(before) && !tenant.test(m[0]) && !TENANT_TOO.test(before + m[0])) return false;
  if (/(?:前一份|前次|上一份|舊)租約[^,]{0,12}$/.test(before) && !/沿用|延用|續用|繼承/.test(before)) return false;
  // 「不得不申請」是必須申請；不得從第二個「不」另起一條禁令。
  if (/^(?:不得|不可|不能|不准|不許|禁止)不(?!得|可|能|准|許)/.test(m[0]) || /(?:不得|不可|不能|不准|不許)$/.test(before) && /^不/.test(m[0])) return false;
  if (/^不(?![得可能准許供接受開提配給同予允])/.test(m[0]) && /^,(?:亦|也|並)?不影響/.test(after)) return false;
  // 「管理費列入租金支出」的受詞是管理費；「租金及管理費」仍包括租金。
  if (OTHER_FEE_AS_RENT.test(m[0])) return false;
  if (/(?<!(?:不得|不可以?|不能|不應|不予|禁止|嚴禁|無權|未|拒絕|不)[^,]{0,6})(?:刪除|作廢|撤銷)[^,]{0,4}$/.test(before) || /(?:沒有|並無)$/.test(before) && /^禁止/.test(m[0])) return false;
  if (/(?:非|未)(?:本屋|本房|本址)?住戶$/.test(before) && /(?:房客|承租人|乙方)(?:本人)?(?:得|可|可以)/.test(s)) return false;
  if (/租(?:期|約|賃)[^,]{0,8}(?:屆滿|期滿|終止|到期)後/.test(before) && !/(?:租賃?期[間內中]|租期[間內中]|存續)/.test(before)) return false;
  const quote = s.lastIndexOf("「", start);
  if (quote >= 0 && s.indexOf("」", start) >= start + m[0].length && /^(?:這|該|此)?(?:一)?條[^,]{0,8}(?:刪除|作廢|撤銷)/.test(s.slice(s.indexOf("」", start) + 1))) return false;
  if (/(?:其他|別的|別間|別處|隔壁|鄰近|外地|外縣市|前任|前房客|前租客)[^,]{0,12}?(?:租約|契約|房屋|住處|戶籍|戶口)/.test(before + m[0]) && !/(?:本屋|本房|本址|此屋)[^,]{0,6}?(?:租約|契約|申請)/.test(m[0])) return false;
  if (/(?:自行|自由)(?:決定|選擇)(?:是否)?申請或$|本租約沒有$|(?:非本屋|非本房|非本址)(?:實際)?住戶$/.test(before)) return false;
  if (/^(?:不得|不可|不能|不准|禁止|嚴禁|無權)/.test(m[0]) && /(?:代|替)(?:親友|朋友|他人|別人)/.test(m[0]) && /本人(?:可|得|可以|有權)/.test(s)) return false;
  if (/(?:本租約|本契約)[^,]{0,4}?(?:沒有|並無)$/.test(before)) return false;
  if (/^(?:禁止|不得|不可|不能)/.test(m[0]) && /[之的](?:約定|條款)[已經]*(?:刪除|撤銷|作廢)/.test(after)) return false;
  const nextClause = s.slice(start + m[0].length).split(",")[1];
  if (nextClause && REMOVED_CLAUSE.test(nextClause)) return false;
  if (/(?:其他|別的|外)(?:地址|房屋|租屋)[之的]?租約[^,]{0,5}$/.test(before)) return false;
  if (/^(?:不得|不可|不能|禁止)/.test(m[0]) && /(?:代|替)(?:親友|朋友|他人|別人)[^,]{0,4}$/.test(before)) return false;
  // 「不得繼續設籍,但僅限租約終止後」：條件寫在最後面，後面沒有別的事。
  if (LIMITED_TO_AFTER.test(s.slice(start + m[0].length, start + m[0].length + 40))) return false;
  if (onlyUnqualified(s.slice(Math.max(0, start - 60), start).split(",").at(-2) ?? "", before, m[0])) return false;
  if (isHiding(m[0], after.split(",")[0]) || (/^後/.test(after) && breachAfter(after))) return false;
  if (outsideLease(s, start, m[0]) || CONFIDENTIAL.test(ownAct(m[0], after) + ownObject(after.split(NEXT_DUTY)[0].replace(REASON, "")))) return false;
  // 「甲方保證不會不讓乙方遷入戶籍」：兩個否定，是一定讓。
  if (/不(?:得|會|能|可以?|應|准)不讓/.test(m[0])) return false;
  if (AIMED_AT.test(m[0]) && SUCH_PERSON.test(after)) return false;
  if (OTHER_VERB.test(m[0]) || (OTHER_OBJECT.test(after) && !/[限租]$/.test(before) && !(/^案件/.test(after) && /(?:不得|不可|不能|不准|禁止)[^,]{0,12}?(?:申請|申辦|辦理)/.test(m[0]))) || (PURPOSE.test(m[0]) && /^[^,]{0,4}而/.test(after))) return false;
  if (/(?:上述|前述|該等|此等)(?:費用|款項)/.test(m[0]) && /(?:均|皆)?非屬(?:房屋|本屋|本約)?租金/.test(s.slice(Math.max(0, start - 60), start))) return false;
  if (DEPOSIT_AS_IT.test(m[0]) && /押金|保證金/.test(s.slice(Math.max(0, start - 30), start))) return false;
  if (/^(?:不提供|不接受|不配合)[^,]{0,6}(?:代辦|代為|代理|協助)/.test(m[0])) return false;
  // 「不提供租金補貼代辦服務」「不提供戶籍遷入之協助」：不幫忙辦，不是不准辦。「之協助或同意」連同意都不給，仍算。
  if (/^(?:不提供|不接受|不配合)/.test(m[0]) && /^(?:[之的]|申請|申報|登記|手續){0,4}(?:代辦|代為|代理|協助)(?![^,]{0,6}(?:同意|許可|允許))/.test(after)) return false;
  // 「甲方如禁止乙方設籍,乙方得終止租約」：說的是房東不准時怎麼辦；「管理費不得列報租金支出」：管的是別的錢
  if (/^(?:禁止|不(?!得|可|能|准|許)|無法|沒辦法)/.test(m[0]) && /(?:如|若|倘)[^,]{0,6}$/.test(before)) return false;
  if (/^(?:不得|不可以?|不能|不應)(?:約定|記載|規定)/.test(m[0])) return false;
  if (/報|扣除/.test(m[0]) && /(?:管理費|押金|保證金|水電費|電費|水費|修繕費用?)(?:均|亦|也|皆)?$/.test(before)) return false;
  // 「如乙方不申請租金補貼」「乙方不報稅時」「甲方不報稅」：不是在約定承租人不能做
  if (/^不(?![得可能准許供接受開提配給同予允])/.test(m[0]) && (PERMIT.test(before) || /^[^,]{0,6}[者時]/.test(after) || (!/^不願/.test(m[0]) && landlordOnly.test(before.replace(/(?:同意|承諾|保證|切結|約定|答應)$/, ""))))) return false;
  // 「出租人不得禁止承租人…」「出租人不得約定承租人不得…」
  if (/(?:不得|不可|不能|不應|不會|未|無)[^,]{0,6}$/.test(before) && /^(?:禁止|不同意|不予同意|不允許|不予允許)/.test(m[0])) return false;
  // 「並非禁止」「不禁止」「不是不得」
  if (/(?:並非|絕非|不是)(?:要|在|意在|旨在)?$/.test(before) || (/不$/.test(before) && /^禁止/.test(m[0]))) return false;
  if (/(?:不得|不可|不能|不應|禁止)[^,]{0,20}(?:記載|約定|要求|限制|規定|使|令)[^,]{0,10}$/.test(before)) return false;
  // 「出租人不得申請…」 binds the landlord.
  if (/^(?:不得|不可|不能|無權)(?!(?:允許|同意|容許|准許|許可|答應|讓|供|配合|協助))/.test(m[0]) && landlordOnly.test(before)) return false;
  // 「甲方承諾不申請租金補貼」：房東自己不做，不是不准承租人做。
  if (/^(?:(?:同意|承諾|保證|切結|答應)|放棄|拋棄)/.test(m[0]) && landlordOnly.test(before) && !tenant.test(m[0])) return false;
  if (m.groups?.who && landlordOnly.test(m.groups.who) && /不得|不可|不能|無權/.test(m[0])) return false;
  // 「乙方並未放棄申請租金補貼之權利」是保住權利。
  if (/^(?:同意)?(?:放棄|拋棄)/.test(m[0]) && /(?:未|沒有?|非|不|無須|不必)[^,]{0,8}$/.test(before)) return false;
  // 「可以選擇不申請」只給承租人選擇，不能從其中的「不」另起一條禁令。
  if (/^不/.test(m[0]) && /(?:可以?|得|有權)(?:自行|自由)?(?:選擇|決定)[^,]{0,4}$/.test(before) && !/^,(?:如|若|倘)[^,]{0,8}[則即就]/.test(after)) return false;
  // 「乙方可自行決定是否放棄申請」「有權選擇申請或放棄」：要不要放棄由承租人自己決定。
  if (/^(?:放棄|拋棄)/.test(m[0]) && /(?:是否|要不要)[^,]{0,4}$|(?:得|可|可以|有權)(?:自行|自由)?(?:決定|選擇)[^,]{0,10}$/.test(before)) return false;
  // 「乙方不得放棄…之權利」「不得要求乙方放棄…」也是；「不得主張…並放棄設籍」後半仍是禁令。
  if (/^(?!放棄|拋棄)[^,並且及或而與和]{2,14}(?:放棄|拋棄)/.test(m[0]) && !/^(?:同意|承諾|保證|切結)(?!(?:絕|均|皆)?不)/.test(m[0])) return false;
  // 「不得持偽造收據報稅」「不得重複申請」只禁止造假；「不得因承租人申請補貼而調漲租金」是保護承租人。
  // 「不得以本租約為由申請租金補貼」後面沒有接漲租、終止，禁止的就是申請本身。
  const own = withoutOtherFraud(m[0], after);
  if (ABUSE_ONLY.test(own) || inlineUnqualified(before + m[0]) || (/^(?:不得|不可|不能|不准)(?:因|藉|以)|^(?:同意|承諾|保證|切結|約定|答應)[^,]{0,8}不(?:因|藉|以)/.test(m[0]) && RETALIATE.test(after) && !/^(?:扣抵|扣除)(?:,|$)/.test(after))) return false;
  // 「不得因申請租金補貼而停止繳付租金」：不准的是停繳租金，不是申請
  if (/^(?:不得|不可以?|不能|不准|不許|禁止|嚴禁|無權)(?:因|藉|以)/.test(m[0]) && /^[^,]{0,6}(?:,?(?:而|就|便|即|致|導致|進而)|為由,?)[^,]{2}/.test(after)) return false;
  // 「第三人不得遷入戶籍」「不得將租金補貼申請撤回」：管的是別人，或不准的是撤回。
  if (/(?:第三人|第三者|他人|別人|親友|訪客|非承租人)(?:均|皆|亦|一律)?$/.test(before) && !/乙方|(?<!非)承租[人方]|房客|租客/.test(before)) return false;
  if (/^[之的]?(?:申請|案件?)?(?:撤回|撤銷|取消)/.test(after)) return false;
  // 「不得將未實際居住者之戶籍遷入」「不得以他人名義申請」限制的是別人，不是承租人自己。
  if (THIRD_PARTY.test(own.replace(/非(?:承租人|承租方|乙方|房客|本人)/g, "他人")) && !/(?:自己|本人|承租人|承租方|乙方|房客)[^,]{0,3}(?:或|及|與|和|、)/.test(m[0])) return false;
  // 「不得以甲方名義申請」：不准的是冒房東的名；「不得將戶籍遷入後拒絕遷出」：遷入本身可以
  if (landlordOnly.test(m[0].split(/[之的]?名義/)[0]) || /^後(?:拒|不|未|仍)/.test(after)) return false;
  // 「不得申請租金補貼以外之政府補助」：不准的是別的補助；「不得將申請租金補貼之義務轉嫁甲方」：不准的是轉嫁
  if (/^[之的]?(?:以外|之外|外[之的])|^[之的](?:義務|責任)/.test(after)) return false;
  // 「禁止遷入戶籍之約定無效」「不得以未申請租金補貼為由」
  return !/^[^,]{0,8}(?:(?:[之的](?:約定|條款|記載|規定)|者?,(?:此|該)[種類項等]?(?:約定|條款|記載|規定|特約))[^,不非]{0,18},?[^,不非]{0,12}(?:無效|不生效力|不予適用)|為由)/.test(after);
}
// 「未經甲方同意不得遷入戶籍」：房東點頭就可以，是變相限制，不是完全禁止。
const WITHOUT_CONSENT = /(?:未|非)(?:先|事先)?(?:經|得|取得|徵得|獲得?)[^,]{0,10}?(?:同意|許可|允許|准許|核准),?[^,]{0,8}$/;
// 「甲方不讓乙方申請租金補貼」就是禁止。「若甲方不讓…」「…時,乙方得終止」說的是房東不准時怎麼辦；「不得不讓」中間隔著「不得」，對不上。
const NOT_LET = new RegExp(
  `(?<!(?:如|若|倘|一旦|凡|是否|不論|無論|並非|不是|不因)[^,]{0,8}|[前原])(${LANDLORD})((?:一律|一概|均|亦|也|都|概|絕|將|是){0,2})不會?讓(${TENANT})`
  + "(?=(?:於|在|租賃?|期[間內]|本屋|自行|擅自|去|來|向[^,因]{1,8}?|將|把|拿|用|以|持|本?租約|本?契約){0,4}(?:申請|請領|申領|領|申辦|辦|申報|列報|報稅|抵稅|設|入籍|遷|寄|戶[籍口]|租金|房租|租補))"
  + `(?![^,]{0,24}(?:[者時],|[者時]$|的話|受|違約|賠償))(?![^,]{0,24},(?:則|即)?(?:(?:${LANDLORD})?(?:則|即)?(?:應|須)?(?:賠償|負|視為違約)|(?:${TENANT})(?:即|自)?(?:得|可以?|有權)(?:終止|解除|請求|要求|主張|拒絕)))`,
  "g",
);
// 「不得設籍其他地址」「不得繼續於原址設籍」：管的是別處，不是不准設在本屋。「其他地址或本屋」則包含本屋，不換。
const ELSEWHERE = "(?:別(?:處|址|的?(?:地址|地方))|他處|他址|他地|外地|外縣市|(?:其他|其它|另外)的?(?:地址|住址|地點|地方|處所|房屋|縣市)"
  + "|原(?:本的?)?(?:址|地址|住址|戶籍地?址?|處)|舊(?:址|地址|家)|老家|(?:本[屋址房]|本?租賃房屋|租屋處)以外[之的]?(?:地址|住址|地點|地方|處所|房屋|他處)?)(?!地?址|[或及與和、][^,]{0,6}?(?:本|此|這|租))";
const REGISTER = "(?:設籍|入籍|寄籍|寄戶[籍口])";
const REGISTERED_ELSEWHERE = new RegExp(
  `(?:${REGISTER}|(?:將|把)?(?:戶籍|戶口)(?:地址)?(?:設立?|登記|掛|放|留|遷[入至到往回移]?))(?:於|在|至|到|往)?${ELSEWHERE}`
  + `|(?:於|在|至|到|往)${ELSEWHERE}(?:繼續|辦理|申請|自行|另行){0,2}(?:${REGISTER}|(?:設立?|遷入|登記)(?:戶籍|戶口))`, "g",
);
// 口語禁令先換成原有規則能識別的動詞；只換明確指向本屋或房客的說法。
function canonicalBan(s: string): string {
  return s.replace(PROVIDED_DOCUMENT, "本租約").replace(/租賃契約/g, "租約").replace(/租賃保證金/g, "押金").replace(/租賃費用/g, "租金")
    .replace(NOT_LET, "$1$2禁止$3")
    .replace(/一定要先經過/g, "須經").replace(/點頭同意/g, "同意")
    .replace(/(?<!遷)入戶籍/g, "遷入戶籍")
    .replace(/戶政[^,。;]{0,8}?(?:申辦|辦理|申請)遷入登記/g, "申請遷入戶籍")
    .replace(/(?:未先報准|未先報請)(甲方|房東|出租人)/g, "未經$1同意")
    .replace(/非經(甲方|房東|出租人)(?:事先|事前|書面){0,2}同意者(?=(?:申報|列報|報稅|申請|設籍|遷入))/, "未經$1同意不得")
    .replace(/(?:房客|租客|承租人|承租方)[之的]?(?=押金|保證金)/g, "乙方")
    .replace(/不予退還(?=(?:全部|全數)?(?:押金|保證金))/g, "沒收")
    .replace(/未經(?:通知|知會)(?=[^,]{0,10}(?:申請|請領|報稅|設籍))/g, "未經告知")
    .replace(/(?:房租|租金)(?:支出)?不(?:可以?|能|得)(?:拿來|拿去|用來)?(?:扣稅|抵稅)/g, "房租不得抵稅")
    .replace(/(?:報稅時)?(?:不得|不能|不可|不准|禁止|嚴禁)(?:填寫|填列)(?:本屋|本房|本址)?(?:房租|租金)(?:支出)?/g, "不得申報租金支出")
    .replace(/(?:房東|屋主|甲方|出租人)不讓(?:房客|租客|承租人|乙方)(?:拿|用|持|使用)(?:本)?(?:租約|契約)(?:報稅|申報所得稅|申報租金支出)/g, "房客不得持本契約報稅")
    .replace(/(?:持|用|使用)(?:本)?租約申報扣除/g, "持本租約報稅")
    .replace(/(?:租金|房租|租屋|住宅)補[貼助]不能(?:送件|申辦|提出申請)/g, "不得申請租金補貼")
    .replace(/(?:(?:租金|房租|租屋)補[貼助]|租補)(?:是否)?開放申請[:：]?否/g, "不得申請租金補貼")
    .replace(/(?:租金|房租)申報扣除/g, "租金抵稅")
    .replace(/(?<![無毋不免沒])(?:必須|須|應)(?:撤回|取消)(?:本屋|本房|本址)?(?:[之的])?(?:(?:租金|房租|租屋)補[貼助]|租補)申請/g, "不得申請租金補貼")
    .replace(/(?:戶籍|戶口)不(?:可以?|能|得)(?:掛|設|登記)在?(?:這裡|本屋|本址|此處)/g, "不得設籍")
    .replace(/(報稅|設籍)要(甲方|房東|屋主|出租人)同意/g, "$1須經$2同意")
    .replace(/不(?:可以?|能|得)(?:將)?(?:戶籍|戶口)?遷(?:到|入|進)(?:本屋|本房|本址|這[間棟]房子)/g, "不得遷入戶籍")
    .replace(/(?:將)?(?:戶籍|戶口)(?:遷|移)(?:至|到|往)(?:其他地址|別處|他處|他址|外地|別的地址)/g, "遷出")
    .replace(REGISTERED_ELSEWHERE, (m) => (/戶[籍口]/.test(m) ? "戶籍在別處" : "住別處"))
    .replace(/(?<![之的])戶[籍口]遷進來/g, "遷入戶籍")
    .replace(/(?:原議|原定|原約定)(?=押金)/g, "原收");
}

interface Restrictions {
  asksLandlord: RegExp;
  asksThenAct: RegExp;
  asksNext: RegExp;
  punished: RegExp;
  protectedAct: RegExp;
  tenantMay: RegExp;
  landlordReacts: RegExp;
  landlordCause: RegExp;
  impliedNext: RegExp;
  nextConsequence: RegExp;
  actor: RegExp;
}
// Bare consequence verbs cannot establish that the tenancy or premises are affected.
const TENANCY_SUBJECT_END = "(?:本?租約|本?契約|本約|租賃關係)(?:即|就|則|自動|當然)(?:行)?(?:終止|解除|失效)(?![時後前])";
const TENANCY_END = "(?:(?:終止|解除)(?:本|此|該)?(?:租約|契約|租賃(?:關係|契約)?|本約)|解約|收回(?:本|此|該)?(?:房屋|住宅|房子|租賃(?:物|標的)|標的物|房間|屋))";
const CONDITIONAL_FEE = "(?:收取|收受|繳納|繳交|支付|給付)[^,]{0,8}?(?:手續|行政|申辦|辦理|處理|代辦|服務|額外)費(?:用)?";
function restrictionsOf(landlord: string, tenant: string): Restrictions {
  const who = `(?:(?:向|跟)?(?:${landlord})[之的]?)?`;
  const agreed = "(?:事先|事前|書面|明確|出具|簽章){0,3}(?:[之的])?(?:書面)?(?:同意書?|許可|允許|准許|核准|答應)";
  // 「需要」完整比對；不可從「不需要」尾字的「要」重新開始。
  const must = `(?<![不無毋需])(?:必?須|應|需要?|得先|要)(?:於?事先|事前|先|另|再|行){0,4}(?:(?:經過?|取得|徵得|徵求|獲得?|得到|問過|由)(?:事先|事前)?${who}(?:並?(?:取得|獲得|徵得))?${agreed}|(?:事先|事前)?(?:${landlord})[之的]?${agreed})`;
  const never = `(?:未|非)(?:先|事先)?(?:經|得|取得|徵得|獲得?)${who}${agreed},?(?:${tenant})?(?:均|皆|一律)?(?:不得|不可以?|不能)(?:辦理?|申請|申報|為之|遷|設|$)`;
  const then = "(?:後?,?(?:始|才|方)[得可能]?以?)?(?:申請|申報|辦理?|為之|進行)?";
  return {
    asksLandlord: new RegExp(`(?:${must}${then}|${never})`),
    asksThenAct: new RegExp(`${must}後?,?(?:${tenant})?(?:始|才|方)?[得可能]?以?[^,不]{0,8}$`),
    asksNext: new RegExp(`^(?:但|惟|並)?(?:${tenant})?(?:仍|均|皆|一律){0,3}(?:${must}${then}(?:$|[^,]{0,2}$)|${never})`),
    // 「甲方得終止租約」「租金調漲兩千元」「押金全數沒收」；「不視為違約」「不得終止」由 punishes() 排除
    punished: new RegExp(String.raw`${CONDITIONAL_FEE}|${TENANCY_SUBJECT_END}|(?<!戶籍[^,]{0,6})(?:(?:要求|通知|請求?|命|令|叫)[^,]{0,6}|(?:應|須|需|即|就)(?:立即|即刻|馬上|無條件|隨即){0,3})(?:搬[離出走遷]|遷離|遷出(?![^,]{0,3}戶)|騰空)|(?:視同|視為|即為|即屬|就是|算是?|構成|屬|以)違約|(?:得|可以?|有權|即|就|將|應|須)(?:立即|隨時|逕行|提前|無條件|行|自動|當然|告){0,3}${TENANCY_END}(?!時|後|前)|(?:漲|加收|另收|再收|外加|調高|提高|加計|多[付繳交收]|加[付繳交])[^,]{0,8}(?:租|[元圓]|成|%)|(?:月租|租金|房租)[^,]{0,8}?(?:漲|加|調高|提高|改收|改為)|沒收|扣(?:除|抵|減|罰|留)?[^,]{0,4}?(?:押租?金|保證金)|(?:押租?金|保證金)[^,]{0,6}?(?:不(?:予)?退|扣(?:除|抵|減|罰|留)(?!後))|(?:拒絕|不同意|不與(?:${TENANT})?|不(?:予|再)?)(?:續[租約]|出租)|(?:租金|房租|租賃費用)[^,]{0,4}調整為(?!(?:原(?:本|來|有)?(?:之|的)?)?(?:月?租金額?|房租)?(?:之|的)?(?:百分之(?:[一二三四五六七八九]?十[一二三四五六七八九]?|[1-9]?\d(?!\d))|[1-9]?\d(?:\.\d+)?%|[1-9一二三四五六七八九][\d一二三四五六七八九]?[成折]))|(?:${COMPENSATE})(?:${LANDLORD})|(?:補貼|負擔|吸收|承擔|支付)(?:${LANDLORD})[^,]{0,8}稅|(?:應|須|需)補繳(?:${LANDLORD})[之的]?稅金|(?:稅金|稅額|稅負)[^,]{0,12}(?:乙方|承租人|房客|租客)[^,]{0,4}(?:負擔|吸收|承擔|支付)|(?:乙方|承租人|房客|租客)[^,]{0,6}(?:負擔|吸收|承擔|補償|支付)[^,]{0,10}稅|(?:請勿|不(?:予)?)(?:承租|出租|簽約)|罰款|違約金|罰[\d一二兩三四五六七八九十]`),
    protectedAct: new RegExp(`(?:不得|不可|不能|不應|不因|不以|拒絕|禁止|妨|阻|限制|干涉|刁難|不同意|不願|未|沒有?)[^,]{0,10}$|不(?:再|另|去|(?:拿|用|持|使用)[^,]{0,8})?$|(?:${landlord})(?:如|若|倘)?$`),
    // 「甲方應返還押金」「甲方不得不續租」是保護承租人；「甲方不予續租」「甲方應沒收押金」是處罰，不能一起排除。
    tenantMay: new RegExp(
      `(?:${tenant})(?:得|可|有權)|(?:${landlord})(?:不(?!(?:予|再)?(?:續[租約]|出租|簽約))|(?:應|須|需)(?!(?:(?!負擔|返還|停止|避免|受|賠償|補償|給付|支付|提供|協助|配合|同意|[^不予]退還)[^,]){0,12}?(?:${CONDITIONAL_FEE}|沒收|${TENANCY_END}|漲|調高|提高|加收|加計|不(?:予|再)?[續退]|罰款|違約金|扣(?:除|抵|減|罰|留)?(?:其|乙方|承租[人方]|房客|全部|部分|全額)?[之的]?(?:押租?金|保證金)|搬[離出走遷]|遷離|騰空)))`,
    ),
    // 「若甲方因乙方申請租金補貼而調漲租金」：說的是房東報復時怎麼辦
    landlordReacts: new RegExp(`(?:${landlord})(?![^,不]{0,3}(?:得|可以?|有權)[因以])[^,]{0,3}(?:因|以)|(?:不得|不可|不能|不應|禁止)[^,]{0,6}(?:約定|記載|要求|規定|限制)`),
    landlordCause: new RegExp(`(?:${landlord})[^,不未無]{0,4}[因以][^,]{0,8}$`),
    // 「乙方申請租金補貼,甲方即得終止租約」：前半沒寫「如」，後半開頭的「即」「視同」已經把兩件事連起來。
    impliedNext: new RegExp(`^(?:但|惟)?(?:(?:${landlord})(?:得|可以?|有權)(?:立即|隨時|逕行|提前|無條件)?(?:終止|解除|收回)(?:本|此|該)?(?:租約|契約|租賃|房屋|住宅)(?![^,]{0,8}[時後前])|(?:${tenant})?(?:應|須|需)(?:賠償|補貼)(?:${landlord})|(?:${landlord}|租金|房租|押金|保證金|本?租約|本?契約|本約)?(?:得|可以?|有權|將)?(?:[立隨]?即|就|則|便)|(?:${tenant})?(?:[即就則])?(?:視同|視為|構成|算)|(?:${landlord})?(?:得|可以?|有權|將)?(?:逕行?|一律|全數)?(?:沒收|扣留)(?:全部|全數)?(?:押金|保證金)|(?:押金|保證金)(?:一律|全數)?不(?:予)?退|每(?:個?月|期)(?:應|須|需)?(?:多[付繳交收]|加[付繳收])|(?:應|須|需)(?:加[付繳交]|多[付繳交]|補貼|補償|補繳|負擔))`),
    // 「不得終止租約但得沒收押金」：兩種後果分開看，前一個的「不得」管不到後一個
    nextConsequence: new RegExp(`(?<![不非])但|惟|[且並而](?=(?:${landlord}|${tenant})?(?:仍|亦|另)?(?:得|可|有權|應|須|需|將|不得|不可|不能))`),
    actor: new RegExp(`(?:${landlord}|${tenant})(?=[^,]{0,2}(?:得|可|不|有權|應|須|需|將))`),
  };
}

const NO_PUNISH = /(?:不|未|無須|免|禁止|嚴禁|不能|不可|不准|無權)[^,]{0,8}?(?:視|構成|屬|算|終止|解除|解約|收回|漲|加|調|提高|沒收|扣|罰|違約|收取|收受|繳納|繳交|支付|給付|要求[^,]{0,4}搬|搬離)|非(?:屬|為|視|構成|算|可視|得視)/;
// 分開看後一個後果時，另有條件的（「但乙方欠租時得終止」）不是因為申請、遷入而受罰。
const OWN_CONDITION = new RegExp(`${BREACH}|(?<![隨即立同])時|者|違反`);
// 「甲方於乙方欠租時得終止租約」：後果有自己的條件，不是因為申請或遷入
const OTHER_BREACH_WHEN = new RegExp(`於[^,]{0,8}${BREACH}[^,]{0,8}(?:時|者|後)`);
const NEW_CONDITION = /如|若|倘|逾期|未|不實|(?:終止|屆滿|退租|遷出|搬離)[^,]{0,4}(?:時|後|前)/;
const CONDITION = /如|若|倘|一旦|凡|只要|要是|擅自|私自|偷偷|暗中/;
// 前半只說「做這件事」，沒有另一個條件，也不是准許或不必做，才能靠後半的「即」連起來。
// 「經核准後」「遷入完成後」只是說事情辦成了，不是另一個條件。
const DONE = "(?:(?:業|已|經|獲得?|主管機關|政府|機關|戶政(?:機關|事務所)?|審[核查]|登記|手續){0,4}(?:核准|獲准|通過|核定|核可|核發|准許|完成|完畢|辦妥|辦竣|成功|生效))?";
const ACT_ONLY = new RegExp(`^(?:登記|支出|扣除額|進來)?(?:[於至到在]?(?:本|此|該|租賃)(?:租賃)?(?:房屋|住宅|屋|址|處|地址))?${DONE}(?:之?後)?$`);
const THEN_LANDLORD = new RegExp(`^(?:支出|扣除額)?${DONE}之?後(?:甲方|出租人|出租方|房東|屋主|押金|保證金|租金|房租)`);
// 「乙方無須申請租金補貼,租金即調高」：沒有人去做那件事。「乙方得申請租金補貼,租金即調高」說可以卻馬上罰，還是要提醒。
const NEED_NOT_ACT = /(?:無須|無需|毋須|毋需|毋庸|無庸|不必|不用|免)[^,]{0,10}$/;
// 寫了可以做，後面要有「即、就、則、一律」接著罰才算；「乙方得申請租金補貼,甲方得沒收押金之情形以欠租為限」是兩件事。
const MAY_ACT = /(?:得|可|可以|有權)[^,]{0,10}$/;
const LINKED = /^[^,]{0,8}?(?:[立隨]?即|就|則|便|一律|全數|全部)/;
// 「乙方申請租金補貼即視為違約之約定無效」：講的是這種約定不算數，是保護承租人。「…之約定者,租約無效」則是處罰。
const VOID_CLAUSE =
  /(?:[之的](?:任何)?(?:約定|條款|記載|規定|特約)|者|,(?:此|該)[種類項等]?(?:約定|條款|記載|規定|特約)),?(?:其|該|此|約定|條款|部分|均|皆|亦|應|一律|視為|當然|自始|絕對|依法|歸於){0,5}(?:無效|不生效力?|不具效力|沒有效力)(?![時者的之後])/;

const AROUND = 60;
const ENDED_LAST = new RegExp(`.{0,20}${ENDED.source}$`);
const afterLease = (s: string) => ENDED.test(s) && !LEASE_TOO.test(s);
// 「甲方因乙方申請租金補貼而得立即終止租約」：權利寫在後面，也是約定可以這樣做
const GRANTED_AFTER = /^(?!乙方|承租|房客|租客)[^,不未無]{0,6}?(?:得|可以?|有權)(?:立即|隨時|逕行|提前|無條件|即時|單方|片面){0,2}(?:終止|解除|解約|收回|調[漲高]|漲|提高|加收|沒收|扣)/;
/** 沒有直接禁止，但要房東點頭，或一做就算違約、漲租、終止、扣押金。 */
function isRestricted(s: string, act: RegExp, rules: Restrictions): boolean {
  const clauses = s.split(",");
  return clauses.some((clause, i) => [...clause.matchAll(act)].some((m) => {
    // 只看前後固定長度：同一句塞滿幾萬字時才不會越算越慢
    const end = m.index + m[0].length;
    const before = clause.slice(Math.max(0, m.index - AROUND), m.index);
    const after = clause.slice(end, end + AROUND);
    const then = after.replace(/^(?:支出|扣除額?)/, "");
    const actorText = before.replace(PROVIDED_DOCUMENT, "文件");
    const lastActor = [...actorText.matchAll(ACTOR_ROLE)].filter((a) => !/[經向跟由得獲]/.test(actorText[a.index - 1] ?? "")).at(-1);
    if (lastActor?.[2] && !TENANT_TOO.test(before + m[0])) return false;
    const earlierPenalty = clauses[i - 1] ?? "";
    if (/^(?:如|若|倘若?|一旦)[^,]{0,18}?(?:乙方|房客|租客|承租人)/.test(clause)
      && new RegExp(`^(?:${LANDLORD})(?:得|可以?|有權)[^,]{0,20}`).test(earlierPenalty)
      && rules.punished.test(earlierPenalty) && !NO_PUNISH.test(earlierPenalty)) return true;
    // 「申請租金補貼須經甲方同意且不得偽造文件」：不得偽造是另一件事，還是要房東同意
    const own = (rules.asksLandlord.test(after) ? before.split(/[且並]/).pop() : before) + m[0] + after.split(/[且並](?=[^,]{0,4}(?:不得|不可|不能|不准|嚴禁|應|須|禁止))/)[0];
    // 「申請租金補貼租金即調高2000元並修改租約」：修改是後果，不是拿改過的文件去申請
    const deed = before + m[0] + after.slice(0, after.search(CONSEQUENCE) >>> 0);
    const caught = /(?:被|經|遭)?(?:查獲|查明|查到|發現|抓到)/.test(after);
    if ((rules.protectedAct.test(before) && !/並非不能|並非不得/.test(before) && !(caught && /(?:未經告知|未告知|偷偷|暗中|私自)/.test(before))) || (rules.landlordReacts.test(before) && !GRANTED_AFTER.test(then || (clauses[i + 1] ?? ""))) || (ABUSE_ONLY.test(own) && ABUSE_ONLY.test(deed) && withoutOtherFraud(before + m[0], after) === before + m[0]) || afterLease(before) || afterLease(clauses[i - 1]?.match(ENDED_LAST)?.[0] ?? "") || (THIRD_PARTY.test(own) && !TENANT_TOO.test(own)) || (OTHER_OBJECT.test(after) && !rules.asksLandlord.test(after))) return false;
    // 「乙方若撤回租金補貼申請,甲方得終止租約」：罰的是撤回，不是申請。「若不撤回」「甲方要求撤回」不算
    if (WITHDRAWS.test(before) && (/(?:如|若|倘|一旦)/.test(before) || /^[^,應須]{0,6}(?:時|後|者|的話)/.test(after))) return false;
    // 「乙方不符合申請資格時,申請租金補貼視為違約」：只罰沒有資格還去申請
    if (/^[之的]?(?:申請|請領|申領)?(?:資格|條件|要件)/.test(after) && /(?:不|未|無|沒有|喪失|欠缺)[^,]{0,6}$/.test(before)) return false;
    if (inlineUnqualified(before + m[0]) || onlyUnqualified((clauses[i - 1] ?? "").slice(-AROUND), before, m[0])) return false;
    if ((!caught && isHiding(before + m[0], after)) || breachAfter(after) || breachBefore(before)) return false;
    const [previous, next, second] = [(clauses[i - 1] ?? "").slice(-AROUND), (clauses[i + 1] ?? "").slice(0, AROUND), clauses[i + 2]?.slice(0, AROUND)];
    if (new RegExp(`^(?:未|非)經(?:${LANDLORD})[^,]{0,10}?(?:同意|許可|核准)者?$`).test(next)
      && new RegExp(`^(?:${TENANT})(?:無權|不得|不可|不能)為之`).test(second ?? "")) return true;
    // 無效的是不是這一段：要從這一段（或緊接的逗號）開始講，後面別件事的約定無效不算
    const holds = (own: string, following = "") => {
      const at = `${own},${following}`.search(VOID_CLAUSE);
      return at < 0 || at > own.length;
    };
    // 「申請租補須經房東同意才可辦理」「須經房東同意始得申報」「設籍前,須取得出租人書面同意」
    // 「乙方得申請租金補貼且更換門鎖須經甲方同意」：要同意的是後面另一件事
    const consent = after.search(rules.asksLandlord);
    const otherAct = consent > 0 && /(?:得|可以?|有權)[^,不且並]{0,8}$/.test(before) && /[且並](?!(?:均|皆|都|仍|亦|也|應|須|需|必|要|先|事[先前]){0,8}$)[^,]+$/.test(after.slice(0, consent));
    if ((consent >= 0 && !otherAct) || rules.asksThenAct.test(before)) return holds(after, next);
    if (i > 0 && /^(?:[^,不]{0,8})(?:始|才|方)[得可能]/.test(before) && rules.asksThenAct.test(previous)) return holds(after, next);
    if (after.length <= 8 && rules.asksNext.test(next)) return holds(next, second);
    // 「房客若申請租補,租金調漲兩千元」「一申請就算違約」；只看緊接著的後果，中間另有條件的不算
    const inClause = (rules.landlordCause.test(before) && GRANTED_AFTER.test(then)) || /^[^,]{0,6}?(?:就|即|則|視|算|者|時|的話|致|導致|造成|使|(?:被|經|遭)?(?:查獲|查明|查到|發現|抓到))/.test(after) || CONDITION.test(before) || /(?:^|[^不])(?:得|可以?|有權)[因以][^,]{0,8}$/.test(before) || /(?:^|[^不得可])一$/.test(before)
      || (THEN_LANDLORD.test(after) && !NEED_NOT_ACT.test(before))
      || (ACT_ONLY.test(after) && !NEED_NOT_ACT.test(before) && (!MAY_ACT.test(before) || LINKED.test(next)) && (rules.impliedNext.test(next) || /^(?:押金|保證金)(?:一律|全數|全部)?(?:沒收|扣)/.test(next) || /後$/.test(after) && rules.punished.test(next)));
    if (!inClause) return false;
    const punishesAlone = (c: string) => (rules.punished.test(c) || /(?:本約|本契約|租約|契約)自動失效|(?:租約|契約|本約)將被(?:甲方|房東|出租人)[^,]{0,4}(?:解除|終止)/.test(c))
      && !NO_PUNISH.test(c.replace(/不(?:予|再)?(?:續[租約]|出租)/g, "")) && !rules.tenantMay.test(c);
    const punishes = (raw: string) => {
      const c = raw.replace(/於(?:發現|知悉|得知|查獲)(?:時|後)/, ""); // 「甲方得於發現時終止租約」
      if (punishesAlone(c)) return true;
      let actor = "";
      return c.split(rules.nextConsequence).some((part, k) => {
        const own = part.match(rules.actor)?.[0];
        actor = own ?? actor;
        // 後一段沒寫主詞時沿用前一段的：「乙方得終止租約且得請求違約金」說的都是乙方
        return !(k > 0 && (NEW_CONDITION.test(part) || OWN_CONDITION.test(part))) && punishesAlone(own ? part : actor + part);
      });
    };
    // 「甲方得因乙方設籍而終止租約」：「得」寫在前面
    if (punishes(/(?<!不)(?:得|可以?|有權)[因以][^,]{0,8}$/.test(before) ? then.replace(/^而?(?=[^,不未無]{0,4}(?:終止|解除|解約|收回))/, "而得") : after)) return holds(after, next);
    if (/[的之]$/.test(after) || NEW_CONDITION.test(next) || OTHER_BREACH_WHEN.test(next) || OWN_BREACH_NEXT.test(next)) return false;
    if (punishes(next)) return holds(next, second);
    // 「甲方不得終止租約,但得沒收押金」：和寫在同一個子句是同一個意思
    const but = [2, 3].find((k) => /^(?:但|惟)/.test(clauses[i + k] ?? ""));
    if (but && (but === 2 || /^(?:亦|也|且|並|及)/.test(second ?? "")) && punishes(next + clauses[i + but].slice(0, AROUND))) return holds(clauses[i + but].slice(0, AROUND), clauses[i + but + 1]?.slice(0, AROUND));
    return !NEW_CONDITION.test(second ?? "如") && /^(?:應|須|需|即|視)/.test(next) && punishes(second ?? "") && holds(second ?? "", clauses[i + 3]?.slice(0, AROUND));
  }));
}

// 「若申請租金補貼,每月租金優惠調整為10000元」：比約定的租金低就是減租，不是處罰。
const AMOUNT = "([\\d一二兩三四五六七八九十百千萬零壹貳參叁肆伍陸柒捌玖拾佰仟,]{1,12})[元圓]整?";
const RENT_SET_TO = new RegExp(
  `(優惠[之的]?)?(?<!每[坪人房間床週周日年季][^,]{0,3}|[年週周日季])((?:月租|租金|房租)[^,元圓\\d]{0,10}?)(?:[由自從](?:新[臺台]幣|NT\\$?)?${AMOUNT})?([^,元圓\\d]{0,6}?)(?:調整為|變更為|改為|改收)(?:每月|月?租金|新[臺台]幣|NT\\$?|\\$){0,2}${AMOUNT}(?!\\/(?!月)|[(]?每(?!個?月))`, "g");
// 這些字後面的金額是有條件的，不是現在約定的租金。
const RENT_IF = /若|如(?![下附期])|倘|一旦|續約|申請|請領|報稅|申報|設籍|遷入|次年|第[二三四五\d]年/;
function markReductions(sentences: string[], find: FindNumbers): string[] {
  let known: number | null | undefined;
  const agreed = () => (known === undefined ? (known = findMonthlyRent(sentences.map((s) => s.slice(0, s.search(RENT_IF) >>> 0)), find)) : known);
  return sentences.map((s) => s.replace(RENT_SET_TO, (all, offer = "", head: string, from: string | undefined, mid: string, to: string) => {
    const said = offer + head + mid;
    if (/漲|高|加|費|押|保證金|取消|停止|不/.test(said)) return all;
    const base = from ? find(from)[0]?.value ?? null : agreed();
    const now = find(to)[0]?.value;
    // 不知道原租金時，寫明優惠、減、降才當作減租。
    return now !== undefined && (base === null ? /優惠|減|降|折/.test(said) : now <= base) ? `租金調降為${to}元` : all;
  }));
}

// 錯看主詞或否定的範圍，比少判一條更糟；不推論效力。
const CONSENT_REVIEW: RiskFinding = {
  id: "lease-consent-review",
  level: "yellow",
  title: "請核對同意條件的原文",
  detail: "這段文字的同意人、適用事項或否定範圍不明確，快檢無法確定條款的意思。",
  legalBasis: [],
  suggestion: "讀完整條款，確認誰必須事先同意、何時需要同意，以及不同意時會怎麼處理。",
  referLawyer: false,
};
const CONSENT_WORD = /同意|許可|允許|准許/;
const ACTOR_WORD = new RegExp(`(?:${LANDLORD}|${TENANT})`);
const NEGATED_CONSENT = /(?:未經|非經|未得|不得不|不能不|不可不|不應不|並非不|不是不|無須不|不需不)/;
const CONSENT_DOUBLE = /(?:不得|不能|不可|不應|並非|不是|不一定)[^,]{0,8}?(?:不|未|無須)(?!經(?:甲方|乙方|房東|房客|出租[人方]|承租[人方]|屋主|租客))[^,]{0,18}?(?:同意|許可|允許|准許)|(?:同意|許可|允許|准許)[^,]{0,6}?(?:與否不明|未定)/;
const UNSPECIFIED_CONSENT = /(?:未|非)(?:事先|先)?(?:經|取得|得到|獲得?|徵得|得)(?:預先|事先|事前|書面|明確)?(?:同意|許可|允許|准許)|(?:應|須|必須|需要?)(?:事先|事前|先)?(?:經|取得|得到|獲得?|徵得)(?:書面)?(?:同意|許可|允許|准許)/;
function unclearConsent(text: string): boolean {
  return CONSENT_WORD.test(text) && (CONSENT_DOUBLE.test(text) || UNSPECIFIED_CONSENT.test(text) || (NEGATED_CONSENT.test(text) && !ACTOR_WORD.test(text)));
}

function checkBans(sentences: string[], { landlord, tenant }: Parties, find: FindNumbers) {
  const landlordOnly = new RegExp(`(?:${landlord})(?:均|亦|也|皆|並|絕)?$`);
  const byTenant = new RegExp(tenant);
  const rules = restrictionsOf(landlord, tenant);
  const reduced = markReductions(sentences, find);
  const embeddedConsent = new RegExp(`(?:未|非)(?:先|事先)?(?:經|得|取得|徵得|獲得?)(?:${landlord})[^,]{0,10}?(?:同意|許可|允許|准許|核准)`);
  const uncertainBans = new Set<string>();
  const bans = BANS.flatMap(({ finding, indirect, patterns, act }) => {
    let restricted = false;
    for (const [i, s] of sentences.entries()) {
      if (unclearConsent(s) && [...s.matchAll(act)].some((m) => {
        const tail = s.slice(m.index + m[0].length, m.index + m[0].length + 24);
        return !OTHER_OBJECT.test(tail) && unclearConsent(s.slice(Math.max(0, m.index - 24), m.index) + m[0] + tail);
      })) uncertainBans.add(finding.id);
      for (const p of patterns) {
        for (const m of s.matchAll(p)) {
          if (!isBan(s, m, landlordOnly, byTenant)) continue;
          const before = s.slice(Math.max(0, m.index - 40), m.index);
          if (unclearConsent((before.split(",").pop() ?? "") + m[0])) uncertainBans.add(finding.id);
          if (!WITHOUT_CONSENT.test(before) && !embeddedConsent.test(m[0])) return [{ ...finding }];
          restricted = true;
        }
      }
      restricted ||= isRestricted(reduced[i], act, rules);
    }
    return restricted ? [{ ...indirect }] : [];
  });
  return { bans, uncertainBans };
}

// ----- 房東隨時進屋、不必通知 -----
// 「甲方應阻止第三人隨時進入」「如他人隨時進入屋內,甲方應處理」：進屋的不是房東。「乙方不得阻止甲方隨時進入」還是房東
const KEEPS_OUT = /(?<!(?:不得|不可以?|不能|不應|不准|勿|無權)[^,]{0,4})(?:阻止|防止|避免|防範|制止|勸阻|杜絕|禁止|不讓|攔阻)(?:(?!甲方|出租人|出租方|房東|屋主)[^,])*$/;
const OUTSIDER_ENTERS = /(?:如|若|倘|遇|發現)(?:有)?(?:第三人|他人|外人|陌生人|閒雜人等?|訪客|其他人)(?:(?!甲方|出租人|出租方|房東|屋主)[^,])*$/;

// Shared access actions; manner and lack of notice are checked independently for every pairing.
const ACCESS_ACTION = "(?:進入|進出|入內|進屋|入屋|入室|入房|進房|進門|開門|進來|進去|巡屋|巡房|檢視|檢查|查看|察看|巡視|巡查|查驗|查察)";
const ENTER_BASE =
  /進入(?!網路|訴訟|仲裁|程序|調解|強制|第|下一|[^,]{0,6}(?:階段|程序)|[^,屋房室查檢修裝]{0,10}(?:系統(?!櫃)|平[台臺]|網站|網頁|帳[號戶]|群組|頁面|程式|資料庫|後台|會議|辦公|公司))|入內|進屋(?![^,]{0,2}(?:要求|請求|申請))|入屋|入室|入房|進出|進到|進房|進[來去](?!電|貨)|進(?=[^,入]{1,6}(?:房間|屋內|房內|家裡))|到(?:房|屋|室)內|來[看巡][^,]{0,2}[房屋]|巡房|看房前|帶(?:人|客人?|客戶|仲介|買[方家])看[屋房]|帶看(?![^,]{0,8}(?:照片|相片|影片|影像))|(?:查看|察看|檢查|檢視|巡視|查訪)屋況|(?:查看|察看|檢查|檢視|巡視|查訪)(?=[^,]{0,8}(?:屋|房|租賃物|租賃標的|標的物|現場)(?![^,]{0,12}(?:照片|相片|影片|影像|圖|報價|估價|單據|帳單|清單|明細|收據|發票|文件|資料|紀錄|記錄|契約|合約|權狀|謄本|證明|證書|保單|報告)))/;
const ENTER = new RegExp(`${ENTER_BASE.source}|(?:開門|進門|巡屋|查察|巡查)(?=[^,]{0,10}(?:屋|房|室|租賃|設備|環境|水電|家電|整潔)|(?:查看|檢視|巡查|進|入))|(?:過去|來)(?:看|檢查)[^,]{0,5}房間`);
const ACCESS_MANNER = new RegExp(`(?:持|拿|使用)(?:備用)?鑰匙(?=[^,]{0,12}${ACCESS_ACTION})|(?:自由|逕行?|逕自|直接|自行|自己)(?=[^,]{0,10}${ACCESS_ACTION})|(?:不預告|無預警)(?=[^,]{0,12}${ACCESS_ACTION})`);
const ANY_TIME = new RegExp(`隨時|(?<=(?<![不取獲])[得可]以?)擅自|任何時[間候]|任意|想[^,]{1,6}就|不定[時期](?=[^,]{0,6}${ACCESS_ACTION})|隨意|${ACCESS_MANNER.source}`);
// 「不得不事先通知」「不能不通知」是一定要通知。
const NO_NOTICE =
  /(?<!不(?:得|能|可|可以|應|准|許)|禁止|嚴禁)(?:(?:無須|無需|不須|不需|毋須|毋需)要?|不必|不用|無庸|毋庸|免(?:予)?|未|不待|不經|不(?=另|再|[事先前預]{0,3}[通告]))(?:另行?|事先|事前|預先|先|再|經|得|徵得|取得|獲得){0,4}(?:甲方|乙方|承租人|承租方|房客)?[之的]?(?:事先|事前|書面){0,3}(?:通知|告知|知會|同意|許可|允許|准許|預約)|不(?:以|把)(?:事先|事前|預先)?(?:通知|告知|知會)[^,]{0,4}(?:為必要|當作必要)|(?:不預告|無預警)(?=[^,]{0,12}(?:進|入|開門))/g;
// 「不用先打招呼」「不必先跟房客說」「不用約時間」「不經預告」都是不用先通知；先換成同一種說法，後面的規則就不必各寫一遍。
const NEED_NOT_ASK =
  /(?:無須|無需|不須|不需要?|毋須|毋需|不必|不用|不會|免(?:予)?|不經|不(?=先|事先|預先|另外|跟|向))(?:再|另外|另行|特別|特地|要|事先|事前|預先|提前|先){0,5}(?:跟|向|和|與)?([甲乙]方|承租[人方]|房[東客]|租客|屋主|出租[人方])?(?:事先|事前|預先|提前|先|另行|另外){0,4}(?:打[個聲]?招呼|[說講](?:一聲|好)?|聯[絡繫]|約(?:好|定)?時間|徵詢|徵求|預告|過問|問過?|報備|通知|告知|知會|照會)(?:(?:[甲乙]方|承租[人方]|房客|租客)?[之的]?(?:意願|意見))?/g;
// 「無事先通知乙方之義務」「事先通知乙方並非必要」：同樣是不用先通知。
const NOTIFY = "(?:事先|事前|預先|提前|先|書面){0,3}(?:通知|告知|知會)([甲乙]方|承租[人方]|房[東客]|租客|屋主|出租[人方])?";
const NO_DUTY = new RegExp(`(?<!有)(?:無|沒有|不負|不具)${NOTIFY}[之的]?(?:義務|責任|必要)|${NOTIFY}(?:並非|並不是|不是|非屬?)(?:必要|必須|義務|前提|要件|條件)[^,]{0,2}`, "g");
// 「但不得事先通知乙方」「不能先跟房客說」：連講都不准講，更不算有約定先通知。「不得不通知」「不得未通知」「不得事後才通知」不是。
const FORBIDS_NOTICE = /(?:不得|不可|不能|不准|不許|禁止|嚴禁)(?:甲方|出租[人方]|房東)?(?:事先|事前|預先|提前|先|另行){0,4}(?:跟|向|和|與)?(乙方|承租[人方]|房客|租客)?(?:事先|事前|預先|提前|先){0,4}(?:通知|告知|知會|[說講])(乙方|承租[人方]|房客|租客)?(?=,|$)/g;
// 「進屋後再告知」「事後通知即可」：人已經進去了，不是先約時間。
const ENTERED = "(?:事後|嗣後|隔日|翌日|次日|(?:進入|入內|進屋|入屋|入室|進出|進房|查看|察看|檢查|檢視|巡視|查訪|帶看|修繕|維修|離開|出門|離屋|離房)[^,前先後]{0,6}?後|(?:離開|離去|離屋|離房)(?:房屋|屋內|現場)?(?:時|前|之際)|(?:進入|入內|進屋|入屋)[^,前先後]{0,4}?時(?=再|才|始|順便))";
// 「通知乙方之時間為進屋後」「通知乙方得於事後補行」：時間寫在通知後面，換成「事後再通知」。「事先通知乙方並於事後補行書面」不是。
const TOLD_LATER = new RegExp(
  "(?<!事先|事前|預先|提前|先|前)(?:通知|告知|知會)(乙方|承租[人方]|房客|租客)?(?:"
  + `[之的]?(?:時間|時點|時機|期限|日期)(?:得|可以?|應|則|均|係|為|是|在|於|訂|定){1,4}${ENTERED}(?=$|,|即可|為之|[之的]?[\\d一二兩三四五六七八九十])`
  + `|(?:(?:,?(?:但|惟)?(?:得|可以?)|[應僅則均係是]){1,3}(?:於|在|至|延至|遲至)?|於|在|延至|遲至)${ENTERED}(?:[\\d一二兩三四五六七八九十]{1,3}(?:日|天|小時)(?:之?內|以內)?)?(?:再|才|始|另)?(?:補?[行辦發為予]|補|為之|辦理|完成)?(?:書面)?(?:通知|告知|知會)?(?:即可)?(?=$|[,且並]))`,
  "g",
);
const plainNotice = (s: string) =>
  s.replace(TOLD_LATER, (_, party?: string) => `事後再通知${party ?? ""}`).replace(/未(?:事先|事前|預先|先)?(?:通知|告知|知會)(?:乙方|承租人|房客|租客)者?(?:不得|不可|不能)(?:為之|進入|入內|進屋)/g, "應事先通知乙方始得進入")
    .replace(FORBIDS_NOTICE, (_, a?: string, b?: string) => `無須通知${a ?? b ?? ""}`).replace(NO_DUTY, (_, a?: string, b?: string) => `無須通知${a ?? b ?? ""}`).replace(NEED_NOT_ASK, (_, party?: string) => `無須通知${party ?? ""}`)
    .replace(/(?:沒|沒有|未)[^,]{0,3}?(?:先|事先|提前)(?:跟|向|和|與)?(?:乙方|承租人|房客|租客)?(?:聯[絡繫]|通知|告知|知會|[說講])[^,]{0,5}?(?:也)?(?:可|得|能)/g, "無須通知即可")
    .replace(/(?:無須|無需|不必|不用|毋庸)[^,]{0,6}?(?:通知|告知|知會)[^,]{0,3}?(?:或|及|與|和)(?:徵得|取得)[^,]{0,6}?(?:同意|許可)/g, "無須通知")
    .replace(/(?:無須|無需|不必|不用)[^,]{0,6}?(?:徵得|取得)[^,]{0,6}?(?:同意|許可)[^,]{0,3}?(?:或|及|與|和)(?:先|事先|事前)?(?:通知|告知|知會)/g, "無須通知")
    .replace(/並非不能在未(?:通知|告知|知會)[^,]{0,6}(?:情況|情形)下/g, "無須通知");
// 「每次先問過房客」「時間雙方談妥」「先打給房客」「等房客答應」也是先通知。
const ASKED = "談妥|[說講約]好|另約|答應|先(?:跟|向|和|與)?(?:乙方|承租[人方]|房客|租客)?(?:約|問|[說講]|聯[絡繫]|打(?:給|電話)|傳訊)";
const NOTICE_WORDS = /通知|告知|知會|預約|約定?(?:好)?時間|徵得|(?:取得|獲得?|得到|經)[^,]{0,8}(?:同意|許可|允許|准許)|(?:同意|許可|允許)後|(?:必?須|應|需要?|要)[經得有由]?(?:乙方|承租人|承租方|房客)(?:事先|事前|書面){0,3}(?:的)?(?:同意|許可|允許|准許)/;
const NOTICE = new RegExp(`${NOTICE_WORDS.source}|${ASKED}`);
// 「乙方不得要求事先通知」是更不用通知，不是有通知。
// 「租金調整應於三十日前通知乙方」講的是別件事，不是進屋前要通知。
const OTHER_TOPIC = /租金|房租|押金|擔保|費|續[約租]|終止|解[約除]|退租|搬|遷|轉租|出售|出賣|讓與|帳[號戶]|違約|漲|調整|改建|保險/;
const MAY_NOT_ASK = /(?:不得|不可|不能|不准|無權|禁止|嚴禁)[^,]{0,6}?(?:要求|請求|主張)[^,]{0,10}?(?:通知|告知|知會|同意|預約|約定?時間)/;
// 「得入內檢查電表,事後再通知即可」：進去之前不說。
const ONLY_AFTERWARDS = /(?:事後|隔日|翌日|次日|(?:進[屋入去]|入[內屋])(?:屋內)?(?:之|以)?後|(?:出門|離屋|離房)後)(?:再|才|始|補)(?:行|為)?(?:通知|告[知訴]|知會|[說講])/;
const TOLD_AFTER = new RegExp(`${ENTERED}[^,前先]{0,12}?(?:通知|告知|知會)`, "g");
const ENDS_ENTERED = new RegExp(`${ENTERED}$`);
// 「是否事先通知由甲方自行決定」「得自行決定要不要通知」：可以不通知，不算有約定要通知。
const OPTIONAL_NOTICE = /(?:是否|要不要|得否|有無)(?:需|須|應|要|先|事先|事前|預先|另行|再){0,4}(?:通知|告知|知會)(?:乙方|承租人|承租方|房客)?/g;
// 「得視需要事先通知」「可事先通知乙方」：要不要通知由房東決定；「得於通知後進入」「得通知乙方並進入」則是先通知。
const MAY_NOTIFY = /(?:(?:得|可|可以)?(?:視|依|斟酌)(?:情[況形]|狀況|需要|必要|需求|個案){1,3}(?:得|可|再|而)?|(?<![不應須必需始方經取獲徵])(?:得|可以?)(?:自行|斟酌|考慮|選擇|儘量|盡量)?)(?:於?事先|事前|預先|先|另行){0,4}(?:通知|告知|知會)(?![^,]{0,12}(?:後|並|始|方可|才|再))/g;
const NO_REAL_NOTICE = /(?:甲方|出租人|房東|屋主)(?:得|可以?|有權|均|一律|逕行|隨時){0,3}(?:拒絕|不理會|不予?理會|不接受|無視|忽略|婉拒)[^,]{0,12}(?:通知|告知|知會)[^,]*|(?:甲方|出租人|房東|屋主)不受前述通知限制|通知後無論乙方是否同意[^,]*/g;
// 「進入屋內張貼通知」「進屋送達通知書」：通知是進去放的一張紙，不是進去之前先講。
const NOTICE_PAPER = /(進入|入內|進屋|入屋|屋內|房內|室內)([^,]{0,6}?)(?:張貼|黏貼|貼|送達|送|遞送|投遞|放置|留置|留下|發放|交付)[^,通公]{0,6}(?:通知|公告)(?:書|單|函|信|事項)?/g;
const asksFirst = (clause: string) => NOTICE.test(clause.replace(NOTICE_PAPER, "$1$2").replace(TOLD_AFTER, "").replace(OPTIONAL_NOTICE, "").replace(MAY_NOTIFY, "").replace(NO_NOTICE, "").replace(NO_REAL_NOTICE, ""));
// 「乙方應於入住時閱讀火災逃生說明」：是另一項義務，不是緊急狀況；「應於發生火災時通知」仍是
const OWN_DUTY = /^(?![^,]*(?:發生|遇|如|若|倘|一旦))[^,]*(?:應|須|需|不得|不可)[^,]*[^,時者況形]$/;
const EMERGENCY = /緊急|火災|火警|失火|漏水|淹水|滴水|爆裂|外洩|濃煙|瓦斯味|呼救|受困|昏倒|昏迷|救人|救護|急救|危險|急迫|災害|天災|地震|不可抗力/;
// 「進屋檢查漏水」「為防止火災」是平常的巡查，不是已經發生的緊急狀況。
const ROUTINE = /(?:檢查|檢視|查看|察看|查驗|巡視|巡查|確認|了解|瞭解|防止|預防|避免|防範)[^,]{0,12}?(?:漏水|火災|危險|外洩|淹水)(?:[、及或與和等之的]?(?:漏水|火災|危險|外洩|情形|狀況|情況)){0,5}/g;
// 「即使沒有緊急情況」「不論是否緊急」「非緊急時」：不是只限緊急狀況。
const NOT_URGENT = new RegExp(`(?:沒有?|並?無|並?非|不是|未|是否|不論|無論|不管|不問|不(?:以|限於)|包括但不限於)(?:有無|有(?!無)|是否|因|屬|為|發生|遇|任何|於){0,4}(?:${EMERGENCY.source})`, "g");
const URGENT_NOT_LIMIT = /不以(?:發生)?緊急[^,]{0,6}(?:為限|為前提)|不限於緊急|包括但不限於緊急/;
// 「除緊急情況外應事先通知」：緊急是例外，平常仍要先通知。
const EXCEPT_URGENT = new RegExp(`除(?!外)[^,除]{0,12}?(?:${EMERGENCY.source})[^,除]{0,10}?外`, "g");
// 「緊急情況或例行檢查時」：平常也能進，不是只限緊急。
const ALSO_ROUTINE = /(?:或|及|與|和|、)(?:為|於|因|是|有)?(?:例行|定期|平時|平常|日常|帶看|看屋)|(?:例行|定期|平時|平常|日常|帶看|看屋)[^,]{0,8}(?:或|及|與|和|、)/;
// 「火災保險」「漏水責任」「火災警報器」只是提到，不是發生了緊急狀況；「火災警報器響起時」才是。
const URGENT_TOPIC = new RegExp(`(?:${EMERGENCY.source})(?:[、及與和或](?:${EMERGENCY.source})){0,4}(?:之|的)?(?:相關)?(?:保險|險|責任|(?:應|須)?負|(?:警報|偵測|感應|感知)器(?![^,]{0,4}(?:響|作動|鳴|啟動)))`, "g");
// 「火災或修繕需要時」「檢查或漏水時」：並列的另一項是平常的事。「進入檢查或救人」「緊急檢查或修繕」不是。
const ORDINARY = "(?:修繕|維修|檢查|檢視|查看|巡視|抄表|清潔|消毒)";
const OR_ORDINARY = new RegExp(
  `(?:${EMERGENCY.source})(?:情[況形]|狀況|事[故件]|之虞|發生|等)?[或及與和、](?:為|於|因|是|有|需要?)?(?:進行|辦理)?(?:一般|例行|定期|日常|平常)?${ORDINARY}(?![^,]{0,8}(?:${EMERGENCY.source}))`
  + `|(?<!(?:緊急|急迫|搶|進入|入內|進屋)[^,]{0,6})${ORDINARY}(?:之?需要|必要)?[或及與和、](?:為|於|因|是|有|遇)?(?:發生)?(?:${EMERGENCY.source})(?![^,]{0,2}(?:修繕|維修|檢查)?等)`,
);
// 「除乙方不在家外均須事先通知」「應事先通知,帶看時不在此限」：平常也能不通知就進去，等於沒有要求通知。
const NOTICE_WORD = "(?:通知|告知|知會|同意|許可|約定時間)";
const FAIR_EXCEPTION = new RegExp(`${EMERGENCY.source}|搶修|約定|法[令律規]|依法|同意|許可|(?:乙方|承租[人方]|房客|租客)[^,]{0,6}(?:要求|請求|申請|報修|邀)|逾期|終止|屆滿|點交`);
const exemptsOrdinaryEntry = (s: string): boolean =>
  [...s.matchAll(new RegExp(`除(?:了)?([^,除]{2,16}?)(?:之外|以外|外)[^,]{0,14}?${NOTICE_WORD}`, "g")), ...s.matchAll(new RegExp(`${NOTICE_WORD}[^,]{0,10},(?:但|惟)?([^,]{2,16}?)(?:時|者|期間|的話)?,?(?:則)?不在此限`, "g"))]
    .some((m) => !FAIR_EXCEPTION.test(m[1]));
// 「緊急照明設備」「急救箱」「緊急逃生梯」是東西的名稱，不是出事了；「緊急求救鈴響起時」「緊急疏散時」才是。
const URGENT_THING = /(?:緊急|急救|救護|救援|救難|災害|火災|地震)(?:防[護救災])?(?:照明|出口|設備|設施|器材|裝置|用[品具]|工具|物資|燈具?|電源|電話|按[鈕鍵]|開關|箱|包|藥|毯|(?:發電|廣播|對講)機?|(?:求救|呼叫|通報|警示)(?:鈴|鈕|按鈕|系統|設備|裝置|器)|聯絡(?:人|電話|資訊|卡|簿)|(?:逃生|避難|疏散)(?:梯|口|門|通道|路線|動線|設備|設施|器材|繩|燈|圖|標[示誌]|指示))(?![^,]{0,4}(?:響|作動|鳴|觸發))/g;
const isUrgent = (clause: string) => !ALSO_ROUTINE.test(clause) && !OR_ORDINARY.test(clause) && EMERGENCY.test(clause.replace(ROUTINE, "").replace(NOT_URGENT, "").replace(EXCEPT_URGENT, "").replace(URGENT_TOPIC, "").replace(URGENT_THING, ""));
// 前一句是「發生火災時」「如遇緊急情況」才是進屋的條件；「乙方應投保火災保險」只是提到火災。
const WHEN_URGENT = /如|若|倘|遇|於|因|為|發生|情[況形]|狀況|之虞|必要|[時者際故]$/;
// 「得隨時進入屋內且應於火災時協助疏散」：「且應」後面是另一件事，緊急要寫在進屋那一段，或前一段的條件裡、後一段的「以…為限」。
const NEXT_MATTER = /[且並而但及](?=(?:[甲乙]方|[出承]租[人方]|房[東客]|屋主|租客)?(?:仍|亦|另|均){0,3}(?:應|須|需|得|可|不得|不可(?!抗)|有權|負責))/;
function urgentEntry(clause: string): { urgent: boolean; own: string } {
  const parts = clause.split(NEXT_MATTER);
  const at = parts.findIndex((p) => ENTER.test(p));
  const urgent = parts.some((p, i) => isUrgent(p) && (i === at || (i < at ? !/除/.test(p) && (WHEN_URGENT.test(p) || new RegExp(`(?:${EMERGENCY.source})$`).test(p)) : /為限|[僅只]限|限於/.test(p))));
  // 「得隨時進入屋內並應於緊急時通知」：只有緊急才通知，平常進屋還是不通知。
  return { urgent, own: parts.filter((p, i) => i === at || !isUrgent(p)).join("且") };
}
// 租約結束、房子還了以後才進去，不是租期中。「屆滿前」還在租期內。
// 「房屋點交後」多半是剛交屋；乙方點交（把房子還回去）才是租約結束。
const AFTER_LEASE = /(?:終止|屆滿|期滿|到期|解除|結束|消滅|返還|歸還|遷出|遷離|搬離|搬遷(?!入住|進住|入居)|搬空|退租|交還|還(?:鑰匙|門匙)|(?:乙方|承租人|房客)[^,前甲出]{0,8}點交)[^,前]{0,22}?(?:後|時|之日起|日起|翌日|次日)/;
// 「租期屆滿乙方仍未搬離者」：沒寫「後」，也是租約結束之後。
const OVERSTAY = /(?:終止|屆滿|期滿|到期|解除|結束)[^,前]{0,8}?(?:未|不|拒)[^,]{0,4}?(?:搬|遷|返還|歸還|騰空|點交)/;
// 「得隨時進入,但僅限租約終止後」：條件寫在後面。
const ONLY_AFTER_LEASE = new RegExp(`(?:僅|只|限)[^,前]{0,8}?${AFTER_LEASE.source}`);
// 「租賃期間及租約終止後均得隨時進入」：租期內也可以。
// 「終止後及租賃期間均得」「自起租日起至終止後一個月內」也是。
const BOTH_TERMS =
  /(?:租賃?期[間內中]|存續期間)(?:內|中)?[及或與和、]|後[^,]{0,6}?[及或與和、][^,]{0,4}?(?:租賃?期[間內中]|存續期間)|(?:起租|簽約|訂約|入住|承租|租賃開始|生效)[^,]{0,4}?(?:起|開始)[^,]{0,3}?[至到]/;
// 「得隨時進入檢查,惟進行修繕時應事先通知」：只有修繕才通知，檢查還是隨時進來。
const PURPOSES = [/修繕|維修|修理|施工|整修|裝修/, /檢查|檢視|查看|察看|巡視|查訪/, /帶看|看屋|參觀/, /抄表|消毒|清潔/];
const PURPOSE_WORDS = "(?:修繕|維修|修理|施工|整修|裝修|檢查|檢視|查看|察看|巡視|查訪|帶看|看屋|參觀|抄表|消毒|清潔)";
const PURPOSE_WHEN = new RegExp(`${PURPOSE_WORDS}[^,]{0,6}?(?:時|前)`);
const otherPurpose = (notice: string, entry: string) => {
  if (!PURPOSE_WHEN.test(notice)) return false;
  // 「進入檢查或帶看,但帶看前應通知」：檢查沒有管到，每一種用途都要先通知才算
  const allowed = PURPOSES.filter((p) => p.test(entry));
  return !allowed.length || allowed.some((p) => !p.test(notice));
};
// 「得隨時進入屋內檢查且帶看前應通知乙方」：同一個子句裡，通知只管帶看，管不到檢查。
const NEXT_PURPOSE = new RegExp(`[且並而但惟](?=[^,]{0,8}?${PURPOSE_WORDS}[^,]{0,6}?(?:時|前)|(?:仍|亦|另)?(?:得|可|有權))`);
/** 拿掉同一子句裡只管別種用途的通知；`previous` 是前一個子句。 */
function withoutOtherPurposes(clause: string, previous: string): string {
  const parts = clause.split(NEXT_PURPOSE);
  const at = Math.max(0, parts.findIndex((p) => ENTER.test(p) && ANY_TIME.test(p)));
  return parts.filter((p, i) => i === at || !(asksFirst(p) && otherPurpose(p, `${previous},${parts[at]}`))).join("");
}
const onlyAfter = (text: string) => AFTER_LEASE.test(text) && !BOTH_TERMS.test(text) && !/入住[^,]{0,8}點交後|點交後[^,]{0,12}租期內/.test(text);
const LIMITED_TO_AFTER = new RegExp(`^[^,]{0,6},?(?:但|惟|並|且)?(?:以|僅|只|限)[^,前]{0,8}?${AFTER_LEASE.source}(?:始|才|方)?(?:適用|為限|為準|有效|生效)?(?:$|,)`);
const COMMON_AREA = /^[^,屋房室]{0,4}(?:公共|公設|共用|社區|頂樓|樓梯|走廊|機房|庭院|停車場|大樓|大廳|門廳|車庫|大門|交誼廳|中庭|管理室)(?![^,]{0,12}(?:屋|房間|套房|雅房|臥室|室內|租賃|承租|專有|住[處家宅所]))/;
// 「甲方保證不隨時進入」「甲方同意未經乙方許可不進入」：房東承諾不進去；「同意不通知即進入」不是
const PROMISED_NOT = /(?:承諾|保證|同意|切結)[^,]{0,16}不(?![通告知經須需必用預先事另])[^,得]{0,3}$/;
const NO_ENTRY = "(?:不得|不可|不能|不應|不會|不准|不許|不予|不宜|無權|無法|沒有(?:權利|權限|資格)|(?:不|未)(?:授權|授予|賦予|給予)|禁止|嚴禁|切勿|(?:並|亦|也)?(?:無|沒有|未(?:享|具)?有)(?=(?:隨時|任意|逕行|逕自|自由|自行)?$))";
const NOT_ALLOWED = new RegExp(`${NO_ENTRY}(?!.{0,12}(?:拒絕|阻|妨|異議|反對))`);
const NOT_ALLOWED_NEAR = new RegExp(`${NO_ENTRY}(?![^,]{0,4}(?:拒絕|阻|妨|異議|反對))[^,]{0,4}$`);
// 「通知與否由甲方決定」換成的記號，不會出現在合約文字裡
const OPTIONAL_MARK = "\uE000";

const ENTRY: RiskFinding = {
  id: "lease-landlord-enters-anytime",
  level: "yellow",
  title: "房東可以隨時進屋，或不必先通知",
  detail: "這一條讓房東不用先和承租人約時間就能進去。房子交給承租人後，出租人在租期內應保持適合約定使用的狀態（民法第 423 條）；住宅制式租約的公告也寫明，出租人為了修繕要做的必要行為，應在相當期間前先通知（應記載事項第 9 點）。公告沒有逐字規定其他進屋情形，這裡是提醒容易起爭執，不是說這一條一定無效。",
  legalBasis: ["民法 §423", "住宅租賃定型化契約應記載事項第 9 點"],
  suggestion: "改成事先約時間，例如「出租人因修繕或查看屋況需要進入時，應於三日前通知承租人並約定時間；發生火災、漏水等緊急情況時不在此限」。",
  referLawyer: false,
};
// 「未經乙方同意,不得進入」「未通知乙方者,乙方得拒絕其進入」：說的是要先同意，不是不用同意。
const NOT_WITHOUT =
  /(?:不得|不可|不能|不應|禁止|嚴禁)[^,未]{0,6}?(未[^,未]{0,14}?(?:同意|許可|允許|預約|(?:通知|告知|知會)(?:[甲乙]方|[出承]租[人方]|房[東客])?))[^,]{0,8}|(未[^,未]{0,14}?(?:同意|許可|允許|預約|(?:通知|告知|知會)(?:[甲乙]方|[出承]租[人方]|房[東客])?)者?),?([^,未]{0,6}?)(?:(?:不得|不可|不能|不應|禁止)[^,]{0,8}?(?:進|入內|入屋|為之)|(得(?:拒絕|終止|解除)))[^,]{0,8}/g;
// 「事先通知管理員」「須經管委會同意」：承租人還是不知道有人要進來，不算有先通知。
const OUTSIDER =
  "(?:管理(?:員|室|處|中心|委員會|公司|人員?|單位|組)|管委會|保全(?:人員|公司)?|警衛|守衛|總幹事|物業(?:公司)?|仲介|房仲|代管(?:業者?|公司|人)|[里鄰]長|鄰居|室友|(?:(?:乙方|承租人|房客|租客)[之的]?)?(?:訪客|來賓|客人|親友)|其他住戶|警察|警方|派出所|鎖匠|水電[工師]|師傅|廠商|第三人|他人)";
/** 把通知對象寫明是別人的部分拿掉；同時也通知承租人（「通知管理員及乙方」「由管理員轉告乙方」）的留著；「先通知管理員或乙方」可以只通知管理員，也要拿掉（「無須通知管理員或乙方」是兩個都不用，留著）。 */
function withoutOutsiders(tenant: string): (clause: string) => string {
  const whose = "[^,乙甲承房租客後並且而由時及或與和於陪會請偕]{0,6}?";
  const several = `${whose}${OUTSIDER}(?:[及與和或、]${whose}${OUTSIDER}){0,3}`;
  // 「通知管理員但無須通知乙方」「而非乙方」：承租人沒有被通知；「且不得不通知乙方」「不得未通知乙方」則有。
  const notNegated = "(?:(?!(?<!不得)(?:[無毋免非勿沒未]|不(?!得[未不])))[^,]){0,6}?";
  const alsoTenant = `(?!(?:[及與和或、]|${notNegated}(?:轉|代|通知|告知|知會))${notNegated}(?:${tenant}))`;
  const told = new RegExp(`(?:通知|告知|知會|聯[絡繫]|問過?|打(?:電話)?給|傳訊息?給)${several}${alsoTenant}`, "g");
  const talked = new RegExp(`(?<!(?:${tenant}))[跟向和與]${several}(?:事先|事前|先)?(?:通知|告知|知會|預約|約定?(?:好)?時間|[說講約]好|談妥)${alsoTenant}`, "g");
  const agreed = new RegExp(`(?<!(?:${tenant})[及與和或、][^,]{0,6})${OUTSIDER}[之的]?(?:事先|事前|書面){0,3}(?:同意|許可|允許|准許|答應)後?`, "g");
  const eitherOne = new RegExp(`(?<!(?:[無毋]須|[無毋]需|不須|不需要?|不必|不用|免|未)[^,]{0,6})(?:通知|告知|知會)${several}(?=或[^,]{0,6}?(?:${tenant}))`, "g");
  // 「通知乙方或管理員即可」：只跟管理員說也行，等於不必通知承租人。
  const orOthers = new RegExp(`(?:通知|告知|知會)(?:${tenant})或[^,]{0,4}?(?:管理[員室處]|管委會|管理委員會|物業|警衛|保全|鄰居|仲介|房仲|訪客|來賓|客人|親友)`, "g");
  const ratherThan = new RegExp(`而?(?:並?非|不是)(?:通知|告知|知會)(?:${tenant})`, "g");
  return (clause) => clause.replace(ratherThan, "").replace(eitherOne, "").replace(orOthers, "").replace(told, "").replace(talked, "").replace(agreed, "");
}

function needsEntryConsentReview(sentences: string[]): boolean {
  return sentences.some((s) => {
    if (!ENTER.test(s)) return false;
    // A notice reference is not evidence of advance notice to the tenant: a conflict
    // about timing or a qualified recipient only supports reading the original clause.
    const notice = /(?:通知|告知|知會)/;
    const waivedTiming = /(?:不必|不需|不用|無須|無需|免)(?:在|於)?(?:事先|事前|預先|提前|先)(?:通知|告知|知會)/;
    const qualifiedRecipient = new RegExp(`${notice.source}(?:${TENANT})[之的](?!本人)`);
    if (ANY_TIME.test(s) && (qualifiedRecipient.test(s) || (waivedTiming.test(s) && notice.test(s.replace(waivedTiming, ""))))) return true;
    if (!unclearConsent(s)) return false;
    return s.split(",").some((clause, i, clauses) =>
      unclearConsent(clause) && [clauses[i - 1], clause, clauses[i + 1]].some((part) => part && ENTER.test(part)));
  });
}

function checkEntry(sentences: string[], { landlord, tenant }: Parties): RiskFinding | null {
  const actors = new RegExp(`(${landlord})|${tenant}|維修人員|快遞|警察|警方`, "g");
  const toLandlord = new RegExp(`(?:事先|事前|預先|先){0,3}(?:通知|告知|知會)(?:${landlord})`, "g");
  const tellsLandlord = new RegExp(`(?:通知|告知|知會)(?:${landlord})`);
  // 「乙方須經甲方同意始得更換門鎖」要的是房東的同意，不是進屋前要乙方同意。
  const tenantAsks = new RegExp(
    `(?:徵得|取得|獲得?|得到|經)(?:事先|事前|書面){0,3}(?:${landlord})[^,]{0,6}?(?:同意|許可|允許|准許)|(?:${tenant})(?:必?須|應|需|要|如|若|非|未|先|事先|事前){0,4}(?:徵得|取得|獲得?|得到|經)(?!(?:事先|事前){0,3}(?:${tenant}))[^,]{0,8}(?:同意|許可|允許|准許)`,
  );
  // 「乙方可自由進出屋內且甲方亦得隨時進入」：換人做主詞就是另一句
  const nextActor = new RegExp(`,|[且並而但及](?=(?:${landlord}|${tenant})[^,不]{0,2}(?:得|可|有權))|但(?=(?:仍|亦|另|是)?(?:得|可以?|有權)(?!不))`);
  // 「甲方於乙方休息時得隨時進入」：乙方只出現在時間裡，進屋的是前面的甲方。
  const whileTenant = new RegExp(`(?<=(?:${landlord})[^,]{0,3})(?:${tenant})[^,得可]{0,10}?(?:時|期間|之際)(?=[^,]{0,3}(?:得|可|有權|隨時|逕))`, "g");
  const tenantAway = new RegExp(`[於在趁]?(?:${tenant})[^,得可]{0,6}?(?:外出|不在|未在|出差|上班|出國|缺席)[^,得可]{0,4}?(?:時|期間|之際|中)`, "g");
  // 「乙方不在家時甲方無須通知」：不用通知的是甲方；「乙方外出時不必告知」才是乙方。
  const awayThenLandlord = new RegExp(`${tenantAway.source}(?=${landlord})`);
  // 「乙方無須通知甲方」是承租人不用通知，不是房東進屋不用通知。
  const tenantNeedNot = new RegExp(`(?:${tenant})[^,]{0,8}?(?:無須|無需|不須|不需|不必|不用|毋須|毋需|無庸|毋庸|免)[^,]{0,6}?(?:通知|告知|知會)`);
  // 「甲方無須通知乙方,得進入」：乙方是被通知的人，不是進屋的人。
  const needNot = new RegExp(`(?:${NO_NOTICE.source})(?:(?:${landlord}|${tenant})(?![得可]))?`, "g");
  const byTenant = new RegExp(tenant);
  const byLessor = new RegExp(landlord);
  // 訪客會來屋裡，但通知訪客不等於通知承租人
  const signer = tenant.split("|").filter((who) => who !== "訪客").join("|");
  // 「乙方未同意前不得進入」的同意方是乙方，不能留下「乙方應經同意」當成乙方要徵詢別人。
  const tenantConsentBeforeEntry = new RegExp(
    `(?:${signer})(?:尚|仍)?未(?:事先|事前|預先)?(?:同意|許可|允許|准許)(?:前|之前|以前|時|者)?,?`
    + `(?:(?:${landlord}))?(?:不得|不可|不能|不應|不准|不許)[^,]{0,8}?(?:進屋|進入|進房|入內|入屋|入室|進出|進來)`, "g",
  );
  const toTenant = withoutOutsiders(signer);
  // 「訪客進屋前應先通知」「鄰居到訪應先告知承租人」：要通知的是別人，不是房東
  const thirdPartyNotice = new RegExp(`^(?:訪客|客人|親友|快遞|外送員?|[^,甲乙]{0,4}人員|${OUTSIDER})[^,]{0,12}?(?:應|須|需|要|必須)[^,]{0,10}?(?:通知|告知|知會)`);
  // 「甲方未經同意擅自進入者,乙方得請求賠償」：寫的是擅闖的後果，不是准許。有「得／可以…進入」就還是准許。
  const uninvited = /(?:未|沒有?|不)[^,]{0,18}?(?:通知|告知|知會|同意|許可|允許|准許|預約)|擅自|逕自/;
  const permitted = /(?<![不取獲徵許允准])(?:得|可以?|有權|隨時|任意)[^,]{0,12}?(?:進|入)/;
  const remedy = new RegExp(`(?:${tenant})(?:得|可以?|有權)[^,]{0,12}?(?:請求|要求|主張|終止|解除|求償|賠償|報警|提告)|(?:^|,|者|${landlord})(?:每次|即|均|皆|亦)?(?:應|須|需|要)[^,]{0,10}?(?:賠償|違約金|罰款|負[^,]{0,6}責任)(?!(?:${landlord}))`);
  // 「應先通知,但甲方認有必要時不在此限」：要不要通知由房東說了算，等於沒約定。
  const landlordExempts = new RegExp(`${NOTICE_WORD}[^,]{0,10},(?:但|惟)?(?:如|若|倘)?(?:${landlord})(?:認|覺得|視)[^,]{0,12},?(?:則)?不在此限`);
  const restrictedAfter = new RegExp(`^(?:但|惟)?(?:僅限|只限|限於)(?:發生)?(?:${EMERGENCY.source})|^(?:但|惟)?發生(?:${EMERGENCY.source})[^,]{0,8}?時(?:始|才|方)得進入|^(?:但|惟)?(?:僅|只)?限?(?:租約|契約)[^,]{0,8}?(?:終止|屆滿)[^,]{0,15}?(?:乙方|承租人)[^,]{0,6}?點交後(?:始|才|方)得進入`);
  const consentOnly = new RegExp(`^(?:但|惟|然|不過)?(?:以|僅限|只限|限於)?(?:${tenant})(?:事先|事前|預先)?(?:同意|許可|允許|准許)(?:(?:後|時)(?:為限|為前提)?|為限|為前提|始得進入)?$`);
  // 「事先通知乙方與否由甲方自行決定」「要不要先跟房客說由房東決定」：房東可以不說，不算有約定要通知。由承租人決定的不算在內。
  const tell = "(?:通知|告知|知會|聯[絡繫]|打招呼|[說講]|問|約)";
  const decides = "(?:自行|自己|單方|全權)?(?:決定|判斷|斟酌|考量|裁量)";
  const landlordDecides = new RegExp(
    `(?:事先|事前|預先|先|另行){0,2}(?:徵得|取得|經)?(?:${tenant})?(?:通知|告知|知會|聯[絡繫]|同意)(?:${tenant})?(?:與否|或不(?:通知|告知|知會))(?![^,]{0,4},?應?由(?:雙方|${tenant}))`
    + `|(?:是否|要不要)[^,進入]{0,12}?${tell}[^,進入]{0,8}?,?[由看依視]?(?:${landlord})${decides}`
    + `|(?:${landlord})(?:得|可|可以|有權)?${decides}(?:是否|要不要)[^,進入]{0,12}?${tell}`,
    "g",
  );
  // 房東可以不通知就是不必先通知，換成記號留下來；談的是同意、續約、調租金、通知管理員或事後通知的不算。
  const tellsWord = /通知|告知|知會|聯[絡繫]|招呼|[說講](?!明)|問|(?<![續解違換簽訂合契租])約/;
  const decidedAfter = new RegExp(`^[^,]{0,4},?應?[由看依視](?:${landlord})[^,]{0,6}?(?:決定|判斷|斟酌|考量|裁量)`);
  const decidedBefore = new RegExp(`(?:${landlord})[^,]{0,4}${decides}$`);
  const namesLandlord = new RegExp(`(?:${landlord})(?:得|可|可以|有權)?${decides}`);
  const markOptional = (all: string, at: number, whole: string) => {
    const lead = whole.slice(Math.max(0, at - 30), at);
    const decided = namesLandlord.test(all) || decidedAfter.test(whole.slice(at + all.length, at + all.length + 30)) || decidedBefore.test(lead);
    const other = !tellsWord.test(all) || /同意/.test(all) || OTHER_TOPIC.test(all + (lead.split(",").pop() ?? "")) || /後,?$/.test(lead) || onlyOutsider(all);
    return decided && !other ? OPTIONAL_MARK : "";
  };
  // 「若乙方事先要求,甲方應於三日前通知」：乙方沒要求就不必通知，不算有約定先通知
  const ifTenantAsks = new RegExp(`(?:如|若|倘|於|經|應|只要)[^,]{0,4}(?:${tenant})[^,]{0,8}(?:要求|請求|提出|申請|不在|外出|在[家場])[^,]{0,4}$`);
  const onlyOutsider = (asked: string) => new RegExp(OUTSIDER).test(asked) && !new RegExp(signer).test(asked);
  for (const original of sentences) {
    if (new RegExp(`(?:範本|原載|草案|舊條款)[^,]{0,60}?${ACCESS_ACTION}[^,]{0,30}?(?:條款|約定),?[^,]{0,16}?(?:刪除|作廢|撤銷|不生效力)`).test(original)) continue;
    // 引用舊條款來刪除或宣告無效，引用文字不再是現行進屋權限。
    const raw = original.replace(/[「『][^「」『』]{0,100}[」』]/g, (quote, at) => {
      const before = original.slice(Math.max(0, at - 30), at);
      const after = original.slice(at + quote.length, at + quote.length + 40);
      return /(?<![不勿][得可能應]?)(?:刪除|撤銷|廢止|作廢)[^,]{0,8}$/.test(before)
        || /^[之的]?(?:約定|條款|特約|規定),?[^,不非]{0,8}(?:無效|不生效力|不具效力)/.test(after) ? "" : quote;
    }).replace(/(?:得|可|可以|有權)?(?:隨時|任意|任何時間)?(?:進入|進屋|入內|進出)[^,]{0,16}?[之的](?:約定|條款|特約|規定),?[^,不非]{0,8}(?:無效|不生效力|不具效力)/g, "");
    if (!ENTER.test(raw)) continue;
    const s = plainNotice(raw.replace(landlordDecides, markOptional)).replace(tenantConsentBeforeEntry, "應經同意").replace(NOT_WITHOUT, (all, never: string | undefined, asked: string, doer: string, refuse?: string) =>
      byLessor.test(never ?? asked) || onlyOutsider(never ?? asked) || (never === undefined && byTenant.test(doer) !== Boolean(refuse)) ? all : "應經同意",
    );
    const clauses = s.split(nextActor);
    // 哪幾句在講進屋前要通知。先算好，不要每遇到一次「進入」就整段重看一遍。
    const notices = clauses.map((c, i) => asksFirst(toTenant(c)) && !thirdPartyNotice.test(c) && !(i > 0 && ENDS_ENTERED.test(clauses[i - 1])) && !tellsLandlord.test(c) && !tenantAsks.test(c) && !isUrgent(c) && !OTHER_TOPIC.test(c)
      && !ifTenantAsks.test(i > 0 ? clauses[i - 1] : "") && !ifTenantAsks.test(c.replace(/^[但惟](?![如若倘於經應只])/, "如").slice(0, Math.max(0, c.search(/時[^,]{0,8}(?:通知|告知|知會)/)) + 1))
      // 「如要調整租金,應另以書面通知乙方」：通知的是前半句那件事
      && !(i > 0 && /^(?:如|若|倘)/.test(clauses[i - 1]) && OTHER_TOPIC.test(clauses[i - 1])));
    const lastNotice = notices.lastIndexOf(true);
    const leaky = exemptsOrdinaryEntry(s);
    if (landlordExempts.test(s) && !isUrgent(s)) return { ...ENTRY };
    let byLandlord = true; // 沒寫是誰進屋，當作房東
    for (const [i, clause] of clauses.entries()) {
      const enter = clause.match(ENTER);
      const doer = clause.slice(0, enter?.index).replace(needNot, "").replace(tenantAway, "").replace(whileTenant, "");
      const parties = [...doer.matchAll(actors)];
      // 「甲方得於乙方…進入」：得字前面那個才是進屋的人；沒有得字就看最靠近的
      const last = parties.filter((p) => /^[^,不]{0,2}(?:得|可|有權)/.test(doer.slice(p.index + p[0].length))).pop() ?? parties.pop();
      if (last) byLandlord = last[1] !== undefined;
      // 主詞在逗號前，逗號後只寫「得…進入」時沿用原子句的施權者。
      if (i > 0 && /^(?:得|可|可以|有權|但仍|惟仍)/.test(clause) && new RegExp(`^(?:${landlord})`).test(clauses[i - 1])) byLandlord = true;
      // 「不得擅自調漲租金且得隨時進入」：前面禁止的是別件事，只看「且得」後面。
      const grant = doer.slice(Math.max(0, ...[...doer.matchAll(/[且並但](?:仍|亦|另)?(?:得|可|有權)/g)].map((g) => g.index)));
      if (enter && ((KEEPS_OUT.test(doer) && !/(?:防止|避免|防範)[^,]{0,12}(?:受損|損壞|危險|事故)/.test(doer)) || (OUTSIDER_ENTERS.test(doer) && !/(?:得|可|有權)[^,]{0,8}$/.test(doer)))) continue;
      if (!enter || !byLandlord || NOT_ALLOWED.test(grant.slice(-40)) || PROMISED_NOT.test(grant.slice(-40)) || NOT_ALLOWED_NEAR.test(grant)) continue;
      if (/(?:如|若|倘)[^,]{0,12}(?:進屋|入內|入屋|進入|進房)[^,]{0,8}(?:應|須|需)(?:賠償|負責)/.test(clause) && !permitted.test(clause)) continue;
      if (!/(?:得|可|可以|有權)[^,]{0,12}?(?:進|入)/.test(clause) && uninvited.test(`${i > 0 ? clauses[i - 1] : ""},${clause}`) && remedy.test([clause.slice(enter.index), ...clauses.slice(i + 1, i + 3)].join(","))) continue;
      const near = clauses.slice(Math.max(0, i - 1), i + 2);
      // 「但僅限火災或例行檢查時」：例行檢查也能進來，不算只限緊急。
      const following = clauses[i + 1] ?? "";
      const limit = new RegExp(NO_NOTICE.source).test(following) && !OTHER_TOPIC.test(following)
        ? clauses[i + 2] ?? "" : following;
      if (consentOnly.test(limit) || restrictedAfter.test(limit) && (isUrgent(limit) || !EMERGENCY.test(limit))) continue;
      if (onlyAfter(clause.slice(0, enter.index)) || (i > 0 && (onlyAfter(near[0]) || OVERSTAY.test(near[0])))) continue;
      if (ONLY_AFTER_LEASE.test(`${clause.slice(enter.index)},${clauses[i + 1] ?? ""}`)) continue;
      if (COMMON_AREA.test(clause.slice((enter.index ?? 0) + enter[0].length))) continue;
      // 「甲方得隨時進入自己房間」：分租時房東自己留用的那一間，只略過這一段。
      if (/^[^,]{0,6}?(?:自己|自用|自住|自留|未出租)[^,乙承]{0,6}?(?:房|室|空間|區域)/.test(clause.slice((enter.index ?? 0) + enter[0].length)) && !byTenant.test(clause.slice(enter.index))) continue;
      const { urgent, own } = urgentEntry(clause);
      if (urgent || (i > 0 && isUrgent(near[0]) && WHEN_URGENT.test(near[0]) && !/除(?:了)?[^,]{0,12}外/.test(near[0]) && (!OWN_DUTY.test(near[0]) || /搶修|排除|救援|救護|處置/.test(near[0])))
        || (i > 1 && isUrgent(clauses[i - 2]) && WHEN_URGENT.test(clauses[i - 2]) && /避免|防止|搶修|排除/.test(near[0]))) continue;
      const calm = near.filter((c) => c === clause || (!isUrgent(c) && !(tenantNeedNot.test(c.replace(awayThenLandlord, "")) || tellsLandlord.test(c)))).join(",");
      // 「得隨時進入屋內且乙方應事先通知甲方外出行程」：同一句裡通知的對象是房東，不是進屋前要通知承租人。
      const said = withoutOtherPurposes(own, i > 0 ? clauses[i - 1] : "");
      const ownNotice = asksFirst(toTenant(said).replace(thirdPartyNotice, "").replace(toLandlord, "").replace(new RegExp(tenantAsks.source, "g"), ""));
      const covers = (k: number) => notices[k] && !otherPurpose(clauses[k], clauses.slice(Math.max(0, i - 1), i + 1).join(","));
      // 「…隨時進入屋內查看,乙方應配合,但甲方應於三日前通知乙方」：通知寫在更後面。承租人通知房東的不算
      const noticed = !(leaky && ANY_TIME.test(clause)) && (ownNotice || covers(i - 1) || (lastNotice > i && clauses.some((_, k) => k > i && covers(k))));
      // 「經乙方同意後甲方得進入,無須另行通知」：每次都要先同意，只是不用再通知一次。「同意後得隨時進入」不算
      const agreed = !ANY_TIME.test(clause) && [i - 1, i, i + 1].some((k) => notices[k] && /同意|許可|允許|准許/.test(clauses[k].replace(NO_NOTICE, "")));
      const noNotice = !agreed && (!noticed || MAY_NOT_ASK.test(calm) || (ANY_TIME.test(clause) && lastNotice <= i && /無須另行通知/.test(calm)))
        && (toTenant(calm).search(NO_NOTICE) >= 0 || MAY_NOT_ASK.test(calm));
      const optional = !noticed && !agreed && near.some((c) => c.includes(OPTIONAL_MARK));
      const waivedLater = ANY_TIME.test(clause) && lastNotice <= i && clauses.slice(i + 1, i + 3).some((c) => new RegExp(NO_NOTICE.source).test(c));
      if (noNotice || optional || (!noticed && !agreed && ONLY_AFTERWARDS.test(calm)) || (ANY_TIME.test(clause) && !noticed)
        || waivedLater || (!noticed && URGENT_NOT_LIMIT.test(calm))) return { ...ENTRY };
    }
  }
  return null;
}
// 「得入內查看;無須事先通知」「得隨時進屋;每次進屋前均須通知」：分號後面還在講進屋前要不要通知。
const STILL_ENTRY = /;(?=(?:但|惟|並|且|而)?(?:[甲乙]方|出租[人方]|房東|屋主)?(?:每次|均|皆|仍|應|必?須|需|要|無須|無需|不用|不必|不須|不需|毋須|免|不另|事先|進(?:屋|入)|入內)[^;。\n]{0,24}?(?:通知|告知|知會|同意|許可|約|聯[絡繫]|[說講]|招呼))/g;
// 「得隨時進入屋內。每次進屋前均須事先通知乙方。」：下一句明講進屋前怎麼通知，也算同一件事；沒寫到進屋的不接。
const NEXT_ENTRY = /[。\r\n]\s*(?=(?:(?:但|惟|並|且|而)?(?:[甲乙]方|出租[人方]|房東|屋主)?(?:於|在)?(?:每次|每回|凡)?(?:進(?:屋|入)|入內|入屋|看房前)[^;。\n]{0,24}?(?:通知|告知|知會|同意|許可|約|聯[絡繫]|[說講]|招呼)|每次[^;。\n]{0,16}?(?:先約|先談|同意)))/g;
const ENTRY_OPTIONAL_JOIN = new RegExp(`[。;](?=(?:${LANDLORD})(?:得|可|可以|有權)?(?:自行|自己|單方)?(?:決定|斟酌|判斷)[^。;]{0,12}(?:通知|告知|知會))`, "g");
// 先寫「每次進屋前須通知房客」，下一句才寫房東進屋權，也屬同一件事。
const PREV_ENTRY = /((?:每次|每回|凡)?(?:進屋|入屋|入內|進入)[^。;\n]{0,24}?(?:通知|告知|知會|同意|許可|聯[絡繫])[^。;\n]{0,12})[。\r\n]\s*(?=(?:甲方|房東|出租[人方]|屋主)(?:得|可|有權)[^。;\n]{0,12}?(?:進入|進屋|入內|入屋))/g;

const LIST_NO = "一二三四五六七八九十";
const LIST_ITEM = new RegExp(`^\\s*([(（]?)([${LIST_NO}]|\\d{1,2})([)）、.．])\\s*(\\S.*)$`);
const LIST_HEAD = /禁止事項|(?:不得|不可|不能|不准|禁止|嚴禁)[^,。;\n]{0,4}(?:下列|以下|左列)|(?:下列|以下|左列)[^,。;\n]{0,4}(?:情形|情事|行為|事項)[^。;\n]{0,16}(?:終止|解除|沒收|違約)/;

/** 「禁止事項：／（一）申請租金補貼／（二）遷入戶籍」：標題管到每一項，編號要從一連著數，才不會把下一條也算進去。 */
function carryHeading(text: string): string {
  let next = 0;
  let mark = "";
  let wrap = (item: string) => item;
  return text.split("\n").map((line) => {
    const item = next ? line.match(LIST_ITEM) : null;
    const no = item ? LIST_NO.indexOf(item[2]) + 1 || Number(item[2]) : 0;
    if (item && no === next && (next === 1 || mark === item[1] + item[3])) {
      next += 1;
      mark = item[1] + item[3];
      return wrap(item[4]);
    }
    if (next && !line.trim()) return line;
    next = 0;
    if (!LIST_HEAD.test(line) || !/(?:[:：]|事項|行為|情[形事]|終止|解除|違約|契約|租約|押金)\s*$/.test(line)) return line;
    next = 1;
    const byLandlord = /(?:甲方|出租人|房東|屋主)(?:(?!乙方|承租人|房客|租客)[^,。;\n]){0,6}(?:不得|不可|(?:禁止|嚴禁)(?!乙方|承租人|房客|租客)|有(?:下列|以下|左列))/.test(line);
    const ends = !/禁止事項|不得|不可|禁止|嚴禁/.test(line);
    wrap = (said) => {
      if (byLandlord) return `甲方不得${said}`;
      if (ends) return `乙方${said.replace(/^(?:乙方|承租人|房客)/, "").replace(/[者時]?[,;。]?$/, "")}者,甲方得終止租約`;
      return /不得|不可|不能|不准|不許|禁止|嚴禁/.test(said) ? said : `禁止${said}`;
    };
    return line;
  }).join("\n");
}

const DEPOSIT_REVIEW: RiskFinding = {
  id: "lease-deposit-review",
  level: "yellow",
  title: "請確認實收押金是多少",
  detail: "這段文字提到分次付款、約定變動、款項返還或多筆金額，無法只靠文字確定實際收取並保留的押金。",
  legalBasis: [],
  suggestion: "對照雙方最後同意的條款和收據，分清每次付款、已退金額與目前實際留存的押金。",
  referLawyer: false,
};
const DEPOSIT_CHANGES = /分(?:[\d一二兩三四五六七八九十壹貳參]{1,3})?(?:期|次|筆|批)|逐期|每(?:期|筆)(?:繳|付|交)|改約|修約|換約|重簽|變更(?:契約|金額|為|成)|更正(?:押金|金額|為|成)|調(?:整|降|低|高|漲)|減少|減免|改(?:收|為|成|約定)|(?:退款|退清|退還|退回|返還|歸還|還清|已退|退足)|分擔|為上限|先(?:付|繳|交)[^,]{0,22},?(?:再|另)(?:付|繳|交)|(?:補|追加)(?:收|繳|付)/;
const OWN_FINANCIAL_TOPIC = /^(?:但|而|惟)?(?:水電|管理|清潔|停車|修繕|鑰匙|仲介|匯款|搬家|其他)[^,]{0,5}費/;
const SINGLE_DEPOSIT_PREFIX = /^[:：=]?(?:新[臺台]幣|NT\$?|\$|相當於|等於|約定為|金額為|由(?:乙方|承租人|房客)|(?:乙方|承租人|房客)|須|應|為|收取|收|以現金|現金|支付|繳交|交付|繳納|付){0,5}$/;
const SINGLE_DEPOSIT_SUFFIX = /^(?:[元圓]整?|個半?月半?(?:[之的])?(?:月?租金|房租)?)(?:[整正]|租金){0,2}$/;
const BEFORE_DEPOSIT_SUFFIX = /^(?:[元圓]整?|個半?月半?(?:月?租金|房租)?)?(?:[之的]|(?:作為?|當作?|充作?|係|是|為))?$/;
const RENT_AMENDMENT = /(?:月租金|月租|每月(?:房租|租金))[^,]{0,22}(?:改(?:為|收)|調(?:整|降|低|高|漲)|變更)|(?:改約|修約)[^,]{0,18}(?:租金|月租)/;

/** Public red requires an isolated declaration, never sums or refund/revision inference. */
function needsDepositReview(sentences: string[], subject: Subject, find: FindNumbers, candidate: RiskFinding | null): boolean {
  if (subject === "other") return false;
  const mentions = sentences.map((sentence) => [...sentence.matchAll(DEPOSIT)]);
  const pledges = sentences.map((sentence) => [...sentence.matchAll(PLEDGE_AND_PAY)]);
  if (!mentions.some((items) => items.length) && !pledges.some((items) => items.length)) return false;
  const direct: StatedDeposit[] = [];
  const simple = (h: NumberHit, tail: string): StatedDeposit => {
    const month = MONTHS.exec(tail);
    return month ? { months: h.value + (month[1] || month[2] ? 0.5 : 0) } : { amount: h.value };
  };
  const complex = sentences.some((sentence, i) => {
    const hits = mentions[i];
    if (RENT_AMENDMENT.test(sentence)) return true;
    const followsDeposit = i > 0 && (mentions[i - 1].length > 0 || pledges[i - 1].length > 0);
    // A nearby continuation with no independently named charge is not safe evidence for red.
    if (!hits.length) {
      for (const p of pledges[i]) direct.push({ months: find(sentence.slice(p.index + 1, p.index + 3))[0]?.value });
      return (followsDeposit || pledges[i].length > 0) && !OWN_FINANCIAL_TOPIC.test(sentence)
        && !OTHER_REFUND.test(sentence) && DEPOSIT_CHANGES.test(sentence);
    }
    for (const p of pledges[i]) direct.push({ months: find(sentence.slice(p.index + 1, p.index + 3))[0]?.value });
    return hits.some((m, k) => {
      const start = m.index;
      const end = start + m[0].length;
      const portion = sentence.slice(end, hits[k + 1]?.index);
      const [first, ...rest] = portion.split(",");
      const lead = sentence.slice(Math.max(0, start - 45), start).split(",").pop() ?? "";
      const relevant = [first, ...rest].filter((part) => !OTHER_REFUND.test(part) && !OWN_FINANCIAL_TOPIC.test(part)).join(",");
      const afterNumber = find(first)[0];
      const beforeNumber = find(lead).at(-1);
      if (afterNumber && SINGLE_DEPOSIT_PREFIX.test(first.slice(0, afterNumber.start)) && SINGLE_DEPOSIT_SUFFIX.test(first.slice(afterNumber.end))) {
        direct.push(simple(afterNumber, first.slice(afterNumber.end)));
      } else if (beforeNumber && BEFORE_DEPOSIT_SUFFIX.test(lead.slice(beforeNumber.end)) && (isNtMoney(lead, beforeNumber)
        || MONTHS.test(lead.slice(beforeNumber.end)) || /[萬千百]$/.test(lead.slice(0, beforeNumber.end)))) {
        direct.push(simple(beforeNumber, lead.slice(beforeNumber.end)));
      }
      return DEPOSIT_CHANGES.test(relevant) || DEPOSIT_CHANGES.test(lead);
    });
  });
  if (complex || direct.length > 1) return true;
  if (!candidate) return false;
  if (direct.length !== 1) return true;
  const rent = direct[0].amount ? findMonthlyRent(sentences, find) : null;
  const fromOneAmount = direct[0].months ?? (rent ? (direct[0].amount ?? 0) / rent : 0);
  return fromOneAmount <= 2 || depositFinding(subject, fromOneAmount)?.params?.months !== candidate.params?.months;
}

interface LeaseEvidence {
  deposit: RiskFinding | null;
  inspectDeposit: boolean;
  bans: RiskFinding[];
  uncertainBans: Set<string>;
  entry: RiskFinding | null;
  inspectEntry: boolean;
}

const noLeaseEvidence = (): LeaseEvidence => ({ deposit: null, inspectDeposit: false, bans: [], uncertainBans: new Set(), entry: null, inspectEntry: false });

/** 文句分析結果，不直接顯示給使用者；押金候選數字仍要經快檢的確定性關卡。 */
export function collectLeaseEvidence(raw: string, findRaw: FindNumbers): LeaseEvidence {
  const text = canonicalWords(landlordFirst(keepTicked(joinWrapped(raw))));
  const find = colloquial(findRaw);
  // 只貼一條「乙方不得將戶籍遷入」時當作租約；整段寫明是別種契約就不是。
  if (!/租|房東|房客|押金/.test(text) && (!/戶籍/.test(text) || /契約|合約|協議|員工|勞工/.test(text))) return noLeaseEvidence();
  // 「員工不得將戶籍遷入公司登記地址」：勞動契約就算提到租屋補助，也不是租約。
  if (/勞動契約|聘僱|僱傭|僱用|受僱|員工|勞工/.test(text) && !/承租|出租|房東|房客|租賃|租約/.test(text)) return noLeaseEvidence();
  // 房屋買賣「買方於交屋前不得遷入戶籍」不是租約。
  // 「房屋租約」裡寫「甲方出售房屋時,買方應承受本租約」還是租約；買賣契約提到原有租約則不是。
  const opening = text.split(/[。;\n]/, 1)[0];
  const sale = /買賣(?:契約|合約)/.test(opening) || (/買方|賣方|買受人|出賣人/.test(text) && !/(?:房屋|住宅|套房|雅房|公寓|本)租約|月租金|押金/.test(text));
  if (sale && !/承租|出租人|房東|房客|租賃(?:契約|合約)/.test(text)) return noLeaseEvidence();
  // 貼上的合約常在逗號後換行，那還是同一句。
  const joined = carryHeading(text)
    // 「租約終止前及終止後均不得」：租期內也算，換成其他規則認得的寫法。
    .replace(/(?:終止|屆滿|期滿|到期|解除|結束)之?前(?:(?:或|及|與|和|暨|、|以及)[^,。;\n前]{0,4}?(?:終止|屆滿|期滿|到期|解除|結束)?之?)?後/g, "租賃期間及終止後")
    .replace(/([,、])\s*[\r\n]+\s*/g, "$1")
    .replace(/(押金|保證金)[:：][\r\n]+(?=相當於|等於|約定為)/g, "$1")
    // 表格貼上時，標題和數字常分成兩行：「押金：／60000元」「每月租金／15000元」
    .replace(/(押金|保證金|月租|租金)[ \t]*(?:[:：][ \t]*[\r\n]+[ \t]*(?=(?:新[臺台]幣|NT\$|\$)?[ \t]*[\d,一二兩三四五六七八九十百千萬零壹貳參叁肆伍陸柒捌玖拾佰仟]+[ \t]*(?:元|圓|個))|[\r\n]+[ \t]*(?=(?:新[臺台]幣|NT\$|\$)?[ \t]*[\d,一二兩三四五六七八九十百千萬零壹貳參叁肆伍陸柒捌玖拾佰仟]+[ \t]*[元圓]))/g, "$1")
    .replace(/禁止事項[:：][\r\n]+(?!禁止)(?:[(（][一二三四五六七八九十\d]+[)）])?/g, "禁止")
    .replace(/(?:來巡房|來看房)(?=[^。;\n]{0,16}?(?:不必|不用|無須|先進去|回頭))/g, "進屋看房")
    .replace(/先進去,回頭再跟([^,。;\n]{1,8})說/g, "先進屋,進屋後再告知$1");
  const sentences = joined.split(/[。;!?\r\n]+/);
  const entrySentences = joined.replace(ENTRY_OPTIONAL_JOIN, ",").replace(STILL_ENTRY, ",").replace(NEXT_ENTRY, ",").replace(PREV_ENTRY, "$1,").split(/[。;!?\r\n]+/);
  const subject = subjectOf(text);
  // 店面、辦公室、土地、車位、設備：不適用住宅的公告，也不能直接說押金違法。
  const deposit = /租|押金/.test(text) ? checkDeposit(sentences, subject, find) : null;
  return {
    deposit,
    inspectDeposit: needsDepositReview(sentences, subject, find, deposit),
    ...(subject === "other" ? { bans: [], uncertainBans: new Set<string>() } : checkBans(sentences.map(canonicalBan), PARTIES, find)),
    entry: checkEntry(entrySentences, PARTIES),
    inspectEntry: needsEntryConsentReview(entrySentences),
  };
}

export function checkLeaseText(raw: string, findRaw: FindNumbers): RiskFinding[] {
  const evidence = collectLeaseEvidence(raw, findRaw);
  const findings = [
    evidence.inspectDeposit ? { ...DEPOSIT_REVIEW } : evidence.deposit,
    ...evidence.bans.filter((f) => !evidence.uncertainBans.has(f.id)),
    evidence.inspectEntry ? null : evidence.entry,
    evidence.uncertainBans.size || evidence.inspectEntry ? { ...CONSENT_REVIEW } : null,
  ].filter((f): f is RiskFinding => f !== null);
  return findings.filter((f, i) => findings.findIndex((other) => other.id === f.id) === i);
}
