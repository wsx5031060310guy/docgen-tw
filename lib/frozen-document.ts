import { buildContractDocument, getTemplate, type Clause, type Values } from "@/lib/templates";

/** 要印在簽署頁與 PDF 上的標題與條文；內文都已填好，不可以再跑 fillTemplate()。 */
export type FrozenDocument = {
  title: string;
  clauses: Clause[];
  /** 切不出條文時，存下的全文原樣；有值時 clauses 是空的。 */
  raw?: string;
};

/**
 * 曾經存進 Contract.content 的頁尾句。改 lib/templates.ts 的 footer 時，舊句要留在這裡，
 * 否則用舊句存下的合約會切不出條文，變成整份原文照印。
 */
const PAST_FOOTERS = [
  "本契約以電子簽章方式簽署，依電子簽章法第 4 條、第 9 條，與紙本簽署具同等法律效力。",
  "本契約以電子簽章方式簽署，依電子簽章法第 5 條，其效力不因屬電子形式而受否認，與紙本簽署具同等法律效力。",
];

const HEADING = /(?<=\n\n)第 ([1-9]\d*) 條  ([^\n]+)\n/g;

/** 使用者填寫的內容在全文裡的範圍；落在裡面的「第 2 條  …」是內文，不是條號。 */
function userTextRanges(content: string, values: Values): [number, number][] {
  const ranges: [number, number][] = [];
  for (const value of Object.values(values)) {
    const text = String(value ?? "").trim();
    if (!/第 \d+ 條  /.test(text)) continue;
    for (let at = content.indexOf(text); at >= 0; at = content.indexOf(text, at + text.length)) {
      ranges.push([at, at + text.length]);
    }
  }
  return ranges;
}

/** 依「標題、第 1 條、第 2 條…、頁尾」切開存下的全文；格式不完全相符就回 null。 */
function splitContent(content: string, values: Values, footers: string[]) {
  const footer = footers.find((text) => content.endsWith(`\n\n${text}`));
  if (!footer) return null;
  const text = content.slice(0, -(footer.length + 2));
  const ranges = userTextRanges(text, values);
  const candidates = [...text.matchAll(HEADING)].filter(
    ({ index }) => !ranges.some(([start, end]) => index >= start && index < end),
  );

  const headings: { n: number; title: string; start: number; bodyStart: number }[] = [];
  for (const match of candidates) {
    if (Number(match[1]) !== headings.length + 1) continue;
    headings.push({
      n: headings.length + 1,
      title: match[2],
      start: match.index,
      bodyStart: match.index + match[0].length,
    });
  }
  // 還有更大的條號沒接上，表示中間跳號。
  if (headings.length === 0 || candidates.some((match) => Number(match[1]) > headings.length)) return null;

  const title = text.slice(0, headings[0].start - 2);
  if (!title.trim() || title.includes("\n\n")) return null;
  return {
    title,
    clauses: headings.map(({ n, title: clauseTitle, bodyStart }, i) => ({
      n,
      title: clauseTitle,
      body: text.slice(bodyStart, i + 1 < headings.length ? headings[i + 1].start - 2 : undefined),
    })),
  };
}

/**
 * 合約建立時存下的全文 → 要印的標題與條文。全文是空的（很舊的資料）回 null，由呼叫端照今天的範本產生。
 * 切不出條文時回傳整份原文（raw），不會退回今天的範本文字。
 */
export function frozenDocument(
  templateId: string,
  values: Values,
  content: string | null | undefined,
): FrozenDocument | null {
  if (!content?.trim()) return null;

  const today = getTemplate(templateId) ? buildContractDocument(templateId, values) : null;
  if (today) {
    const rebuilt = [
      today.title,
      ...today.clauses.map((c) => `第 ${c.n} 條  ${c.title}\n${c.body}`),
      today.footer,
    ].join("\n\n");
    if (content === rebuilt) return { title: today.title, clauses: today.clauses };
  }

  const split = splitContent(content, values, today ? [today.footer, ...PAST_FOOTERS] : PAST_FOOTERS);
  if (!split) return { title: content.trim().split("\n")[0].trim(), clauses: [], raw: content };
  return {
    title: split.title,
    // 存下的全文沒有法條標籤，用今天範本同條號、同標題的；範本插過條文或改過標題就不顯示，免得標到別條的法條。
    clauses: split.clauses.map((c) => ({ ...c, ref: today?.clauses.find((t) => t.n === c.n && t.title === c.title)?.ref ?? [] })),
  };
}
