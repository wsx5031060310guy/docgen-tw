// 貼上合約快檢用：把文字切成「可以單獨看懂」的句子，給 risk-rules-lease.ts、risk-rules-labor.ts 比對。
//
// 範圍刻意很小：只認直接的寫法。一句話用逗號切開後，每一段都要整段符合樣式，樣式裡只有列得出來的說法，
// 沒有「中間可以夾別的字」：主詞換人、條件、例外、代辦、代墊都藏在那些字裡，用排除的方式補不完。
// 看不懂就不出聲，換個說法查不到是預期的：頁面已寫明「沒有提醒不代表沒有問題」。
// 要多認一種說法時，把那個詞加進清單，並先確認 tests/fixtures/direct-wording.json 的 Quiet 句仍全部不提醒。
//
// 傳入的文字已由 risk-rules-text.ts 的 normalize() 轉成半形、去掉空白。

const NUMBERING = "(?:第[\\d一二三四五六七八九十百]{1,4}[條項款點]|[(]?[\\d一二三四五六七八九十]{1,3}[)、.]|[-*•])";
export const LEADING_NUMBER = new RegExp(`^(?:${NUMBERING}){1,3}[:、]?`);
const STARTS_NEW_ITEM = new RegExp(`^(?:$|${NUMBERING})`);
// 整份在講哪些約定不算數、不能寫，或拿來舉例：列出來的條款不是雙方真的約定。
const ABOUT_CLAUSES = /不得記載|不得約定|無效|效力|作廢|刪除|不生效|不適用|違法|範例|舉例|例如|錯誤|修正前|修訂前|舊約|原約|前約|前次|前租約|先前|草案|草稿/;
// 明確指回前項或條號，且取消該約定，或只留下與租期、在職期間無關的時段。
// 全部正面表列、不留「中間任意字」：「不得停止執行」「僅於租約終止前適用」「第六條以外」都不是取消。
const CANCELLED_CLAUSE = new RegExp(
  "(?:前項|該項|前條|第[\\d一二三四五六七八九十百]{1,4}條)(?:之|的)?(?:申請(?:租金)?補貼|申報(?:租金(?:支出)?)?|(?:遷入)?戶籍|設籍|離職|違約)?(?:之|的)?(?:限制|權利|賠償|約定)"
  + "(?:自(?:簽約日|簽訂日|即日)起)?(?:均|皆|一律|應)?"
  + "(?:不予執行|停止執行|不須(?:賠償|遵守|履行)"
  + "|僅限?(?:於|在)(?:(?:租約|租賃契約|勞動契約|契約|合約|租期)(?:終止|屆滿|期滿|結束)後|(?:房屋)?(?:點交|交屋|簽約|起租|入住|到職)前)(?:適用|有效|行使))"
  + "(?=$|[,。;!?\\r\\n])",
);
const TITLE = /^[^,]{0,20}(?:契約|合約|協議|約定|同意)書?$/;
const POINTS_BACK = /^(?:但|惟|然|上述|前述|前項|前開|上開|前條|本條|本項|該|此|以上|除)/;
// 在轉述或評論別人的寫法，不是雙方的約定
const REPORTED = /主張|聲稱|舉發|檢舉|申訴|杜絕|被迫|歧視|刁難|干預|私自|要求[^,]{0,8}(?:放棄|不得|離職)|實屬|屬於?違|糾紛|市價|行情/;
const QUOTED = /[「」『』"“”□☐☑■(){}\[\]]/;

/** 每一句切成逗號分隔的片段；不能單獨看懂的句子整句略過。整份在談條款效力時，回傳空清單。 */
export function directSentences(text: string): string[][] {
  if (ABOUT_CLAUSES.test(text) || CANCELLED_CLAUSE.test(text)) return [];
  const lines = text.split(/\r?\n/);
  const found: string[][] = [];
  let underHeading = false; // 「下列行為禁止」底下的項目要連標題一起看，所以不看
  let cutOff = false; // 上一行沒寫完
  lines.forEach((line, i) => {
    if (/^第[\d一二三四五六七八九十百]{1,4}條/.test(line)) underHeading = false;
    const sentences = line.split(/[。;!?]/);
    const lastIsOpen = sentences.at(-1) !== "" && !TITLE.test(line) && !STARTS_NEW_ITEM.test(lines[i + 1] ?? "");
    sentences.forEach((raw, n) => {
      const s = raw.replace(LEADING_NUMBER, "");
      const skip = underHeading || (n === 0 && cutOff) || (n === sentences.length - 1 && lastIsOpen)
        || QUOTED.test(s) || REPORTED.test(s) || POINTS_BACK.test(sentences[n + 1] ?? "") || POINTS_BACK.test((sentences[n + 1] === "" || n === sentences.length - 1 ? lines[i + 1] ?? "" : "").replace(LEADING_NUMBER, ""));
      if (/:$|下列|以下(?!簡稱)/.test(s)) underHeading = true;
      if (s && !skip) found.push(s.split(","));
    });
    cutOff = lastIsOpen;
  });
  return found;
}

/** 樣式要整段符合。 */
export const whole = (pattern: string) => new RegExp(`^(?:${pattern})$`);

/** 期間：「租賃期間內」「於試用期間」「在職期間」 */
export const TERM = "(?:(?:在|於)?(?:本|此)?(?:租賃|承租|租約|契約|合約|居住|聘僱|僱用|受僱|任職|在職|服務|試用|租)(?:契約|合約)?(?:關係)?(?:存續|有效)?(?:期間|期)(?:之?內|中)?)";
const PENALTY = /^(?:違者|違反者|否則|如有違反|若有違反|如違反|若違反)[^,不無免未]{0,40}$/;
const REGARDLESS = /^(?:無論|不論|不管)[^,]{0,14}$/;
const NO_OBJECTION = /^[^,不]{0,6}(?:不得|無)(?:以任何理由)?(?:提出)?(?:異議|拒絕|反對)(?:或更換門鎖)?$/;
const OWN_RISK = /^(?:概?由)?(?:乙方|員工|勞工)(?:應)?自(?:行)?(?:負擔?|承擔)(?:一切|所有)?(?:責任|風險|責)?$/;
// 寫在前面的那一段常常是理由或條件（「乙方失聯，甲方得隨時進屋」），所以只認得幾種：期間、雙方約定、目的、房東留鑰匙、租金的說明。
const SETTING = whole(
  `(?:新進(?:人員|員工))?(?:[在於])?(?:前[\\d一二三四五六]{1,2}個月)?${TERM}` +
  "|(?:經)?(?:甲乙)?雙方(?:約定|同意|議定|協議|合意)(?:如下)?|(?:出租人|房東|屋主|甲方)?為了?(?:維護|確保|顧及|考量|配合|節省|便於|管理)[本租賃住宅房屋安全環境整潔衛生管理況品質使用公司營運成本及與和、]{0,16}" +
  "|(?:出租人|房東|屋主|甲方)(?:保有|保留|持有)(?:本屋|房屋)?(?:備份|備用)?鑰匙|本(?:契約|租約|房屋)(?:約定)?之?租金(?:為|係)?(?:優惠|未稅)(?:價格?)?",
);
/** 同一句裡的其他段看不看得懂。before：寫在要比對的那一段前面。 */
export const harmless = (clause: string, before = false) =>
  (before ? [SETTING, REGARDLESS] : [PENALTY, REGARDLESS, NO_OBJECTION, OWN_RISK]).some((ok) => ok.test(clause));
