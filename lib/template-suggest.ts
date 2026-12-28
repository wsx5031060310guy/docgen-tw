// Heuristic mapping from a free-text contract to the closest DocGen template,
// used by /check to offer a "rewrite with our template" CTA.
// 純關鍵字計分：開頭寫明的合約種類份量最重，內文每組關鍵字有次數上限；看不出來就回 null。

import { TEMPLATES, type Template } from "./templates";

type KeywordGroup = {
  re: RegExp;
  /** 這一組最多算幾次，避免一條寫得很長的附帶條款蓋過整份合約。 */
  cap: number;
  /** 各種合約都常見的字：只能加分，不能單獨撐起推薦。 */
  weak?: boolean;
};

const RULES: { templateId: string; groups: KeywordGroup[] }[] = [
  {
    templateId: "loan",
    groups: [
      { re: /借款|(?<!使用)借貸/g, cap: 3 },
      // 借的是錢：「借得新臺幣拾伍萬元」「貸與乙方 100,000 元」；價值、押金、賠償的金額不算。
      { re: /(?:貸與|借(?!款|貸))(?:(?!價值|市價|每|押|費|賠|罰|應|逾期)(?:[^,。;:\n]|,(?=\d))){0,16}?(?:新[臺台]幣|NT\$|現金|款項|[\d萬千仟百佰拾十億]\s*元)/g, cap: 3 },
      { re: /還款|攤還|本息|年利率|月息/g, cap: 3 },
      { re: /利率|年息|本金|清償|貸款/g, cap: 1, weak: true },
      // 借車、借相機也這樣寫，不能單獨當成借錢。
      { re: /貸與|借用人|借到|借得|借給/g, cap: 1, weak: true },
    ],
  },
  {
    templateId: "employ",
    groups: [
      { re: /勞工|員工|聘僱|聘雇|雇主|僱用|雇用|受僱|受雇/g, cap: 3 },
      { re: /薪資|月薪|時薪|底薪|工資|加班費/g, cap: 3 },
      { re: /工時|休假|特休|資遣|到職|試用期|上班|勞保/g, cap: 3 },
      { re: /勞動基準法|勞基法/g, cap: 2 },
    ],
  },
  {
    templateId: "lease",
    groups: [
      { re: /租賃|出租|承租|租客|房東|房客/g, cap: 3 },
      { re: /押金|租金/g, cap: 3 },
      { re: /租期|續租|轉租|退租/g, cap: 3 },
    ],
  },
  {
    templateId: "nda",
    groups: [
      // 上限比別組低：幾乎每種合約都附一條很長的保密條款。
      { re: /保密|機密|營業秘密|\bNDA\b/gi, cap: 2 },
      { re: /揭露|不得對外|不得告知/g, cap: 1, weak: true },
    ],
  },
  {
    templateId: "consign",
    groups: [
      { re: /委任|受任/g, cap: 3 },
      // 「委託」「事務所」「法定代理人」「代理商」都不代表是委任契約，不列入。
      { re: /處理事務|代辦|代為辦理|(?<!法定)代理(?!商)/g, cap: 3 },
    ],
  },
  {
    templateId: "sale",
    groups: [
      { re: /買賣|出賣|買受|買方|賣方/g, cap: 3 },
      { re: /價金|貨款/g, cap: 3 },
      { re: /交付|過戶/g, cap: 1, weak: true },
      { re: /瑕疵擔保/g, cap: 1, weak: true },
    ],
  },
  {
    templateId: "freelance",
    groups: [
      { re: /承攬|外包|接案|承包|定作/g, cap: 3 },
      { re: /驗收|尾款|保固|交件|完工/g, cap: 3 },
      // 工作內容的字在勞動契約的職務、買賣的標的裡也會出現，只能加分。
      { re: /設計(?!師)|開發|專案|施工|工程(?!師)|裝修|裝潢|拍攝|攝影(?!師)|製作|修圖/g, cap: 2, weak: true },
      { re: /智慧財產|著作權|著作財產權/g, cap: 1, weak: true },
      { re: /交付/g, cap: 1, weak: true },
    ],
  },
  {
    templateId: "dunning",
    groups: [
      { re: /催告|催款|催繳|逾期未給付|遲延給付|給付遲延/g, cap: 3 },
      { re: /尚欠|積欠|寬限期|法定遲延利息|支付命令/g, cap: 3 },
      { re: /台端/g, cap: 1, weak: true },
    ],
  },
  {
    templateId: "cert-mail",
    groups: [
      { re: /存證信函|郵政存證/g, cap: 3 },
      { re: /本函|特函|雙掛號/g, cap: 3 },
      { re: /主旨[\s\S]{0,80}?說明/g, cap: 1, weak: true },
    ],
  },
];

const TITLE_SCORE = 10;
const WORK_TITLE_SCORE = 5;
const MIN_SCORE = 2;
const HEAD_CHARS = 80;
const HEAD = new RegExp(String.raw`^(?:\s*\S){0,${HEAD_CHARS}}`);

// 種類名稱到「契約書」之間可以夾的字；不跨標點，也不跨當事人稱呼與公司名（「大大租賃有限公司」不是租賃契約）。
const GAP = String.raw`(?:(?!公司|事務所|工作室|工程行)[^,。;:()「」人]){0,12}?`;
const DOC = "(?:契約|合約|合同|協議|約定書|切結書|同意書)";
const titled = (names: string) => new RegExp(`(?:${names})${GAP}${DOC}`, "gi");

