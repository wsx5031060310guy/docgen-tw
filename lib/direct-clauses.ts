// 貼上合約快檢用：把文字切成「可以單獨看懂」的句子，給 risk-rules-lease.ts、risk-rules-labor.ts 比對。
//
// 範圍刻意很小：只認直接的寫法。一句話用逗號切開後，要比對的那一段必須整段符合樣式；樣式之間可以夾一小段
// 別的字（gap），但不能有 RISKY 裡的字：否定、條件、例外、從前的約定、替別人做的事，都可能讓意思反過來。
// 看不懂就不出聲，換個說法查不到是預期的：頁面已寫明「沒有提醒不代表沒有問題」。
// 發現會誤報的寫法時，把那個字加進 RISKY（只會更保守），不要另外寫排除條件。
//
// 傳入的文字已由 risk-rules-text.ts 的 normalize() 轉成半形、去掉空白。

const NUMBERING = "(?:第[\\d一二三四五六七八九十百]{1,4}[條項款點]|[(]?[\\d一二三四五六七八九十]{1,3}[)、.]|[-*•])";
export const LEADING_NUMBER = new RegExp(`^(?:${NUMBERING}){1,3}[:、]?`);
const STARTS_NEW_ITEM = new RegExp(`^(?:$|${NUMBERING})`);
// 整份在講哪些約定不算數、不能寫，或拿來舉例：列出來的條款不是雙方真的約定。
const ABOUT_CLAUSES = /不得記載|不得約定|無效|效力|作廢|刪除|不生效|不適用|違法|範例|舉例|例如|錯誤|修正前|修訂前|舊約|原約|前約|前次|前租約|先前|草案|草稿/;
const TITLE = /^[^,]{0,20}(?:契約|合約|協議|約定|同意)書?$/;
const POINTS_BACK = /^(?:但|惟|然|上述|前述|前項|前開|上開|前條|本條|本項|該|此|以上|除)/;
// 在轉述或評論別人的寫法，不是雙方的約定
const REPORTED = /主張|聲稱|舉發|檢舉|申訴|杜絕|被迫|歧視|刁難|干預|私自|要求[^,]{0,8}(?:放棄|不得|離職)|實屬|屬於?違|糾紛|市價|行情/;
const QUOTED = /[「」『』"“”□☐☑■(){}\[\]]/;

/** 每一句切成逗號分隔的片段；不能單獨看懂的句子整句略過。整份在談條款效力時，回傳空清單。 */
export function directSentences(text: string): string[][] {
  if (ABOUT_CLAUSES.test(text)) return [];
  const lines = text.split(/\r?\n/);
  const found: string[][] = [];
  let underHeading = false; // 「下列行為禁止:」底下的項目要連標題一起看，所以不看
  let cutOff = false; // 上一行沒寫完
  lines.forEach((line, i) => {
    if (/^第[\d一二三四五六七八九十百]{1,4}條/.test(line)) underHeading = false;
    const sentences = line.split(/[。;!?]/);
    const lastIsOpen = sentences.at(-1) !== "" && !TITLE.test(line) && !STARTS_NEW_ITEM.test(lines[i + 1] ?? "");
    sentences.forEach((raw, n) => {
      const s = raw.replace(LEADING_NUMBER, "");
      const skip = underHeading || (n === 0 && cutOff) || (n === sentences.length - 1 && lastIsOpen)
        || QUOTED.test(s) || REPORTED.test(s) || POINTS_BACK.test(sentences[n + 1] ?? "") || POINTS_BACK.test((sentences[n + 1] === "" || n === sentences.length - 1 ? lines[i + 1] ?? "" : "").replace(LEADING_NUMBER, ""));
      if (/:$/.test(s)) underHeading = true;
      if (s && !skip) found.push(s.split(","));
    });
    cutOff = lastIsOpen;
  });
  return found;
}

const RISKY = "不無毋未沒非裁免勿禁除但惟若如倘因拒刪效止否假偽冒虛詐幫別鄰隔他她其重複溢舊原曾已另代協轉變廢銷撤停限僅只洩漏妨阻害擾違得可應須需准許允意願欲擬想";

/** 樣式中間可以夾的字，最多 n 個；more 是這個位置另外不能出現的字。 */
export const gap = (n: number, more = "") => `(?:(?![${RISKY}${more}])[^,]){0,${n}}?`;

/** 樣式要整段符合。 */
export const whole = (pattern: string) => new RegExp(`^(?:${pattern})$`);

const NEUTRAL = whole(gap(60));
const PENALTY = /^(?:違者|違反者|否則|如有違反|若有違反|如違反|若違反)[^,不無免未]{0,40}$/;
const REGARDLESS = /^(?:無論|不論|不管)[^,]{0,14}$/;
const NO_OBJECTION = /^[^,不]{0,6}(?:不得|無)(?:以任何理由)?(?:提出)?(?:異議|拒絕|反對)[^,]{0,8}$/;
// 寫在前面的背景說明可以有「不、未、無」，但不能是條件、例外、門檻、同意，或對另一方的限制。
const BACKGROUND = /^(?!.*(?:不得|不可|不能|不准|未滿|不足|未達|未逾))[^,如若倘但惟除因非否偽假冒禁拒舊原曾已他其限僅只意允准諾約反廢銷撤停止效刪代協轉]{1,40}$/;
/** 同一句裡的其他段（before：寫在要比對的那一段前面）：沒有 RISKY 的字、只是背景說明，或只是寫違反的後果。 */
export const harmless = (clause: string, before = false) =>
  // 前面以「時、者」結尾的是條件：「不符合資格時，不得申請」
  !(before && /[時者]$/.test(clause)) && ([NEUTRAL, PENALTY, REGARDLESS, NO_OBJECTION].some((ok) => ok.test(clause)) || (before && BACKGROUND.test(clause)));
