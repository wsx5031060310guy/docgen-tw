// 勞動契約裡五種常見的違規寫法。只看得出是勞動契約時才判斷，接案、委任、承攬不適用。
// 各類共用勞雇稱呼與分句排除；條件、救濟與禁止雇主違法的寫法須另行辨識。
// 傳入的 text 已由 risk-rules-text.ts 的 normalize() 轉成半形、去掉空白。

import type { RiskFinding } from "./risk-rules";
import { suggestTemplate } from "./template-suggest";
import { joinWrapped } from "./wrapped-lines";

type FindNumbers = (s: string) => { value: number; start: number; end: number }[];

const WORKER = "(?:你|妳|乙方|勞工|員工|受[僱雇][人者]|同仁|職員|作業員|人員|工讀生|師傅|廚師|學徒|店員|老師|教師|導師|助理|管理員|技師|司機|清潔員|外場|內場|新進人員|計時人員)";
const EMPLOYER = "(?:甲方|雇主|公司|本公司|本店|店家|餐廳|工廠|補習班|事務所|診所|機構|店長|主管|領班|人資|老闆|本班|本單位|本企業|資方)";
// 否定詞只列在這裡，各規則共用，免得「無須」認得、「不必」不認得。
const BANNED = "(?:絕不(?:得)?|不得|不可以?|不能|不會|不應|不准|不許|禁止|嚴禁|切勿|請勿)";
const NO_NEED = "(?:無須|無需|毋須|毋需|無庸|毋庸|不必|不用|不須|不需要?|免)";
const COUNT = "[\\d一二兩三四五六七八九十半]{1,3}";
const LOOK_AROUND = 80; // 每個命中只往前後看這麼遠，五萬字也不會變慢

// ----- 是不是勞動契約 -----
// 內文寫明雙方不是僱傭關係，又沒有勞動契約的標題，就不當成勞動契約。
// 只認「關係」的聲明：「無員工宿舍」「無勞雇糾紛」不算；前雇主、離職後、試用期的說法也不算。
const NOT_EMPLOYMENT = new RegExp(
  `(?:^|(?<![後時間]),|[。;:\\n])(?:(?!前(?:雇主|公司|任|東家)|原(?:雇主|公司)|其他|第三|他人|客戶|顧客|客人|廠商|供應商|業主|訪客|派遣|承攬商|後|終止|離職|試用|實習)[^,。;:\\n]){0,20}?` +
  `(?:(?:(?<!除)非屬?|不是|不(?:成立|具有?|具備|屬於?|構成|發生|產生|存在|因[^,。;:\\n]{0,6}(?:成立|構成|發生|產生))|無)(?:任何)?(?:[僱雇]傭(?!歧視)|勞[僱雇資]?(?:動)?(?:契約|關係))|` +
  `(?:本契約|本合約|本約|雙方)[^,。;:\\n]{0,6}(?:為|屬|係|是)(?:獨立)?(?:承攬|委任|合作|居間)|` +
  `乙方[^,。;:\\n]{0,3}(?:非|不是)(?:屬)?(?:${EMPLOYER}[之的]?)?(?:員工|勞工|受[僱雇]人)|(?<=[,。;:\\n]|本契約|本合約|本約|雙方)[故並且亦均]?不適用(?:勞動基準法|勞基法)(?!第))`,
);

function isEmployment(text: string): boolean {
  const suggestion = suggestTemplate(text);
  if (suggestion?.templateId !== "employ") return false;
  return suggestion.reasonMatches.some((r) => r.startsWith("標題")) || !NOT_EMPLOYMENT.test(text);
}

// ----- 共用排除 -----
// 「甲方不得…」「不得要求／約定／因…」禁止的是雇主；「乙方不得請求加班費」不算。
const EMPLOYER_BANNED = new RegExp(
  `(?<!對|向|給|予)${EMPLOYER}(?!職|級|人員)[^,]{0,8}${BANNED}(?:[^,]{0,8}(?:要求|強迫|安排|指示|令))?|` +
  `${BANNED}(?:${EMPLOYER})[^,]{0,8}(?:要求|強迫|安排|指示|令)|` +
  `(?<!${WORKER})(?:${BANNED}|不)(?:僅|只)?(?:因|以(?!外)|要求|約定|強迫|規定|使|令|迫使)|` +
  `(?:${BANNED}|${NO_NEED}|不)(?:被|遭|受)(?!僱)`, // 「乙方不得被要求放棄」
);
const EMPLOYER_NONPAY = new RegExp(`${EMPLOYER}[^,乙勞員受]{0,8}不會(?:另|再)?(?:[為替幫](?:${WORKER})?)?(?:給|發|付|投保|加保|保)`);
const WORKER_BANNED_AFTER_COMMA = new RegExp(`${WORKER}[^,]{0,20},$`);
const STARTS_BANNED = new RegExp(`^${BANNED}`);
// 「甲方如未投保勞保，應賠償」講的是違約時怎麼辦。
const EMPLOYER_DEFAULT = new RegExp(`(?:如|若|倘)有?${EMPLOYER}(?:有?(?:未|不|拒|違|無故|短[付發給]|積欠|拖欠|遲延|剋扣)|有(?:前|上|下|該|此))|${EMPLOYER}(?:如|若|倘)有?(?:未|不|拒|違)`);
// 「不得拒絕放棄」「無權拒絕」是逼勞工接受，不算拒絕
const REFUSE = `(?<!(?:${BANNED}|無權)[^,]{0,6})拒絕`;
// 「乙方不同意懷孕即離職」：勞工明白拒絕；「不得拒絕」不算。
const REJECTED = new RegExp(`${WORKER}[^,]{0,4}(?:不(?:同意|接受|承諾|願意?)|${REFUSE}|反對)[^,]{0,10}$`);
// 「甲方不同意乙方放棄加班費」：公司明白拒絕，是保護勞工；「不得不同意」「並非不同意」不算。
// 中間只能隔著勞工與「自願、事先」這類修飾，「不同意乙方請假並放棄加班費」不算。只給加班費、勞保兩類用：「不同意乙方結婚，違者離職」還是違規。
const WAIVER_REFUSED = new RegExp(
  `(?<!(?:${BANNED}|無權|並非|不是|沒有)[^,]{0,6})(?:不(?:同意|接受|允許|容許|准許|認可|承認|願意?)|拒絕|反對)(?:由|讓|使)?(?:(?:任何|所有|全體|各|該)?(?:${WORKER}|其)(?:本人)?)?` +
  `(?:預先|事先|事前|事後|自願|主動|任意|片面|自行|同意|提出|聲明|表示|(?:以|用)?(?:書面|口頭)){0,3}$`,
);
const waiverRefused = (text: string, start: number, end: number) =>
  WAIVER_REFUSED.test(text.slice(0, start)) && !/[並且而由]|同時|要求/.test(text.slice(start, end));
// 「放棄加班費及違法解僱之賠償」的「違法」說的是解僱，不是這一條。
// 「並不違法」「不受勞基法拘束」是在說條款有效，不是無效；「是否無效由法院認定」「縱使無效」也沒有說它無效。
const VOID = /(?<!(?:不|非|未|沒有?|無|是否|有無|若|如(?!有)|倘|縱|即使|即便|可能|恐|疑似?|除非|認為)[^,]{0,6})(?:無效(?![之的]?(?:解[僱雇]|終止|資遣|請求|主張|扣|調))|不生效|不具?效力|違法(?=$|[,者]|[而且並及、或]?(?:違約|無效|不生效)|之?約定|之?條款))|得拒絕(?=之|$)|視為未約定|不受(?:(?:其|此|該|本|前)[^,]{0,4})?拘束/;
const VOID_CLAUSE = new RegExp(`^(?:如有)?(?:(?:該|此|前|其|上述)[^,]{0,10}|${WORKER}|均|一律|概|應?屬|視為|依法|應?為){0,3}(?:${VOID.source})`);
const VOID_NEXT = new RegExp(`^(?:如有)?(?:該|此|前|上述)[^,]{0,8}(?:約定|規定|條款|情形)[^,]{0,6}(?:${VOID.source})`);
// 前面有另一個以勞工為主詞的分句時，更前面的「甲方不得…」就管不到這裡。
const NEW_SUBJECT = new RegExp(`,(?:且|並|但|惟|而|又)?${WORKER}`, "g");

const CARRIES_ON = /^(?:或|亦|也|及|並|且|而|即|要求|強迫|約定|使|令)/;
const UNFINISHED = new RegExp(`${BANNED}[^,]{0,4}(?:以|因|於|藉|基於)[^,]*$`);

// 「同意不加保勞保者,公司每月補貼一千元」是拿錢換勞工放棄，不是在講違約。
const isBoughtOut = (clause: string) => /補貼|補助|津貼|獎金|加給|另給|加薪|折現/.test(clause) && !/賠|罰|不得|不予|取消|喪失|扣/.test(clause);

interface Sentence { text: string; next: string }

function isExcluded({ text, next }: Sentence, start: number, end: number): boolean {
  let scope = text.slice(Math.max(0, start - LOOK_AROUND), start);
  const lastSubject = [...scope.matchAll(NEW_SUBJECT)].pop();
  if (lastSubject) scope = scope.slice(lastSubject.index);
  // 「甲方不得洩漏個資,試用期間不投保」：前一個分句的「不得」已經講完；「不得以任何理由,要求…」才接得下來。
  const comma = scope.lastIndexOf(",");
  if (comma >= 0 && !CARRIES_ON.test(scope.slice(comma + 1) + text.slice(start, end)) && !UNFINISHED.test(scope.slice(0, comma))) scope = scope.slice(comma + 1);
  const [rest, ...later] = text.slice(end, end + LOOK_AROUND).split(",");
  const consequence = later[0] ?? "";
  const beforeAndHit = scope + text.slice(start, end);
  const workerBanned = WORKER_BANNED_AFTER_COMMA.test(text.slice(Math.max(0, start - LOOK_AROUND), start)) && STARTS_BANNED.test(text.slice(start, end));
  return (EMPLOYER_BANNED.test(beforeAndHit) && !EMPLOYER_NONPAY.test(beforeAndHit) && !workerBanned && !/(?:並非|並無|沒有|非)[^,]{0,2}(?:不得|不能|不會|不應)/.test(beforeAndHit)) || REJECTED.test(scope) || EMPLOYER_DEFAULT.test(beforeAndHit) ||
    (/^(?:者|時|的話|之?情[形事]|致)/.test(rest) && !isBoughtOut(consequence) &&
      /(?:應受|予以?|將予|依法處以?)[^,]{0,8}(?:懲處|議處|處罰|罰鍰)|(?:仍|依然)[^,]{0,24}(?:依法|照付|給付|發給|支付|辦理|投保)/.test(consequence)) ||
    (rest === "" && new RegExp(`${EMPLOYER}[^,]{0,4}(?:仍|依然)[^,]{0,24}(?:照付|全額|給付|支付|發給)`).test(consequence)) ||
    VOID.test(rest) || later.slice(0, 2).some((clause) => VOID_CLAUSE.test(clause)) || VOID_NEXT.test(next);
}