/** 開頭寫明的合約種類；templateId 為 null 表示寫明是我們沒有範本的文件。 */
const TITLES: { templateId: string | null; re: RegExp }[] = [
  { templateId: "loan", re: new RegExp(`${titled("(?<!使用)借貸|借款").source}|借據|借款書`, "gi") },
  { templateId: "employ", re: titled("勞動|聘僱|聘雇|聘用|僱傭|雇傭|僱用|雇用|兼職") },
  { templateId: "lease", re: new RegExp(`${titled("租賃|出租|承租").source}|租約`, "gi") },
  { templateId: "nda", re: titled(String.raw`保密|\bNDA\b`) },
  { templateId: "consign", re: titled("委任|代辦|代理(?!商)") },
  { templateId: "sale", re: titled("買賣") },
  { templateId: "freelance", re: titled("承攬|外包|接案|承包") },
  { templateId: "dunning", re: /(?:催款|催告|催繳)(?:通知|書|函)/g },
  { templateId: "cert-mail", re: /存證信函/g },
  { templateId: null, re: new RegExp(`意向書|備忘錄|${titled("合夥|加盟|經銷|代理商|授權|贈與|和解|信託|借名登記|使用借貸").source}`, "gi") },
];

/** 只寫工作內容、沒寫法律名稱的標題，例如「網站設計委託契約」「活動攝影合約」。 */
const WORK_TITLE = titled("設計(?!師)|開發|維護|施工|工程(?!師|顧問)|裝修|裝潢|拍攝|攝影(?!師)|製作|修圖");

// 提到別份合約，不是這份的標題：「因 3 月 1 日簽訂之承攬契約第三條」「另以存證信函」「非勞動契約」「依先前合作備忘錄」。
const REFERS_BEFORE = /(?:簽訂|簽署|簽立|訂立|締結)(?!日)[^\n,。;:]{0,12}$|(?:因|依|依據|按|以|非屬?|不是|不(?:構成|屬於?|成立)|寄發|收到)(?:本|該|系爭|前開|原)?$|(?:依|根據|按照|參照|延續|取代|先前|之前)(?:(?!規定|條件|原則|民法)[^\n,。;:]){0,16}(?<!\s)$/;
const REFERS_AFTER = /^書?(?:第|所|之|項下|約定|關係|報酬)/;

function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    // 「承　攬　契　約　書」這種字間空白的標題併回來。
    .replace(/(?<=(?:^|\s)\p{Script=Han})[^\S\n]+(?=\p{Script=Han}(?:\s|$))/gmu, "");
}

/** 取最前面 HEAD_CHARS 個非空白字；遇到第一條就停。 */
function headOf(text: string): string {
  const head = text.trimStart().match(HEAD)?.[0] ?? "";
  const clause = head.search(/第\s*[一1]\s*條|^[^\S\n]*(?:一|1)\s*[、.)]/m);
  return clause >= 0 ? head.slice(0, clause) : head;
}

function firstTitle(head: string, re: RegExp): { index: number; end: number; text: string } | null {
  for (const m of head.matchAll(re)) {
    const before = head.slice(0, m.index);
    const after = head.slice(m.index + m[0].length);
    if (!REFERS_BEFORE.test(before) && !REFERS_AFTER.test(after)) {
      return { index: m.index, end: m.index + m[0].length, text: m[0].replace(/\s+/g, "") };
    }
  }
  return null;
}

/**
 * 開頭同時有兩種名稱時，用排在前面的（「承攬暨保密契約」是承攬）。
 * 工作內容的標題只在同一個名稱裡讓給法律名稱（「工程材料買賣契約書」），不會被後文提到的別份文件蓋掉。
 */
function detectTitle(head: string): { templateId: string | null; text: string; score: number } | null {
  let best: { templateId: string | null; text: string; index: number } | null = null;
  for (const { templateId, re } of TITLES) {
    const hit = firstTitle(head, re);
    if (hit && (!best || hit.index < best.index)) best = { templateId, ...hit };
  }
  const work = firstTitle(head, WORK_TITLE);
  if (best && (!work || best.index <= work.end)) {
    return { templateId: best.templateId, text: best.text, score: TITLE_SCORE };
  }
  return work && { templateId: "freelance", text: work.text, score: WORK_TITLE_SCORE };
}

export interface TemplateSuggestion {
  templateId: string;
  template: Template;
  score: number;
  reasonMatches: string[];
}

export function suggestTemplate(fullText: string): TemplateSuggestion | null {
  const text = normalize(fullText);
  if (!text.trim()) return null;

  const title = detectTitle(headOf(text));
  if (title && title.templateId === null) return null;

  const matches = RULES.map(({ templateId, groups }) => {
    let score = 0;
    let onlyWeak = true;
    const reasonMatches: string[] = [];
    if (title?.templateId === templateId) {
      score += title.score;
      onlyWeak = false;
      reasonMatches.push(`標題「${title.text}」 × 1`);
    }
    for (const { re, cap, weak } of groups) {
      const found = text.match(re);
      if (!found) continue;
      score += Math.min(found.length, cap);
      if (!weak) onlyWeak = false;
      reasonMatches.push(`${found[0]} × ${found.length}`);
    }
    return { templateId, score, onlyWeak, reasonMatches };
  })
    .filter((m) => !m.onlyWeak)
    .sort((a, b) => b.score - a.score);

  const [top, second] = matches;
  if (!top || top.score < MIN_SCORE || top.score === second?.score) return null;
  const template = TEMPLATES.find((t) => t.id === top.templateId);
  if (!template) return null;
  return { templateId: top.templateId, template, score: top.score, reasonMatches: top.reasonMatches };
}
