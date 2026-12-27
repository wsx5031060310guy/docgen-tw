// Parse payment_terms text into draft Milestones.
//
// Goal: best-effort split of common Taiwan freelance payment patterns into
// concrete milestones with relative due dates. NOT a full grammar — we look
// for percentages anchored to common phases (簽約 / 開工 / 期中 / 完工 / 驗收 /
// 月底 / 每月) and synthesize amounts + dates.
//
// Output dates are relative to a baseline (sign date or now); deadline value
// is also consumed when present as the final delivery anchor.

export interface ParsedMilestone {
  kind: "PAYMENT" | "DELIVERY" | "RENEWAL" | "CUSTOM";
  title: string;
  amount?: number;
  dueDate: Date;
  note?: string;
}

interface ParseInput {
  paymentTerms?: string;
  totalAmount?: number;
  signDate?: Date;
  deadlineDate?: Date;
}

const PHASE_OFFSETS: { keys: RegExp; offsetDays: number; titleZh: string; anchor: "sign" | "deadline" }[] = [
  { keys: /簽約|簽訂|首期|頭期/, offsetDays: 0, titleZh: "簽約款", anchor: "sign" },
  { keys: /開工|啟動|動工/, offsetDays: 3, titleZh: "開工款", anchor: "sign" },
  { keys: /期中|中期|二期|二款/, offsetDays: 14, titleZh: "期中款", anchor: "sign" },
  { keys: /完工|驗收|交件|交付|尾款|結案/, offsetDays: 0, titleZh: "尾款", anchor: "deadline" },
];

// 「開發完成」這類寫法：排在既有關鍵字之後比對，也不參與「沒有關鍵字」的順位。
const COMPLETED_PHASE: (typeof PHASE_OFFSETS)[number] = {
  keys: /完成/, offsetDays: 0, titleZh: "完成款", anchor: "deadline",
};

const PERCENT_REGEX = /(\d{1,3}(?:\.\d+)?)\s*%/g;

const DAY_MS = 86400000;
const NO_DATE_NOTE = "合約沒有寫付款日，先排在簽約後 30 天，請自行調整";
const MAX_AMOUNT = 2147483647; // Milestone.amount 是 32 位元整數

// 全形數字與 ％ ． ／ － 轉半形（全形逗號留給切段與 parseAmount 處理）。
function toHalfWidth(raw: unknown): string {
  return String(raw ?? "").replace(/[０-９％．／－]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0),
  );
}