// 「甲方不得有下列行為：1.… 2.…」「下列約定無效：(1)…」後面同一層的項目都是被禁止的寫法。
// 「下列條款不得修改：」「不得違反下列約定：」是要人照著做，後面列的不是被禁止的事。
const KEEPS_TERMS = new RegExp(`(?:${BANNED}|無權|不)[^,]{0,4}(?:修[改正訂]|變更|更[改動]|刪[除改]|撤[回銷]|取消|終止|解除|違反|違背|牴觸|拒絕|拒不|異議|爭執|反悔|否認|免除|排除|主張[^,]{0,6}無效|(?:不|未)(?:遵守|履行|配合|同意))|(?:並非|不是|不因[^,]{0,8}|未|非)[^,]{0,2}無效`);
const isListHead = (part: string) => {
  const head = part.slice(0, -1).split(":").pop() ?? "";
  return part.endsWith(":") && /不[得可能應准許]|禁止|嚴禁|無效/.test(head) && !KEEPS_TERMS.test(head);
};
const WORKER_LIST = new RegExp(`${WORKER}[^,:]{0,10}(?:不[得可能應准許]|禁止|嚴禁)|(?:禁止|嚴禁)${WORKER}`);
const markerOf = (s: string) =>
  s.match(/^(?:(\()?(?:(\d{1,2})|[一二三四五六七八九十]{1,3})[).、])/)?.slice(1).map(Boolean).join() ?? null;

function splitSentences(text: string): Sentence[] {
  // 行首的 \u0001 表示上一行已經寫完一句，這裡另起一段。
  const parts = text.replace(/:(?=\(?[\d一二三四五六七八九十]{1,3}[).、])/g, ":\n").replace(/([。;!?])[\r\n]+/g, "$1\u0001").split(/[。;!?\r\n]+/).filter((p) => p && p !== "\u0001");
  const kept: Sentence[] = [];
  let banned: string | null = null; // 被禁止清單的項目編號樣式；"" 表示還沒看到第一項
  parts.forEach((raw, i) => {
    const part = raw.replace("\u0001", "");
    const marker = markerOf(part);
    if (banned && marker === null && raw !== part) banned = null; // 清單後面另起一段的一般條文
    if (banned === "") banned = marker;
    else if (marker !== null && marker !== banned) banned = null;
    if (/^第[^,]{1,5}條/.test(part)) banned = null;
    if (isListHead(part) && !WORKER_LIST.test(part)) banned = "";
    else if (banned === null) kept.push({ text: part, next: (parts[i + 1] ?? "").replace("\u0001", "") });
  });
  return kept;
}

// 這些寫法是在加重，不是例外：拿掉再判斷，免得「是否離職」「違反」「預告」被當成排除條件。
const NOT_EXCEPTIONS: [RegExp, string][] = [
  // 「應無條件賠償」的「無」不是否定
  [/無條件地?/g, ""],
  [/(?:不論|無論|不問|不管)[^,。;\n]{0,16}(?:是否|有無|有沒有|與否)[^,。;\n]{0,16},/g, ""],
  [/(?:並?未|沒有?|並無)違反[^,。;\n]{0,16},/g, ""],
  [/(?:已|縱使?|雖|即使|即便)(?:依法|依規定|提前|提早|事先|事前|完成|先行|經)*預告(?:期間)?/g, ""],
  // 「不同意懷孕即離職者，不予錄用」等於強迫同意。
  [new RegExp(`(?:不(?:同意|接受|承諾|願意?)|拒絕)([^,。;\\n]{1,16})(?:者|時|的話),(?=${EMPLOYER}?[得應將即可]?(?:予以|逕行|立即)?(?:不予?(?:錄用|僱用|聘用)|不得任職|視為|視同|解僱|終止|資遣|開除))`, "g"), "$1,"],
];

// 命中的分句；前一個分句是它的條件（「未經核准者,」「違反預告規定,」）才一起看。其他分句講的是別件事，不能拿來排除。
const CONDITION = /[者時]$|的話$|^(?:如|若|倘|凡)(?![^,]{0,24}(?:已|曾)(?:辦理|申請))|(?:違反|未(?:依|按|於))[^,]{0,14}$|未經[^,]{0,8}(?:核准|同意|批准)[^,]{0,3}加班$|(?:未|沒有?|不)(?:超過|逾)[^,]{0,10}小時[^,]{0,3}$|小時[以之]內$|(?:薪資|工資|月薪|底薪)[^,]{0,18}含[^,]{0,18}(?:加班|延長工時)(?:費|工資)?$|加班[^,]{0,12}(?:補休|換取)[^,]{0,8}(?:處理|代替|換取|補休)$/;
const nearHit = (text: string, start: number, end: number) => {
  const [previous = "", own] = ["", ...text.slice(0, start).split(",")].slice(-2);
  return (CONDITION.test(previous) || new RegExp(`${WORKER}[^,]{0,8}(?:不|未|沒|無|毋)[^,]{0,5}加班$`).test(previous) ? `${previous},` : "") + own + text.slice(start, end) + text.slice(end).split(",")[0];
};
// 「如發現甲方不投保勞保,可向主管機關檢舉」「公司不給加班費,應補發差額」：講的是違規之後怎麼救濟。「不得申訴」「自行負責」不算。
const REMEDY = new RegExp(
  `(?<!(?:${BANNED}|無權|放棄|拋棄|不)[^,]{0,8})(?:檢舉|舉發|申訴|申請調解|(?:主管機關|勞工局|勞保局)(?![^,]{0,8}(?:核[備定准]|備查|登記|公告|規定|標準))|罰鍰|裁罰|求償|賠償(?:${WORKER}|其)|補(?:繳|給|發|付|足)[^,獎]{0,6}(?:加班費|差額|保險費|保費|工資|薪|$)|` +
  `(?:${EMPLOYER}|應|須)[^,乙勞員受]{0,4}負[^,]{0,4}(?:賠償|補償|補給付|違約|法律|民事|刑事|行政|違法|遲延|全部|一切|完全)[^,]{0,4}責任?|${WORKER}[^,不]{0,4}(?:得|可|有權)(?:(?:不經預告|立即|隨時|即|據此|依法|因此){0,2}終止|[^,不]{0,8}請求[^,]{0,6}(?:賠償|補償|給付|補[給發繳]|加班費|差額|工資|損害|投保|加保)))|(?:懲處|議處|處以罰鍰)`,
);
// 「申訴者應賠償甲方二萬元」「檢舉者扣薪」是報復，不是救濟。「申訴者得請求賠償」「經申訴應補發加班費」「甲方應賠償乙方」才是救濟。
const COMPLAINT = "(?:檢舉|舉發|舉報|申訴|投訴|申請調解|(?:主管機關|勞工局|勞保局)反[映應])";
const PAYS = "(?:賠償?|賠付|支付|給付|繳[納付交]?|付|補償|負擔)";
const RETALIATES = new RegExp(
  // 錢付給公司
  `${COMPLAINT}(?:(?!${EMPLOYER}[^,]{0,2}[應須需要])[^,不未無毋免]){0,16},?(?:(?!${EMPLOYER}|請求|主張|[得可])[^,不未無毋免]){0,12}${PAYS}(?:予|給|與)?${EMPLOYER}|` +
  // 沒寫付給誰，但付錢或受處分的是申訴的人
  `(?<!經[^,]{0,12})${COMPLAINT}(?:者|之人|的人)(?:,|一律|均|皆|即|將|並){0,3}(?:(?:應|須|需|要)(?:另|再|自行)?${PAYS}(?![^,]{0,10}(?:加班費|工資|差額|保險費|保費|${WORKER}|其))|` +
  `(?:${EMPLOYER})?(?:應|須|需|得|可|將|即|予以?|一律|逕行|立即|自動|視為|視同){0,3}(?:扣薪|扣減|減薪|降薪|解[僱雇]|開除|資遣|離職|辭退))`,
);
const retaliates = (text: string, start: number, end: number) =>
  RETALIATES.test(`${nearHit(text, start, end)},${text.slice(end).split(",").slice(1, 3).join(",")}`);
const nextClause = (text: string, end: number) => text.slice(end).split(",")[1] ?? "";

// 「自願放棄加班費,乙方得請求賠償」還是放棄；「如公司要求乙方放棄加班費,乙方得檢舉」才是講違規
const GIVES_UP = /放棄|拋棄|自願|同意/;
const FORCED = /如|若|倘|一旦|遇|發現|查獲|經查|要求|強迫|迫使|脅迫/;
const remedied = (text: string, start: number, end: number) =>
  (!GIVES_UP.test(nearHit(text, start, end)) || FORCED.test(nearHit(text, start, end))) &&
  !/(?:檢舉|申訴)[^,]{0,24}(?:違約|罰|懲|不得)/.test(nextClause(text, end)) && !retaliates(text, start, end) &&
  REMEDY.test(`${nearHit(text, start, end)},${nextClause(text, end)}`);

