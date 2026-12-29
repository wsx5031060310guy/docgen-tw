/** Stable field ordering keeps the same filled form's id after a tab reload. */
export function submissionContent(input: {
  templateId: string;
  values: Record<string, string>;
  recipientName?: string | null;
  recipientEmail?: string | null;
  autoMilestones?: boolean | null;
}): string {
  const values = Object.fromEntries(Object.entries(input.values).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify({
    templateId: input.templateId,
    values,
    recipientName: input.recipientName ?? null,
    recipientEmail: input.recipientEmail ?? null,
    autoMilestones: input.autoMilestones ?? null,
  });
}

export type DraftLink = { id: string; token: string };
type Submission = { content: string; id: string; createdAt: number; draft: DraftLink | null };

const KEY = "docgen:contract-submission";
const KEEP_MS = 10 * 60_000;
// 瀏覽器不給存或存滿時仍要能送出，同一頁重按也要是同一個編號。
let inMemory: Submission | null = null;

function saved(): Submission | null {
  try {
    return inMemory ?? (JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as Submission | null);
  } catch {
    return inMemory;
  }
}

/**
 * 同一份內容 10 分鐘內重送用同一個編號，伺服器才認得出是同一次。
 * 草稿憑證跟著編號存：重新整理後草稿已顯示「用過」，仍要帶著它才查得到剛建立的那一份。
 */
export function pendingSubmission(content: string, draft: DraftLink | null): { id: string; draft: DraftLink | null } {
  const prior = saved();
  const age = Date.now() - Number(prior?.createdAt);
  if (prior?.content === content && typeof prior.id === "string" && age >= 0 && age < KEEP_MS) {
    return { id: prior.id, draft: draft ?? prior.draft ?? null };
  }
  const next: Submission = { content, id: crypto.randomUUID(), createdAt: Date.now(), draft };
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(next));
    inMemory = null;
  } catch {
    inMemory = next;
  }
  return { id: next.id, draft };
}

export function forgetSubmission() {
  inMemory = null;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch { /* 本來就沒存進去 */ }
}