// 讀不出來（含 0、負數、超過資料庫整數上限）一律回 undefined，不填 0。
function parseAmount(raw: unknown): number | undefined {
  const text = toHalfWidth(raw).replace(/[,，\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(text)) return undefined;
  const amount = Math.round(Number(text));
  return amount > 0 && amount <= MAX_AMOUNT ? amount : undefined;
}

function safeDate(d?: Date): Date {
  if (d && !Number.isNaN(d.getTime())) return new Date(d);
  return new Date();
}

// 年月日；兩位數年份的規則見 parseDateLoose。
const DATE_REGEX =
  /(?<!\d)(3[2-9]|[4-9]\d|1\d{2}|(?:19|20)\d{2})\s*[/.年-]\s*(\d{1,2})\s*[/.月-]\s*(\d{1,2})(?!\d)/;

// 看得懂西元與民國的 Y/M/D、Y-M-D、Y年M月D日；看不懂或不存在的日期回 undefined，不猜。
// 兩位數年份只收 32～99（當民國年）；31 以下可能是日／月開頭的寫法，不猜。
export function parseDateLoose(raw: unknown): Date | undefined {
  const m = toHalfWidth(raw).match(DATE_REGEX);
  if (!m) return undefined;
  const y = Number(m[1]) < 1900 ? Number(m[1]) + 1911 : Number(m[1]); // 民國 → 西元
  const month = Number(m[2]) - 1;
  const d = new Date(y, month, Number(m[3]));
  return d.getMonth() === month && d.getDate() === Number(m[3]) ? d : undefined;
}

// 期間「起 - 迄」「起至迄」「自起至迄止」；只寫一個日期時當作起日。
// 有不存在的日期、超過兩個日期、或結束日早於起日時當作讀不懂。
export function parseTermDates(raw: unknown): { start: Date; end?: Date } | undefined {
  const [start, end, ...rest] = [...toHalfWidth(raw).matchAll(new RegExp(DATE_REGEX, "g"))].map((m) =>
    parseDateLoose(m[0]) ?? null,
  );
  if (!start || end === null || rest.length > 0 || (end && end < start)) return undefined;
  return { start, end };
}

// 伺服器跑在 UTC，沒有簽約日時要用臺灣的今天。
export function todayInTaipei(now: Date = new Date()): Date {
  const taipei = new Date(now.getTime() + 8 * 3600000);
  return new Date(taipei.getUTCFullYear(), taipei.getUTCMonth(), taipei.getUTCDate());
}

// 同一段有兩個以上百分比時，切成每個百分比一小段。
function splitByPercent(seg: string): { pct: number; text: string }[] {
  const hits = [...seg.matchAll(PERCENT_REGEX)];
  if (hits.length <= 1) return hits.map((h) => ({ pct: Number(h[1]), text: seg }));

  const hasPhase = (s: string) => [...PHASE_OFFSETS, COMPLETED_PHASE].some((p) => p.keys.test(s));
  const starts = hits.map((h) => h.index);
  const ends = hits.map((h) => h.index + h[0].length);
  const last = hits.length - 1;
  // 「30%簽約70%驗收」名稱在後；其餘當作「簽約30%驗收70%」名稱在前。
  const labelAfter = !hasPhase(seg.slice(0, starts[0])) && hasPhase(seg.slice(ends[last]));
  return hits.map((h, i) => ({
    pct: Number(h[1]),
    text: (labelAfter
      ? seg.slice(i === 0 ? 0 : starts[i], starts[i + 1])
      : seg.slice(i === 0 ? 0 : ends[i - 1], i === last ? undefined : ends[i])
    ).trim(),
  }));
}

export function parsePaymentTermsToMilestones(input: ParseInput): ParsedMilestone[] {
  const text = toHalfWidth(input.paymentTerms).trim();
  const signDate = safeDate(input.signDate);
  const deadlineDate = input.deadlineDate;
  const total = input.totalAmount;

  if (!text) {
    // No payment_terms — fall back to a single milestone on deadline / +30d
    const due = deadlineDate ?? new Date(signDate.getTime() + 30 * DAY_MS);
    return [
      {
        kind: "PAYMENT",
        title: "報酬款",
        amount: total,
        dueDate: due,
        note: deadlineDate ? "未指定分期方式，預設為交付日全額給付" : NO_DATE_NOTE,
      },
    ];
  }

  // Find every "<phase> ... NN%" pairing.
  const milestones: ParsedMilestone[] = [];
  const phasesHit = new Set<number>();

  // Split text into segments by common separators to localize phase + percent.
  const parts = text.split(/[，,、。\n;；]/).map((s) => s.trim()).filter(Boolean).flatMap(splitByPercent);
  let totalPct = 0;
  for (const { pct, text: seg } of parts) {
    if (pct <= 0) continue;
    totalPct += pct;

    // Find a matching phase keyword in this segment
    let phaseIdx = PHASE_OFFSETS.findIndex((p) => p.keys.test(seg));
    const completed = phaseIdx === -1 && COMPLETED_PHASE.keys.test(seg);
    if (phaseIdx === -1 && !completed) {
      // Fallback: assign to first unused phase, else the last one
      phaseIdx = PHASE_OFFSETS.findIndex((_, i) => !phasesHit.has(i));
      if (phaseIdx === -1) phaseIdx = PHASE_OFFSETS.length - 1;
    }
    if (!completed) phasesHit.add(phaseIdx);
    const phase = completed ? COMPLETED_PHASE : PHASE_OFFSETS[phaseIdx];
    // 期限讀不到時，不可把交付後才付的款項排在簽約當天。
    const noDeadline = phase.anchor === "deadline" && !deadlineDate;
    const anchor = phase.anchor === "deadline" && deadlineDate ? deadlineDate : signDate;
    const due = new Date(anchor.getTime() + (noDeadline ? 30 : phase.offsetDays) * DAY_MS);
    const amount = total != null ? Math.round((total * pct) / 100) : undefined;
    const note = seg.length > 80 ? seg.slice(0, 80) + "…" : seg;
    milestones.push({
      kind: "PAYMENT",
      title: `${phase.titleZh} ${pct}%`,
      amount,
      dueDate: due,
      note: noDeadline ? `${note}（讀不到交付期限，先排在簽約後 30 天，請自行調整）` : note,
    });
  }

  // If we found percents at all, return them sorted by date.
  if (milestones.length > 0) {
    milestones.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
    // 剛好 100% 時，最後一筆吸收四捨五入的差額，各期加總等於總額；
    // 每期不超過剩下的錢，總額很小時才不會把最後一筆扣成負數。
    if (total != null && Math.abs(totalPct - 100) < 1e-6) {
      let remaining = total;
      milestones.forEach((m, i) => {
        m.amount = i === milestones.length - 1 ? remaining : Math.min(m.amount ?? 0, remaining);
        remaining -= m.amount;
      });
    }
    return milestones;
  }

  // No percents — single milestone on deadline.
  const due = deadlineDate ?? new Date(signDate.getTime() + 30 * DAY_MS);
  return [
    {
      kind: "PAYMENT",
      title: "報酬款",
      amount: total,
      dueDate: due,
      note: text.length > 80 ? text.slice(0, 80) + "…" : text,
    },
  ];
}

// Helper for callers that have raw `values: Record<string,string>` to extract
// the standard freelance/employ/loan inputs.
export function parseMilestonesFromValues(
  values: Record<string, string>,
): ParsedMilestone[] {
  const signDate = parseDateLoose(values.sign_date) ?? todayInTaipei();
  const y = signDate.getFullYear();
  const m = signDate.getMonth();
  const { salary, rent, repay_day: repayDay } = values;

  if (salary != null) {
    const start = parseDateLoose(values.start_date) ?? signDate;
    return [
      {
        kind: "PAYMENT",
        title: "第 1 個月薪資",
        amount: parseAmount(salary),
        dueDate: new Date(start.getFullYear(), start.getMonth() + 1, 5),
        note: "合約寫每月 5 日給付，這裡只排第 1 個月",
      },
    ];
  }

  if (rent != null) {
    // 起租日晚於簽約日時，從起租日開始算第 1 期。
    const termStart = parseTermDates(values.term)?.start;
    const from = termStart && termStart > signDate ? termStart : signDate;
    return [
      {
        kind: "PAYMENT",
        title: "第 1 期租金",
        amount: parseAmount(rent),
        dueDate: new Date(from.getFullYear(), from.getMonth() + (from.getDate() <= 5 ? 0 : 1), 5),
        note: "合約寫每月 5 日前給付，這裡只排第 1 期",
      },
    ];
  }

  if (values.repay_method === "once") {
    const termText = toHalfWidth(values.term_months).trim();
    const term = /^\d{1,4}$/.test(termText) ? Number(termText) : 0;
    if (term < 1) return parsePaymentTermsToMilestones({ signDate });
    // 最後一個月沒有相當日時，以那個月的末日為準（民法 §121）。
    const lastDay = new Date(y, m + term + 1, 0).getDate();
    return [
      {
        kind: "PAYMENT",
        title: "到期還款",
        amount: parseAmount(values.amount),
        dueDate: new Date(y, m + term, Math.min(signDate.getDate(), lastDay)),
        note: "到期一次還清，金額只列本金，利息依年利率另計",
      },
    ];
  }

  if (repayDay != null) {
    const dayText = toHalfWidth(repayDay).trim();
    const day = /^\d{1,2}$/.test(dayText) ? Number(dayText) : 0;
    // 本息平均攤還，每期金額不是借款總額，所以留空。
    if (day < 1 || day > 31) return parsePaymentTermsToMilestones({ signDate });
    const lastDay = new Date(y, m + 2, 0).getDate();
    const termText = toHalfWidth(values.term_months).trim();
    const term = /^\d+$/.test(termText) && Number(termText) > 0 ? `共 ${Number(termText)} 期，` : "";
    return [
      {
        kind: "PAYMENT",
        title: "第 1 期還款",
        dueDate: new Date(y, m + 1, Math.min(day, lastDay)),
        note: `每月 ${day} 日還款，${term}金額請自行填寫`,
      },
    ];
  }

  // 委任（只有這份範本有 task、fee）：報酬在事務處理完畢後給付，用委任期間最後一天。
  const termEnd = (values.task ?? values.fee) != null ? parseTermDates(values.term)?.end : undefined;
  if (termEnd && termEnd >= signDate) {
    return [
      {
        kind: "PAYMENT",
        title: "報酬款",
        amount: parseAmount(values.fee),
        dueDate: termEnd,
        // 報酬留空時條文寫「報酬由雙方另行約定」，沒有寫處理完畢後給付。
        note: String(values.fee ?? "").trim()
          ? "合約寫事務處理完畢後給付，先排在委任期間最後一天"
          : "合約沒有寫付款日，先排在委任期間最後一天，請自行調整",
      },
    ];
  }

  const hasTerms = String(values.payment_terms ?? "").trim() !== "";
  return parsePaymentTermsToMilestones({
    paymentTerms: hasTerms ? values.payment_terms : values.milestones,
    totalAmount: parseAmount(values.amount || values.price || values.fee),
    signDate,
    deadlineDate: parseDateLoose(values.deadline),
  });
}