type Skip = (text: string, start: number, end: number) => boolean;
function findHits(sentences: Sentence[], patterns: RegExp[], skip: Skip = () => false): Sentence[] {
  return sentences.filter((s) => patterns.some((p) => [...s.text.matchAll(p)].some((m) => {
    const end = m.index + m[0].length;
    const from = Math.max(0, m.index - LOOK_AROUND);
    return !skip(s.text.slice(from, end + LOOK_AROUND), m.index - from, end - from) && !isExcluded(s, m.index, end);
  })));
}

// ----- 放棄加班費 -----
const OVERTIME_PAY = "(?:加班(?:費|工資|薪資|報酬)|延長(?:工時|工作時間)[之的]?(?:工資|薪資|報酬)|超時(?:工資|薪資|工作酬勞)|加點(?:工資|費)|超時津貼)";
const NOT_WAIVED = `(?<!(?:${BANNED}|${NO_NEED}|不|不曾|不同意|不願意?|未|無|沒有?|非|不視為|不代表|${REFUSE})(?:預先|事先|同意|自願|因此)?)`;
// 「加班費由乙方自願放棄」「勞保乙方同意放棄」：名稱寫在前面；「加班費禁止放棄」不算，「不得拒絕放棄」還是要放棄
const THEN_WAIVED = `(?:(?!禁止|嚴禁|切勿|請勿|免|拒絕|非)[^,不未無]){0,24}(?:(?:${BANNED}|無權)拒絕)?(?:放棄|拋棄)`;
// 「不提供加班費明細」講的是文件，不是不給錢
const NOT_PAY_ITSELF = "(?!以外|之外|問題|爭議|[^,]{0,3}(?:明細|單據|收據|證明|清冊|計算表|通知))";
// 「年終獎金不算加班費」是在講獎金的性質；「只給獎金,不計加班費」才是不給錢
const NOT_A_BONUS = "(?<!(?:^|,)[^,給領發]{0,6}(?:(?<!加班)費|獎金|津貼|補助|紅利)[^,]{0,3})";
const NO_PAYOUT = `不(?:另外?|再|予|會)?(?:行|予)?(?:核[發給]|撥[付給]|計[發給]|${NOT_A_BONUS}(?:計(?!入)|算)|發[給放]?|給付?|支?付)`;
const OVERTIME = [
  // 「不給休息日加班費」的「休」不是補休
  new RegExp(`(?<!${BANNED}|如|若|毫|非|不是|並無|無)(?:${NO_PAYOUT}|${NO_NEED}(?:另外?|再)?(?:行|予)?(?:核[發給]|撥[付給]|計[發給算]))(?:(?!放棄|拋棄)(?:休(?=[息假]日)|[^,補休重溢虛])){0,10}${OVERTIME_PAY}${NOT_PAY_ITSELF}`, "g"),
  new RegExp(`(?<!(?:應|須|需|已|依法)[^,]{0,12})${OVERTIME_PAY}(?:,(?:${EMPLOYER})?|(?:(?!${BANNED}|並非|沒有)[^,補休津獎含併依按如若未]){0,8})(?:一律|概|均|皆)?${NO_PAYOUT}(?=$|[,並且而僅只改])`, "g"),
  new RegExp(`(?<!${BANNED}[^,]{0,10})以[^,]{0,6}(?:獎金|津貼|紅包|嘉獎|表揚|記功|感謝狀|禮券|餐券)[^,]{0,6}(?:取代|代替|替代|抵充|折抵|充當)[^,]{0,8}${OVERTIME_PAY}${NOT_PAY_ITSELF}`, "g"),
  new RegExp(`(?:非不得|並非不能)[^,]{0,12}(?:要求|令|使)?[^,]{0,8}(?:無償|無薪)(?:加班|延長|配合)|(?:加班|延長工時)[^,]{0,12}(?:時數|工時)[^,]{0,10}(?:歸零|不計)|(?:超時|延長)[^,]{0,8}(?:工作|工時)[^,]{0,18}(?:費用|薪資|工資)[^,]{0,8}(?:自行吸收|自負)|(?:加班|延長工時)[^,]{0,16}(?:沒有不|並非不)(?:放棄|拋棄)[^,]{0,8}${OVERTIME_PAY}|(?:無償|無薪)[^,]{0,8}(?:配合|奉獻)[^,]{0,8}(?:加班|延長工時)`, "g"),
  new RegExp(`${NOT_WAIVED}(?:放棄|拋棄)[^,補休改]{0,12}${OVERTIME_PAY}|${OVERTIME_PAY}${THEN_WAIVED}`, "g"),
  new RegExp(
    // 「加班一律不另計薪」「加班均為無償」；後面接的若是交通費、津貼，講的就不是加班費。
    `(?:加班|延長工時)[^,休餐費津獎補]{0,12}(?:費|工資)?[^,休餐費津獎補]{0,6}(?:(?<!${BANNED})(?:不|無|概不)(?:另行?|再|予|另外|額外)?(?:計薪|支薪|給薪|付薪|計酬|計費|計算|給付|支付|發給|核[發給]${NOT_PAY_ITSELF}|發放|加給|給錢)(?!(?!加班)[^,]{0,6}[費津獎補])|無償|無薪)|` +
    `(?<!(?:${BANNED}|${NO_NEED}|${REFUSE})(?:要求|強迫|安排|使|令|從事|為|有)?(?:${WORKER})?)(?:無償|免費|無薪)加班|` +
    `(?<!${BANNED}|如|若|毫|非|不是|並無)(?:[無毋](?!(?:須|需要?|庸|待)[^,]{0,4}(?:申請|請求|主張|提出|登記|填|簽|報|放棄|拋棄))|沒有|${NO_NEED}(?:另外?|再)?(?:行|予)?(?:發給?|給付?|付|支付|支給)|不(?:另外?|再|予|會(?:另外?|再)?)?(?:行|予)?(?:發給?|發放|計給|核計|多算|給付?|付|支付|支給|提供|支領|請領|領取?|請求|申請|追討)|不[得可能應](?!被|遭|受)[^,重溢虛]{0,6}(?:請求|要求|主張|請領|領取|申請|追討)(?!${WORKER}))(?:(?!放棄|拋棄)[^,補休重溢虛]){0,6}${OVERTIME_PAY}${NOT_PAY_ITSELF}`, "g",
  ),
];
// 「不給加班費及補休」「不得申請補休」是連補休也沒有，不能當成改用補休。
const LEAVE_JOINED = /補休[及與和或、]|[及與和或、]補休/g;
const LEAVE_DENIED = /(?:不|無|沒有|放棄|拋棄|禁止)(?:(?!加班|改|以|而|但|僅|只|拒絕|強制|強迫)[^,]){0,8}補休|(?:不[得可能應]|無權)(?:要求|請求|主張|改以)[^,]{0,6}補休/g;
const withoutDeniedLeave = (s: Sentence): Sentence => ({ ...s, text: s.text.replace(LEAVE_JOINED, "").replace(LEAVE_DENIED, "") });
// 未經同意的加班、選擇補休、沒加班或薪資已含加班費，要看個案，不判斷。
const OVERTIME_UNCLEAR = /補休|(?:未|沒有?|不)(?:超過|逾)|小時[以之]內|(?:正常|法定|約定)(?:工時|工作時間)[以之]?內|(?:午休|休息時間|用餐時間)(?![^,]{0,4}(?:加班|工作))|(?:未|沒有?)[於在]?[^,]{0,6}(?:出勤|出車|到班)|(?:加班|延長|超時)[^,]{0,8}(?:未滿|不滿|未達|不足)|(?:未滿|不滿|未達|不足)[^,]{0,6}(?:小時|分鐘?|時數)|擅自|私自|自行(?:加班|延長|留)|非經|未[^,]{0,10}(?:同意|核准|申請|許可|批准|指派)|(?:無[須需庸]?|未|沒有?|不(?:需要?|用|必|須|會|得|再)?)加班(?!費|工資|薪資|報酬)(?![^,]{0,12},[^,]{0,12}加班(?!費|工資|薪資|報酬))|(?:薪資|工資|月薪|底薪)[^,]{0,18}(?<!不|未|沒有|不包|未包|沒有包|並未內)[已內包]?含[^,]{0,18}(?:加班|延長)/;

// ----- 不投保勞保 -----
const INSURANCE = "(?:勞工保險|勞保|勞、?健保|就業保險)";
const ENROLL = "(?:投保|加保|納保|申報|辦理|參加|加入|提供|保|加(?!班))";
// 「不辦理勞保退保」「不提供勞保投保證明」講的是退保或文件，不是不投保。
// 「不投保勞保並要求簽署切結證明」的證明是另外要簽的，不是投保的對象。
const NOT_PAPERWORK = "(?!(?:(?:(?![並且而]|同時)[^,]){0,4}(?:退保|停保|轉出|證明|紀錄|資料|明細|名冊)|理賠))";
const BY_SELF = `(?<!(?:${NO_NEED}|免除|得)${WORKER}?)自(?:行|己|費)(?:[至向到去][^,]{0,12})?`;
const SIGN_PAPER = "(?:要求|[請令命須應需由]|責成)[^,]{0,12}(?:簽|出具|立具|填|繳交|切結)[^,]{0,16}";
const PAPER_DEMAND = new RegExp(`(?:[並且而及]|同時)[^,]{0,6}${SIGN_PAPER}$|${SIGN_PAPER}(?=[並且而]|同時)`, "g");
const PAPER = "(?:證明|[紀記]錄|資料|明細|名冊|文件)";
const PAPER_ONLY = new RegExp(`(?:未|不)[^,]{0,8}(?:提供|發給|交付|出示|補發)[^,]{0,8}${INSURANCE}[^,]{0,6}${PAPER}`);
// 「不投保勞保並出具不投保證明」「…並請乙方提供身分證明」：連接詞後面是另一件事，只看命中的那一段有沒有文件。
const ANOTHER_ACTION = /[並且而]|同時|及(?=出具|開立|要求|[請命令須應由])/;
const samePart = (clause: string, start: number, end: number) =>
  (clause.slice(0, start).split(ANOTHER_ACTION).pop() ?? "") + clause.slice(start, end) + clause.slice(end).split(ANOTHER_ACTION)[0];
// 到職就要保；「延後到次月才申報」「滿三十日後始投保」是晚保。保費、給付、異動、退保的時程不算。
const LATER = `(?:次月|下個?月|隔月|翌月|${COUNT}(?:個月|[日天週周])[之以]?後)(?:[^,]{0,3}(?:才|始|再(?!次|度)|(?<![甲乙])方)|,(?:才|始))`;
const DELAYED = "(?:延後|延遲|遲延|推遲|順延|延[至到])";
const NOT_DELAYED = `(?<!(?:${BANNED}|未(?!滿)|不(?![滿足到])|無|避免|防止|致|復職|復工|回任)[^,]{0,6})`;
const OTHER_INSURANCE_MATTER = `(?:費|自付|給付|理賠|補助|年資|薪資|級距|異動|變更|調整|退保|停保|轉出|${PAPER})`;
const ENROLL_LATE = "(?:申報|投保|加保|納保|辦理|參加|加入)";
const NO_INSURANCE = [
  new RegExp(
    `${NOT_DELAYED}(?:${DELAYED}|${LATER})(?:(?!${OTHER_INSURANCE_MATTER})[^,]){0,14}${ENROLL_LATE}[^,費]{0,8}${INSURANCE}(?![^,]{0,6}${OTHER_INSURANCE_MATTER})|` +
    `${INSURANCE}(?:(?!${OTHER_INSURANCE_MATTER}|${BANNED}|[不未無])[^,]){0,14}(?:${DELAYED}|${LATER})(?:(?!${OTHER_INSURANCE_MATTER})[^,]){0,10}${ENROLL_LATE}(?!${OTHER_INSURANCE_MATTER})`, "g",
  ),
  new RegExp(`(?:概不|一律不|不再|不另|不會|未|免除)[^,]{0,12}(?:代為|替|幫|為|重複)?[^,]{0,8}${ENROLL}[^,]{0,6}${INSURANCE}|${EMPLOYER}[^,]{0,12}(?:未|不)[^,]{0,8}(?:替|幫|為)[^,]{0,4}${WORKER}[^,]{0,4}${ENROLL}[^,]{0,5}${INSURANCE}|${INSURANCE}[^,]{0,8}(?:資格|投保名冊)[^,]{0,12}(?:擱置|不列入|排除)|(?:不列入|排除)[^,]{0,10}${INSURANCE}[^,]{0,8}(?:名冊|資格)`, "g"),
  new RegExp(`${INSURANCE}(?:(?!${BANNED}|並非|不是)[^,]){0,10}(?:請|須|應)?${WORKER}[^,]{0,6}自行[^,]{0,12}(?:工會)?(?:投保|加保)|${WORKER}[^,]{0,20}自行(?:完成|辦妥)?[^,]{0,4}${INSURANCE}[^,]{0,6}(?:${ENROLL}|手續)`, "g"),
  new RegExp(`${WORKER}[^,]{0,20}自行(?:[至向到去][^,]{0,12})?${ENROLL}[^,]{0,5}${INSURANCE}|自行(?:[至向到去][^,]{0,12})?${ENROLL}[^,]{0,5}${INSURANCE}|(?:試用|考核)[^,]{0,8}期滿後?[^,]{0,8},?(?:始|才|方|再)[^,]{0,8}${ENROLL}[^,]{0,5}${INSURANCE}|${INSURANCE}[^,]{0,5}(?:無|沒有|不具)[^,]{0,4}(?:資格|權利)|(?:無|沒有|不具)[^,]{0,2}${INSURANCE}[^,]{0,3}(?:資格|保障)`, "g"),
  new RegExp(
    `(?<!${BANNED}|依法|非|不是|[並無權]無|無權|不因[^,]{0,8})(?:不(?:予|另|再|會|替|幫|為|給|負責|協助|主動)?|${NO_NEED}|暫緩)(?:為|替|幫)?(?:${WORKER}|其)?${ENROLL}[^,費]{0,6}${INSURANCE}${NOT_PAPERWORK}|` +
    `${NOT_WAIVED}(?:放棄|拋棄)[^,費]{0,6}${INSURANCE}|${INSURANCE}(?!費|自付)${THEN_WAIVED}|` +
    `(?<![如若倘]有?)${EMPLOYER}[^,乙勞員受]{0,2}不負責(?:${WORKER}|其)?[之的]?${INSURANCE}(?!費)|(?<![如若倘])(?:無|沒有|不享有?)${INSURANCE}(?![^,]{0,3}(?:費|自付|紀錄|問題|身分|資格))`, "g",
  ),
  new RegExp(
    `${INSURANCE}(?!費|自付)[^,費付額]{0,6}(?<!${BANNED})(?:(?:不|${NO_NEED}|暫緩)(?:予|另|再)?|(?:試用期滿|考核期滿|期滿|轉正|正式任用|正式錄用)[^,]{0,3}(?:始|才|方|再)(?:開始|予以?|[為替幫](?:其|${WORKER}))?)${ENROLL}|` +
    `${INSURANCE}(?!費|自付)(?:(?!${BANNED}|${NO_NEED}|[並而]?非|不是|不應)[^,費付額]){0,6}${BY_SELF}(?:${ENROLL}|負責|處理)|` +
    `(?:試用期滿|考核期滿|期滿|轉正|正式任用|正式錄用)[^,]{0,3}(?:始|才|方|再)[^,]{0,6}${ENROLL}[^,費]{0,4}${INSURANCE}|` +
    `${BY_SELF}${ENROLL}[^,費]{0,4}${INSURANCE}|${INSURANCE}[^,]{0,40},?(?:始|才|再|(?<![甲乙])方)[^,]{0,12}(?:辦理)?加保`, "g",
  ),
];

// 離職後、留職停薪期間停保是正常的；「離職須預告,試用期間不投保」不算。
const INSURANCE_ENDS = /(?<!(?:未|不|非|沒有?|無|預告|申請|提出)[^,]{0,3})(?:(?:離職|辭職|退職|退休|留職停薪|契約終止|終止契約)(?:生效)?(?:後|者|時|當日|之?日|期間|中|(?=,|即|不再|停止|始))|留職停薪)起?,?(?!惟|但|然而|且|並|復職|復工|回任)[^,]*$/;

// ----- 做不滿一定期間離職就要賠 -----
const LEAVE = "(?:離職|辭職|終止|求去|解約|離去|走人|(?:想|要|打算)(?:走|跑))";
const MONEY = `(?:${COUNT}個?月[^,]{0,4}(?:薪|工資)|元|違約金|損失|損害|甲方|公司|雇主)`;
const NO_OTHER_CAUSE = "(?:(?!毀損|損壞|遺失|洩|競業|歸還|公物)[^:]){0,24}?";
// 「未滿六個月提出辭呈,要繳行政訓練補償費」：付錢的是勞工，而且原因就是離職。
const QUIT = "(?:辭呈|(?<!申)請辭|離職|辭職)";
const SHORT_STAY = `(?:(?:未|不|沒)[^,]{0,3}(?:滿|到|達)${COUNT}個?學?[年月期日天]|${COUNT}個?[年月]內)`;
const LEAVES_EARLY = `${SHORT_STAY}[^,:不未無]{0,10}(?:,[^,:不未無]{0,4})?${QUIT}`;
const PAYS_FEE = `(?:(?<![不無毋免])(?:應|須|需|要)|${EMPLOYER}(?:得|可|將|有權)(?:要求|請求|命|令)(?:其|${WORKER}))[^,不未無]{0,4}(?:繳[納交回]?|支付|給付|賠[償付]?|付|返還|負擔)(?!${WORKER})(?:(?:新[臺台]幣)?[\\d一二兩三四五六七八九十百千萬]{1,8}元|[^,不未無溢]{0,8}(?:(?:訓練|培訓|補償|行政|招募|作業|手續|違約|賠償)[^,不未無]{0,6}[費金]|${EMPLOYER}[^,]{0,8}元))`;
const THEN_PAYS = `[^,不未無]{0,4},?(?:(?!${EMPLOYER}|毀損|損壞|遺失|洩|競業|歸還|公物|借|侵占|竊)[^,不未無]){0,8}${PAYS_FEE}`;
const RESIGNATION = [
  new RegExp(`(?:${LEAVES_EARLY}|${QUIT}[^,不未無]{0,4}${SHORT_STAY})${THEN_PAYS}|(?<!${EMPLOYER}[^,]{0,4})${PAYS_FEE}[^,]{0,8},?[^,]{0,8}${LEAVES_EARLY}`, "g"),
  new RegExp(`(?:做|待|任職|服務)[^,]{0,4}(?:不|未|沒)[^,]{0,3}(?:滿|到|達)[^,]{0,12}${LEAVE}[^。;]{0,65}(?:須|應|要|得)[^,]{0,5}(?:賠|付|繳)[^,]{0,12}(?:${EMPLOYER}|違約金|賠償金|元|塊|薪|工資)`, "g"),
  new RegExp(`(?:${WORKER}[^,]{0,8})?(?:須|應|得|要|將)[^,]{0,6}(?:給付|賠償|賠付|賠|支付|繳納)[^,]{0,20}(?:${EMPLOYER}|違約金|賠償金|${COUNT}個?月[^,]{0,4}(?:薪|工資)|[一二兩三四五六七八九十\d]{1,4}萬?元)[^。;]{0,60}(?:未|不|沒)[^。;]{0,22}(?:滿|屆|達)[^。;]{0,18}${LEAVE}|(?:違約金|賠償金|罰款)[^,]{0,12}(?:賠|付|繳)[^。;]{0,45}(?:沒|未|不)[^。;]{0,12}滿[^。;]{0,18}${LEAVE}|(?:未|不|沒)[^,]{0,16}(?:滿|屆|達)[^,]{0,20}${LEAVE}[^。;]{0,55}(?:追償|賠付|賠足|要賠|得賠|須賠|支付)[^,]{0,24}(?:${EMPLOYER}|違約金|賠償金|元|塊|薪|工資)`, "g"),
  new RegExp(
    `(?:(?:未|不)滿[^:]{0,16}?${LEAVE}|(?:未達|未屆|不足|未做滿|未服務滿|[年月]內)[^:]{0,16}?${LEAVE}|(?:提前|提早|中途|[期屆]滿前)[^,]{0,6}${LEAVE}|服務年限|(?:應|須|需|至少|承諾|同意)[^,]{0,4}(?:服務|任職|工作)滿?${COUNT}個?[年月])` +
    `${NO_OTHER_CAUSE}(?:(?:賠償|賠付|追償|賠(?!償)|罰|扣)(?!${WORKER})[^,]{0,14}?${MONEY}|(?:付|繳|給予?)(?!${WORKER})[^,]{0,16}違約金|(?:給?付|給)給?予?${EMPLOYER}[^,]{0,8}(?:${COUNT}個?月[^,]{0,4}(?:薪|工資)|元)|(?:支付|給付)(?!${WORKER})[^,]{0,14}元[予給]${EMPLOYER}|(?<!${EMPLOYER}[^,]{0,6})(?:支付|給付)(?:相當於)?${COUNT}個?月[^,]{0,4}(?:薪|工資)(?![^,]{0,8}(?:獎金|[予給]${WORKER}))|(?:賠償|返還|負擔|償還|繳回)[^,]{0,10}(?:訓練|培訓)費)`, "g",
  ),
];
// 要看得出是公司給乙方的培訓；「工作內容包括訓練新人」是乙方的工作，不算。
const COURSE = "(?:培訓|訓練|受訓|進修|研習)";
const DENIED_BENEFIT = new RegExp(`(?:未|無|沒有|不)(?:曾|有|會|另|再)?(?:提供|給予?|安排|支付|辦理|發給|給付)?[^,及與或、]{0,8}(?:${COURSE}|補償|津貼|簽約金|留任獎金)(?:[及與或、][^,及與或、]{0,8}(?:${COURSE}|補償|津貼|簽約金|留任獎金)){0,4}`, "g");
const TRAINING = new RegExp(`${EMPLOYER}[^,乙勞員受]{0,10}(?:提供|安排|支付|負擔|出資|給予|派|送|補助|投入|辦理|舉辦)[^,]{0,16}${COURSE}|(?:接受|參加|完成|參與|經過|受過?|給予?|提供|安排|派)(?!${EMPLOYER}指派)[^,]{0,12}${COURSE}(?!新|其他|他人|下屬|部屬|客戶|學員|同仁|後進)|受訓|${COURSE}[^,]{0,4}(?:費|成本|補助|期間|期滿|合約|協議|證書|結束|後)|簽約金|留任獎金|(?<!(?:賠償|給付|支付|給予|付)(?:予|給)?${EMPLOYER}[^,]{0,4})合理補償|(?:領取|受領|領有|取得|收受)[^,災]{0,10}補償|補償金?[^,]{0,8}由${EMPLOYER}|${EMPLOYER}[^,乙勞員受]{0,8}(?:提供|給付?|支付|發給)[^,災]{0,12}補償`);
// 沒提供、乙方自費或自己的工作、職災補償，都不是公司給的培訓或補償。
const NO_TRAINING = new RegExp(
  `${DENIED_BENEFIT.source}|(?<!${EMPLOYER}[^,]{0,10})${WORKER}[^,]{0,6}(?:負責|工作|職務|自費|自行|自付|自己|擔任|協助|提供)[^,]{0,20}|` +
  `[^,]{0,12}由${WORKER}[^,]{0,4}(?:負擔|支付|付)|[^,]{0,10}職(?:業災害|災)[^,]{0,10}`, "g",
);
// 「應賠償甲方訓練費」只是要錢的名目，不能證明公司辦過培訓；「返還甲方支付之訓練費」才看得出公司出過錢。
const COURSE_FEE = `${COURSE}[^,]{0,4}(?:費用?|成本|補償金?)`;
const EMPLOYER_SPENT = `${EMPLOYER}[^,乙勞員受]{0,6}(?:[為替幫](?:${WORKER}|其)[^,]{0,4})?(?:支付|支出|負擔|出資|代墊|墊付|代付|先付|投入|花費|提供|安排|補助)`;
const DEMANDED_FEE = new RegExp(
  `(?:賠償?|賠付|返還|償還|退還|歸還|補繳|繳[納交回付]?|追償|扣[除抵]|(?:支付|給付|負擔|補償|付)[予給]?(?=${EMPLOYER})|(?<!${EMPLOYER}[^,]{0,10})(?:應|須|需|要)(?:支付|給付|負擔|付))(?:(?!${EMPLOYER_SPENT})[^,]){0,12}?${COURSE_FEE}|` +
  `(?<!${EMPLOYER_SPENT}[^,]{0,8})${COURSE_FEE}[^,]{0,14}(?:賠償|賠付|返還|償還|退還|繳[納交回付])`, "g",
);
const showsTraining = (t: string) => TRAINING.test(t.replace(NO_TRAINING, "").replace(DEMANDED_FEE, ""));

// 甲方提前終止、錢付給乙方的，是保護勞工的約定。
const PAID_BY_EMPLOYER = new RegExp(`${EMPLOYER}[^,乙勞員受]{0,10}(?:提前|提早|中途|[期屆]滿)$`);
// 「甲方於乙方服務未滿一年時終止契約,應賠償三個月薪資」：終止的是公司，賠的也是公司
const EMPLOYER_ENDS = new RegExp(`(?<!向|對)${EMPLOYER}(?:[^,乙勞員受]{0,4}(?:於|在|對)[^,]{0,20}?(?:時|前|內|期間|者))?[^,乙勞員受賠罰]{0,10}(?:終止|解[僱雇]|資遣|辭退|開除)`);
const WORKER_PAYS = new RegExp(`${WORKER}|(?:賠償|給付|支付|付|返還|予|給)${EMPLOYER}`);
const endedByEmployer = (t: string) => {
  const m = t.match(EMPLOYER_ENDS);
  return m !== null && !WORKER_PAYS.test(t.slice(m.index! + m[0].length));
};
const PAID_TO_WORKER = new RegExp(`^[^,]{0,12}(?<!已[^,]{0,6})[予給與]${WORKER}`); // 「賠償已發給乙方之獎金」是乙方要賠
// 「此項約定未提供培訓或補償」：這一條自己說沒有，別條的培訓就幫不上
const DENIES_TRAINING = new RegExp(DENIED_BENEFIT.source);
// 「應提前預告並賠償」是兩件事，不算；要看得出是沒預告、預告不足，或賠的就是預告期間工資。
const NOTICE_BREACH = /(?:(?<!有)[未沒無]|違反|違背|怠於|疏於|不)(?![需用必須庸論問管得因以可會])[^,滿達屆離辭應須]{0,8}預告|(?:未|不)[滿達足][^,]{0,2}預告期|預告(?:期間?|日數|天數|時間|通知)?[仍尚]?(?:不足|不滿|不符|未[滿達屆到足]|短少|[之的]?(?:工資|薪資))|預告[^賠付]{0,10}(?:否則|違者|違反|未[遵依照按辦為])/;
const OTHER_BREACH = new RegExp(`${NOTICE_BREACH.source}|${/(?:因|由於)[^,]{0,12}(?:毀損|損壞|公物|財物)|廠商|借款|還款|貸款|違反[^,]{0,8}(?:保密|競業)|(?:保密|競業)[^,]{0,8}(?:違反|未)|洩|資遣(?!費)/.source}`);
// 下一句才寫賠償時，只要那一句另有原因（弄壞東西、欠款、過失…），就不是因為離職而賠。
const OTHER_CAUSE = /毀損|損壞|撞|打破|遺失|竊|侵占|挪用|借|欠|競業|保密|機密|外流|過失|故意|因(?!此|而|提[前早]|其?(?:離職|違約|解約)|違反(?:前|本|上|服務)|未[滿達屆])/;
const OWN_REASON = new RegExp(`^(?:違約方|${WORKER})([^,]{0,40}?)(?:應|須|需|要|將)`);
const ABOUT_LEAVING = /離職|辭|終止|解約|違約|違反|服務|任職|滿|期|提[前早]|依|同意|另|除/;
const paysForOther = (t: string) => {
  const paid = t.search(/賠付|賠償|給付|支付/);
  const clause = t.slice(0, paid) + t.slice(paid).split(",")[0];
  // 「乙方騷擾同事應賠償」：主詞和「應」之間寫了別的事
  const reason = t.slice(0, paid).split(",").pop()?.match(OWN_REASON)?.[1] ?? "";
  return OTHER_BREACH.test(clause) || OTHER_CAUSE.test(clause) || (reason.length > 2 && !ABOUT_LEAVING.test(reason));
};
const NEGATED_PAYMENT = new RegExp(`(?<!並非|不是|並不是|非)(?:${BANNED}|${NO_NEED})[^,]{0,3}(?:賠償|賠付|賠|支付|給付|付|繳納|扣)`);

// ----- 懷孕、結婚就要離職 -----
// 「應於離職時辦理交接」「離職時之交接」的離職只是時間點，不是叫人走；「應於月底離職」才是。
const NOT_JUST_WHEN = "(?!前|後|證明|日|(?<=[於在俟待](?:(?!應|須|需)[^,]){0,16})(?:生效)?之?(?:時|際|日|當[日天下])|時[之的])";
const LEAVE_JOB = "(?:走人|(?:提出|遞[交出送]?|提交?|交)辭呈|(?<!申)請辭|離職|辭職|去職|退職|解[僱雇]|資遣|辭退|開除|解約|(?:終止|解除)(?:與?(?:雙方|其|[甲乙]方)?[之的]?(?:間[之的]?)?(?:本|此|該)?(?:勞動|勞僱|勞雇|僱傭|雇傭|聘僱|聘雇|僱用|雇用|聘用)?(?:契約|合約|關係|職務|聘約|僱用|雇用|聘用|任用|工作(?!安排|內容|地點|項目|輪班|排班|時段|值班))|(?=[,並且及或者]|$)))" + NOT_JUST_WHEN;
// 「終止夜間工作安排」「終止出差」是調整工作，不是叫人走；終止後面要是契約或沒寫別的事。
const PREGNANT = "(?:懷孕|有孕|懷有身孕|結婚|分娩|生育|有身孕|懷胎|受孕|婚配|婚嫁|產子)";
// 「應自願離職」是命令，不是真的自願；「離職應出於自願」「應由本人自願」才是。
const WILLING = "(?<!視為|視同|(?<![不無毋免未])(?:應|須|需)(?:(?!出於|基於|經|由|依|尊重|確認|是否)[^,]){0,8})自願";
const TRULY_WILLING = new RegExp(WILLING);
const PREGNANCY = [
  new RegExp(`${PREGNANT}[^。;]{0,50}(?:${EMPLOYER}[^,]{0,10}(?:得|可|有權|將|直接|逕予|片面)[^,]{0,20}|(?<![無毋不未免])(?:應|須|就|直接|照[^,]{0,6}規定)[^,]{0,15})${LEAVE_JOB}|${LEAVE_JOB}[^。;]{0,24}(?:如|若|倘|因|由於|凡|只要|一旦|發現|知悉|得知)[^,。;]{0,24}${PREGNANT}|${PREGNANT}[^。;]{0,30}(?:非不|沒有不)[^,]{0,8}(?:會|得|能)[^,]{0,12}${LEAVE_JOB}`, "g"),
  new RegExp(`${WORKER}[^,]{0,24}${BANNED}[^,]{0,8}${PREGNANT}[^,]{0,24},[^,]{0,28}${LEAVE_JOB}|${PREGNANT}[^,]{0,12},[^,]{0,32},?[^,]{0,14}(?:應|須|需)[^,]{0,12}${LEAVE_JOB}`, "g"),
  new RegExp(
    `${PREGNANT}(?:(?!${BANNED}|${NO_NEED}|仍|復職|留職|預告|申請|法定|勞動基準法|勞基法|違(?!者))[^:]){0,20}?(?:(?<![不無毋免未非])(?:應|須|需|即|視為|視同|(?<!${EMPLOYER})同意|(?<!自)願(?!意)|否則|自動)[^,不未避免禁依]{0,16}|${EMPLOYER}(?:得|可|有權|將)[^,不]{0,8})${LEAVE_JOB}`, "g",
  ),
  new RegExp(`(?<![不無毋免未非]|${EMPLOYER}[^,乙勞員受]{0,4})(?:應|須|同意|承諾|保證|願)[^,不]{0,8}${PREGNANT}[^,不]{0,6}${LEAVE_JOB}`, "g"),
];

// 「懷孕時享有產假,乙方竊取公司財物時甲方得解僱」：解僱另有原因，懷孕那段只是在講假別。
const OWN_CONDITION = "((?:(?![應得可將須]|需(?![要求]))[^,]){2,24}?)";
const CONDITIONS = [
  new RegExp(`^${OWN_CONDITION}(?:時|者|的話|之?情[形事])`),
  new RegExp(`(?:如|若|倘|一旦|因(?![此而]))${OWN_CONDITION}(?:時|者|的話|$|(?=${EMPLOYER}))`),
  new RegExp(`於${WORKER}${OWN_CONDITION}時`),
];
// 條件其實還是在講懷孕結婚、請產假、體力，或不肯照懷孕條款做的，不算另有原因。
const SAME_MATTER = /孕|(?<![財資生])產(?![能線品])|婚|育|胎|分娩|違反?$|有違|前[述開項]|上[述開]|此|該|離職|離去|同意|拒|接受|配合|不從|告知|通知|報備|隱瞞|發現|查|屬實|請假|休假|勝任|體力|影響|無法|不能|健康|身體|滿|個月|必要|隨$|同$|屆$|即$/;
const MISCONDUCT = /竊|偷|侵占|挪用|曠[職工]|暴力|毆打|騷擾|洩[漏露密]|偽造|舞弊|貪污|收賄|毀損|酒駕|重大過失|情節重大|違反(?:工作規則|法令|保密|競業)/;
const HAS_OWN_RULE = /[產婚陪]假|產檢|育嬰|哺乳|[請給]假|享|保障|(?<!不)得|可|依法|依勞|給予|調整|減輕|應(?:通知|告知|報備)|申請/;
const PREGNANT_ALL = new RegExp(PREGNANT, "g");
const LEAVE_JOB_ALL = new RegExp(LEAVE_JOB, "g");
const separateCause = (t: string, start: number, end: number) => {
  const leaves = [...t.matchAll(LEAVE_JOB_ALL)].filter((m) => m.index >= start && m.index < end);
  return leaves.length > 0 && leaves.every((leave) => {
    const before = t.slice(start, leave.index);
    const cause = [...before.matchAll(PREGNANT_ALL)].pop();
    if (!cause) { // 「…得解僱乙方,如懷孕得請產假」
      const tail = t.slice(leave.index).split(new RegExp(PREGNANT))[1]?.split(",")[0] ?? "";
      return /^[^,不無]{0,8}(?:享|得請|可請|得申請|可申請|依法給|給予|給假)/.test(tail);
    }
    const between = before.slice(cause.index + cause[0].length);
    // 「懷孕或曠職時」「因懷孕曠職」「懷孕視同曠職」：懷孕就是原因
    if (/^[者時]?[、或及與和]/.test(between) || /因[^,]{0,4}$/.test(t.slice(0, start + cause.index)) || /視為|視同|論/.test(between)) return false;
    const [own, ...later] = between.split(",");
    return MISCONDUCT.test(between) || (HAS_OWN_RULE.test(own) && later.some((clause) => CONDITIONS.some((c) => {
      const reason = clause.match(c)?.[1];
      return reason !== undefined && !SAME_MATTER.test(reason);
    })));
  });
};

// 後果寫在下一句的寫法；「無須離職」「無權解僱」不算，「無須預告解僱」還是解僱。
const THEN_DISMISSED = new RegExp(`${EMPLOYER}[^,]{0,20}${LEAVE_JOB}`, "g");
const NO_DISMISSAL = new RegExp(`(?:無權|${NO_NEED}(?!經?預告))[^,]{0,6}${LEAVE_JOB}`);
const THEN_MUST_LEAVE = new RegExp(`(?:前述|前開|上述|該)(?:情形|事由|狀況)[^,]{0,24},?(?:乙方|勞工|員工)[^,]{0,24}(?<!不(?:當然|一定|必)?|[無毋免未非]|沒有?)(?:應|須|需|自動)[^,不未無毋免]{0,16}(?:離職|辭職)${NOT_JUST_WHEN}`, "g");

// ----- 遲到扣固定金額 -----
const LATE_CONTEXT = /遲到|晚到|逾時出勤|上班逾時|出勤時間後[^,]{0,10}(?:刷卡|到班)|開門營業後[^,]{0,8}抵達/;
const LATE_FINE = new RegExp(`(?:罰款|罰扣|扣罰|扣薪|扣除|扣抵|罰|繳交|科處|處以)[^,。;]{0,24}(?:新台幣)?${COUNT}(?:十|百|千|萬)?(?:元|圓|塊)|(?:新台幣)?${COUNT}(?:十|百|千|萬)?(?:元|圓|塊)[^,。;]{0,12}(?:罰款|罰金|扣薪|扣罰)`, "g");
// 照遲到時間扣、又不超過一般時薪的，不算固定罰款。
const fairRate = (before: string) => /每[逾滿]?[一1]?分鐘[^,]{0,8}$/.test(before) ? 5 : /每[逾滿]?[一1]?小時[^,]{0,8}$/.test(before) ? 300 : 0;
// 同一段寫了月薪，每分鐘就用月薪換算。
const allowedRate = (before: string, near: string, find: FindNumbers) => {
  const salary = find(near.match(/(?:月薪|每月薪資|月工資)[^,]{0,14}/)?.[0] ?? "")[0]?.value;
  return salary && /每[逾滿]?[一1]?分鐘[^,]{0,12}$/.test(before) ? salary / 30 / 8 / 60 : fairRate(before);
};

function lateFixedElsewhere(s: Sentence, find: FindNumbers): boolean {
  if (!LATE_CONTEXT.test(s.text) || /(?:廠商|承攬|外送合作)/.test(s.text) ||
    /(?:舊版|原列|過去|曾經)[^,]{0,40}(?:遲到|晚到)/.test(s.text) && /(?:廢除|取消|停止|刪除)/.test(s.next)) return false;
  return [...s.text.matchAll(LATE_FINE)].some((m) => {
    const before = s.text.slice(Math.max(0, m.index - LOOK_AROUND), m.index);
    const clauseStart = s.text.lastIndexOf(",", m.index - 1) + 1;
    const ownClause = s.text.slice(clauseStart, m.index + m[0].length);
    const following = s.text.slice(m.index + m[0].length, m.index + m[0].length + LOOK_AROUND);
    const previousClause = s.text.slice(Math.max(0, s.text.lastIndexOf(",", clauseStart - 2) + 1), clauseStart - 1);
    if (!LATE_CONTEXT.test(ownClause) &&
      !/(?:凡|無論|只要|係因|針對)[^,]{0,35}(?:遲到|晚到|逾時出勤|上班逾時)|^[^,]{0,2},[^,]{0,6}每次?(?:遲到|晚到)[^,]{0,6}(?:適用|照辦|比照|亦同)/.test(following) &&
      !(LATE_CONTEXT.test(previousClause) && (/^(?:每次|一律|即|仍|按次|須|將|應|[按依以]?每[逾滿]?[一1]?(?:分鐘|小時))/.test(ownClause) ||
        /[者時]$/.test(previousClause) && new RegExp(`^${EMPLOYER}[^,]{0,8}(?:得|可|應|將)[^,]{0,8}(?:扣|罰|科處)`).test(ownClause) ||
        /^(?:沒|未|不)繳[^,]{0,8}(?:罰金|罰款)[^,]{0,8}(?:是)?(?:不會|不可能|不得)/.test(ownClause + following))) &&
      !(/^(?:每次|一律)/.test(ownClause) && /(?:不管|無論)[^,]{0,8}(?:分鐘|時間)/.test(previousClause) && LATE_CONTEXT.test(s.text.slice(0, clauseStart)))) return false;
    if (/(?:私自|擅自)[^,]{0,30}(?:扣|罰)/.test(before + m[0]) &&
      new RegExp(`${WORKER}[^,]{0,14}(?:有權|得|可以?)[^,]{0,12}(?:拒絕|檢舉|申訴|通報)`).test(following)) return false;
    if (/(?:罰扣|扣罰|扣薪|扣減|扣除)[^,]{0,12}(?:全勤|獎金|津貼)|(?:自|從)[^,]{0,8}(?:全勤|獎金|津貼)[^,]{0,8}扣/.test(ownClause + "," + following) ||
      /(?:並非|不是|非|無權)[^,]{0,3}$/.test(before) ||
      /^(?:第[^,]{1,6}條)?(?:如|若|倘)[^,]{0,40}(?:遲到|晚到)/.test(s.text) && new RegExp(`${WORKER}[^,]{0,12}(?:得|可|有權)[^,]{0,8}(?:拒繳|拒絕繳納|不繳)`).test(following) ||
      /(?:全勤|獎金|津貼|紅利|考績|伙食|制服|租金|勞保費)[^,]{0,14}(?:扣|罰)|(?:扣|罰)[^,]{0,14}(?:全勤|獎金|津貼|紅利|考績|伙食|制服|租金|勞保費)/.test(ownClause) && !/定額|固定|罰款|罰金|扣罰|罰扣/.test(ownClause) ||
      /(?:不|無|毋|未|免|禁止|嚴禁|不可|不能|不應|不准|不許|無須|無需|毋須|毋需|無庸|毋庸|不必)[^,]{0,3}$/.test(before) && !/(?:哪有不|沒有不|並非不)[^,]{0,4}$/.test(before) ||
      /(?:僅|只)[^,]{0,12}(?:考績|紅利|獎金|津貼)[^,]{0,10}(?:減發|扣減)/.test(following) ||
      /(?:不得|嚴禁|禁止|絕不|不會)[^,]{0,12}(?:扣|罰|繳)/.test(before + m[0]) && !/(?:並非|沒有|哪有)[^,]{0,3}(?:不會|不罰|不扣)/.test(before + m[0]) ||
      /(?:僅|只)[^,]{0,10}(?:全勤|獎金|津貼)/.test(before) && !/罰款|罰金|扣薪|扣罰/.test(m[0])) return false;
    const amounts = find(m[0]).filter((n) => /^(?:元|圓|塊)/.test(m[0].slice(n.end)));
    if (amounts.length && amounts.every((n) => n.value <= allowedRate(before + m[0].slice(0, n.start), before + m[0] + following, find))) return false;
    return !isExcluded(s, m.index, m.index + m[0].length);
  });
}
const LATE = new RegExp(`(?:遲到|晚到|出勤時間後[^,:]{0,8}(?:刷卡|到班))[^,:]{0,24}(?:,(?:若|如|倘|除|並|且|每次|另|則|應|一律)[^,:]{0,24}){0,2},?(?<!(?:${BANNED}|${NO_NEED}|不是?|未|非)(?:予以?|另行?|再)?)(?:扣|罰|樂捐)`, "g");
// 「每遲到一次,不論原因,甲方一律扣薪五百元」：中間隔著公司或「不論…」
const EACH_LATE = new RegExp(`每次?(?:遲到|晚到)[^,:]{0,10}(?:,?(?:不論|無論|不管)[^,:扣罰]{0,12})?,?(?:${EMPLOYER})?(?:均|皆|即|都|一律|得|可|應|將|直接|逕行|逕){0,3}(?:從|自)?[^,:不未無免禁勿獎津]{0,4}(?:扣|罰|減(?=薪))`, "g");
const LATE_UNCLEAR = /獎金|津貼|比例|實際|時薪(?!制|人員|員工)|曠[職工]/;
// 「不按比例」「並取消全勤獎金」是固定扣款之外的話，不能當成按時間扣或只扣獎金。
const LATE_BESIDES = /(?:不|無)[按依以論][^,]{0,4}(?:比例|實際|時薪)|(?:不[發給付]|沒有|取消|沒收|無)(?:當月)?(?:全勤)?(?:獎金|津貼)?[並且及]|[並且及與和](?:不[發給付]|沒有|取消|沒收|無)?(?:當月)?(?:全勤|獎金|津貼)[^,\d]{0,3}(?=,|$)/g;

function deductsFixedAmount(s: Sentence, previous: string, find: FindNumbers): boolean {
  return [...s.text.matchAll(LATE), ...s.text.matchAll(EACH_LATE)].some((m) => {
    const end = m.index + m[0].length;
    const from = Math.max(0, m.index - LOOK_AROUND);
    const near = s.text.slice(from, end + LOOK_AROUND);
    // 「倘主管私自規定遲到罰款,員工有權拒絕」講的是違規；「遲到扣500元,乙方得申訴」還是要扣
    if ((/(?:私自|擅自)[^,]*$/.test(near.slice(0, m.index - from)) ||
      new RegExp(`(?:^|第[^,]{1,6}條)(?:如|若|倘)${EMPLOYER}[^,]{0,10}規定`).test(s.text)) &&
      new RegExp(`^(?:${WORKER})?[^,不無]*(?:有權|得|可以?)[^,不無]{0,12}(?:拒絕|拒繳|不繳|檢舉|申訴|通報)`).test(nextClause(near, end - from))) return false;
    if (/(?:舊版|原列|過去|曾經)[^,]{0,32}(?:遲到|晚到)/.test(s.text) && /(?:廢除|取消|停止|刪除)[^,]{0,12}(?:扣|罰)|(?:扣|罰)[^,]{0,12}(?:廢除|取消|停止|刪除)/.test(s.next)) return false;
    const after = s.text.slice(end, end + 24);
    const salaryDeduction = /(?:本薪|薪資|工資|罰款)/.test(m[0] + after.slice(0, 8));
    if (isExcluded(s, m.index, end) || (!salaryDeduction && LATE_UNCLEAR.test(nearHit(near, m.index - from, end - from).replace(LATE_BESIDES, ""))) || /[自從由於以][^,]{0,6}(?:全勤|獎金|津貼)/.test(nextClause(near, end - from)) || /(?:僅|只)[^,]{0,12}(?:考績|紅利|獎金|津貼)[^,]{0,8}(?:減發|扣減)/.test(nextClause(near, end - from))) return false;
    // 上一句在講全勤獎金，這句只寫「扣」又沒說扣什麼，可能只是扣獎金。寫明罰款、另外繳錢，或已經是另一條的，不是。
    const maybeBonus = (/扣$/.test(m[0]) || /^扣/.test(after)) && !/(?:另|再|並|外)[^,]{0,3}扣$/.test(m[0]) && !/(?:以?外|之外),/.test(s.text.slice(from, end));
    const bonusBefore = /全勤/.test(s.text.slice(from, m.index)) || (/全勤/.test(previous) && !/(?:不(?:另|再)?(?:設|發|給)|無|沒有|未設)[^,]{0,4}全勤/.test(previous) && !/^第[^,條]{1,6}條/.test(s.text));
    if (bonusBefore && maybeBonus && !/薪|工資|繳|另付|現金|自付/.test(s.text.slice(end, end + 40))) return false;
    return new RegExp(`^[^,]{0,4}${COUNT}[天日]之?[^,]{0,2}(?:薪|工資)`).test(after) ||
      find(after).some((n) => {
        const rate = allowedRate(s.text.slice(from, end) + after.slice(0, n.start), near, find);
        return n.value > rate && /^(?:元|圓|塊)/.test(after.slice(n.end)) && /^[^,]{0,10}$|^[^,]{0,4},每次[^,]{0,6}$/.test(after.slice(0, n.start));
      });
  });
}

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
const TRAINED: Partial<Copy> = {
  level: "yellow",
  detail: "契約有提到培訓或補償，最低服務年限才有可能有效，但還要看是否合理：培訓多久、花多少錢、補償多少、綁約多長。超過合理範圍的約定無效；不是勞工的錯而提前終止時，勞工也不用賠。",
  suggestion: "寫明培訓內容、費用或補償金額與服務期間，並讓賠償金額隨已服務的時間遞減；雇主不要先從薪水扣。",
};

// 英文說明。離職賠償的紅燈、黃燈共用一段，兩種情況都講到。
export const laborFindingEnglish: Record<string, { title: string; detail: string; suggestion: string }> = {
  "labor-overtime-waiver": { title: "Overtime pay is waived or not paid", detail: "Overtime must be paid at a higher rate: at least one-third extra for the first 2 hours on a workday and two-thirds extra for the next 2. A waiver in the contract falls below the legal minimum, so the employee can still claim the pay.", suggestion: "Delete the clause and state that overtime is paid under Labor Standards Act §24. Compensatory leave must be the employee's own choice after the overtime, with the employer's consent." },
  "labor-no-insurance": { title: "No labor insurance enrollment", detail: "Companies with five or more employees must enroll them in labor insurance, including during probation, even if an employee agrees otherwise. Companies with fewer than five are not required to provide labor insurance, but in general must still enroll employees in employment insurance. Employers that fail to enroll them face fines and must cover the employee's resulting losses.", suggestion: "State that the employer enrolls the employee in labor, employment, and national health insurance as required by law from the first day of work. A company with fewer than five employees should at least state employment insurance." },
  "labor-resignation-penalty": { title: "Penalty for leaving before a set period", detail: "A minimum service period is valid only if the employer paid for professional training or gives reasonable compensation; otherwise it is void. Even then, its length and amount must be reasonable. The employer may not withhold wages in advance as a penalty or damages.", suggestion: "Delete the penalty and require only the statutory notice. If there is real training or compensation, state its content, cost, and a reasonable service period." },
  "labor-late-deduction": { title: "Fixed deduction for being late", detail: "Time not worked may go unpaid, but deducting more than the pay for the time missed is a problem: wages must be paid in full, and an employer may not withhold them in advance as a penalty or damages.", suggestion: "Deduct pay only for the actual minutes missed. To encourage punctuality, consider a separate attendance bonus." },
  "labor-pregnancy-marriage": { title: "Must leave the job on pregnancy or marriage", detail: "A contract may not require an employee to resign or take unpaid leave because of marriage, pregnancy, childbirth, or childcare, or use these as grounds for dismissal. Such a term is void, and a termination based on it has no effect.", suggestion: "Delete the clause and state that maternity leave and parental leave are provided as required by law." },
};

export function checkLaborText(text: string, find: FindNumbers): RiskFinding[] {
  if (!isEmployment(text)) return [];
  const sentences = splitSentences(NOT_EXCEPTIONS.reduce((t, [pattern, kept]) => t.replace(pattern, kept), joinWrapped(text)));
  const findings: RiskFinding[] = [];
  const add = (id: string, change?: Partial<Copy>) => findings.push({ id, ...COPY[id], ...change });

  if (findHits(sentences.map(withoutDeniedLeave), OVERTIME, (t, start, end) => waiverRefused(t, start, end) || OVERTIME_UNCLEAR.test(nearHit(t, start, end)) || /(?:加班費|加班工資)[^,]{0,5}不(?:予)?發給(?:現金|支票)|無不(?:予|另|再)?(?:給付|支付|發給|發放|支給|給)[^,]{0,4}(?:加班費|加班工資)/.test(nearHit(t, start, end)) || /(?:改以|選擇|給予|可|代替|換取|折抵|處理|拒絕)[^,]{0,8}補休|補休[^,]{0,8}(?:代替|方式)/.test(nearHit(t, start, end) + "," + nextClause(t, end)) || remedied(t, start, end)).length) add("labor-overtime-waiver");
  if (findHits(sentences, NO_INSURANCE, (t, start, end) => {
    if (waiverRefused(t, start, end)) return true;
    const near = nearHit(t, start, end);
    const clauseStart = t.lastIndexOf(",", start - 1) + 1;
    const fullClause = t.slice(clauseStart, t.indexOf(",", end) < 0 ? t.length : t.indexOf(",", end));
    const ownClause = fullClause.replace(PAPER_DEMAND, "");
    const ownPart = samePart(fullClause, start - clauseStart, end - clauseStart).replace(PAPER_DEMAND, "");
    return new RegExp(`(?:到職|報到)日前?[^,]{0,8}(?:未|不)(?:參加|加入|投保)[^,]{0,5}${INSURANCE}`).test(ownClause) && new RegExp(`(?:告知|通知)[^,]{0,6}${EMPLOYER}`).test(nextClause(t, end)) ||
      PAPER_ONLY.test(ownPart) || /證明/.test(ownPart) ||
      /收取[^,]{0,10}(?:勞保|勞工保險)[^,]{0,4}(?:費用?|保費)/.test(ownClause) ||
      INSURANCE_ENDS.test(t.slice(0, end)) || /(?:並無|沒有|無權|並非|不是)[^,]{0,2}不[^,]{0,12}(?:投保|加保)/.test(near) || new RegExp(`${NO_NEED}[^,]{0,6}自行`).test(near) || /未[^,]{0,10}(?:投保|加保|辦理)[^,]{0,6}(?:勞保|勞工保險)前/.test(near) && /(?:得|可|有權)[^,]{0,8}(?:拒絕|不予)[^,]{0,8}(?:到職|報到|上工)/.test(nextClause(t, end)) || /(?:退保|(?<!留職)停保|級距|保額|投保薪資)/.test(ownClause) ||
      /(?:絕不|嚴禁|禁止)[^,]{0,8}(?:延後|暫緩|延遲)[^,]{0,6}(?:投保|加保|申報)/.test(near) ||
      (new RegExp(`${WORKER}[^,]{0,4}${NO_NEED}${ENROLL}`).test(near) && new RegExp(`${EMPLOYER}[^,]{0,8}(?:統一|依法|直接)?${ENROLL}`).test(t.slice(0, start))) ||
      (new RegExp(`${EMPLOYER}[^,]{0,25}自行(?:辦理|處理|投保|申報)`).test(near) && !/(?:規定|要求|指示|命令)[^,]{0,10}自行/.test(near) && (/(?:人資|人事)[^,]{0,25}自行/.test(near) || !new RegExp(`${WORKER}[^,]{0,12}自行`).test(near))) || remedied(t, start, end);
  }).length) add("labor-no-insurance");
  const penalties = findHits(sentences, RESIGNATION, (t, start, end) => {
    const clause = nearHit(t, start, end);
    return new RegExp(`${EMPLOYER}[^,]{0,6}(?:仍|依法)[^,]{0,10}(?:給付|支付|照付)[^,]{0,10}(?:全額|全部)?(?:薪資|工資)`).test(t) && new RegExp(`${BANNED}[^,]{0,5}(?:扣|賠)`).test(t) ||
      new RegExp(`${EMPLOYER}[^,]{0,30}${WORKER}[^,]{0,18}(?:終止|解[僱雇]|資遣)`).test(t) &&
      new RegExp(`(?:給付|支付|賠償)(?:予|給)?${WORKER}[^,]{0,8}(?:${COUNT}個?月[^,]{0,4}(?:薪|工資)|元)`).test(t) ||
      OTHER_BREACH.test(clause) || /(?:有權|得|可以?)[^,]{0,5}拒絕[^,]{0,8}(?:簽署|約定|賠)/.test(clause) ||
      (NEGATED_PAYMENT.test(clause) && !/(?:沒有|並非|不是)[^,]{0,2}(?:不用|不必|無須)[^,]{0,4}賠/.test(clause)) ||
      PAID_BY_EMPLOYER.test(t.slice(0, start + 2)) || endedByEmployer(t.slice(Math.max(0, start - 24), end)) || PAID_TO_WORKER.test(t.slice(end));
  });
  penalties.push(...sentences.filter((s, i) => i > 0 && /(?:服務期間|服務年限|最低服務|最短服務)/.test(sentences[i - 1].text) &&
    new RegExp(`${WORKER}[^,]{0,20}(?:未|不|沒)[^,]{0,10}(?:離職|解約|終止)`).test(sentences[i - 1].text) &&
    new RegExp(`(?:違約方|${WORKER})[^,]{0,20}(?:賠付|賠償|給付|支付)[^,]{0,10}${EMPLOYER}`).test(s.text) &&
    !NEGATED_PAYMENT.test(s.text) && !paysForOther(s.text) && !isExcluded(s, 0, Math.min(s.text.length, LOOK_AROUND))));
  if (penalties.length) {
    // 培訓或補償常寫在前後一句，或另一條講服務年限的地方。每一項賠償都有才降成黃燈。
    const periods = (t: string) => find(t).flatMap((n) => {
      const unit = t.slice(n.end).match(/^個?([年月])(?![^,]{0,4}(?:薪|工資))/)?.[1];
      return unit ? [n.value * (unit === "年" ? 12 : 1)] : [];
    });
    const trainings = sentences.flatMap(({ text: t }, i) =>
      showsTraining(t) ? [{ i, anywhere: /服務年限/.test(t), periods: periods(t) }] : []);
    const trained = penalties.every((penalty) => {
      if (DENIES_TRAINING.test(penalty.text) && !showsTraining(penalty.text)) return false;
      const at = sentences.indexOf(penalty);
      const mine = periods(penalty.text);
      // 隔很遠的那一條，年限要對得上才是同一件事
      return trainings.some((t) => Math.abs(t.i - at) <= 1 ||
        (t.anywhere && (!mine.length || !t.periods.length || t.periods.some((n) => mine.includes(n)))));
    });
    add("labor-resignation-penalty", trained ? TRAINED : undefined);
  }
  if (sentences.some((s, i) => deductsFixedAmount(s, sentences[i - 1]?.text ?? "", find) || lateFixedElsewhere(s, find))) add("labor-late-deduction");
  const pregnancyFine: Skip = (t, start, end) => {
    const near = nearHit(t, start, end);
    return separateCause(t, start, end) || new RegExp(`${WORKER}[^,]{0,4}${PREGNANT}[^,]{0,4},?(?:願意|${WILLING}|同意)[^,]{0,8}${LEAVE_JOB}`).test(t) ||
      !/違者/.test(near) && /(?:有|因|如|若|依)[^,]{0,5}(?:法定事由|重大違規)|違反[^,]{0,8}(?:保密|競業)義務|勞動基準法第[^,]{0,6}條但書/.test(near) ||
      new RegExp(`${NO_NEED}[^,]{0,4}${LEAVE_JOB}`).test(near) || TRULY_WILLING.test(near) || /(?:個人意願|遷居|搬遷)|(?:本人|勞工|員工|受僱人)[^,]{0,6}(?:書面)?同意[^,]{0,8}(?:始|方|才)得|未必[^,]{0,4}(?:須|需|應)/.test(near) || /(?:夜間|夜班|輪班|加班|出差)[^,]{0,12}(?:終止|解除)|(?:終止|解除)[^,]{0,8}(?:夜間|夜班|輪班|排班|出差|值班)/.test(near) ||
      (/(?:主管|甲方|雇主)[^,]{0,8}(?:要求|強迫|迫使)/.test(near) && /(?:檢舉|舉發|申訴|通報)/.test(nextClause(t, end)) && !retaliates(t, start, end)) ||
      (/(?:檢舉|舉發|申訴|通報|懲處)/.test(nextClause(t, end)) && remedied(t, start, end));
  };
  // 上一句講懷孕、結婚，這一句才寫後果：一樣要看否定與「約定無效」。
  const after = (previous: (t: string) => boolean, own: RegExp) => sentences.filter((s, i) => i > 0 && previous(sentences[i - 1].text) && own.test(s.text));
  const dismissed = after((t) => new RegExp(PREGNANT).test(t), /^(?:屆時|倘有違反|若有違反|如有違反|倘有前述|若有前述)/);
  const mustLeave = after((t) => /懷孕|結婚|分娩/.test(t.slice(-LOOK_AROUND)), /(?:前述|前開|上述|該)(?:情形|事由|狀況)/);
  if (findHits(sentences, PREGNANCY, pregnancyFine).length ||
    findHits(dismissed, [THEN_DISMISSED], (t, start, end) => NO_DISMISSAL.test(t.slice(start, end))).length ||
    findHits(mustLeave, [THEN_MUST_LEAVE], pregnancyFine).length) add("labor-pregnancy-marriage");
  return findings;
}
