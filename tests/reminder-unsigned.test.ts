import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Flags = { remindedD7: boolean; remindedD1: boolean; remindedD0: boolean; remindedD1p: boolean };
type Contract = Record<string, unknown> & { signingStatus: string; templateId: string | null };
type Row = Flags & {
  id: string; contractId: string; title: string; kind: string; amount: number | null;
  status: string; dueDate: Date; contract: Contract;
};
type FindArgs = {
  where: { status: { in: string[] }; dueDate: { gte: Date; lte: Date } };
  include: { contract: { select: Record<string, boolean> } };
};
type UpdateManyArgs = { where: { status: string; dueDate: { lt: Date } }; data: Partial<Row> };

const db = vi.hoisted(() => ({ rows: [] as unknown[], update: vi.fn() }));
const mail = vi.hoisted(() => ({ sendEmail: vi.fn() }));
const hooks = vi.hoisted(() => ({ fireUserWebhook: vi.fn(), retryPendingWebhooks: vi.fn() }));
vi.mock("@/lib/mailgun", () => mail);
vi.mock("@/lib/webhooks", () => hooks);
// 假資料庫照查詢條件與 select 回資料：沒有 select 的欄位，程式就拿不到。
vi.mock("@/lib/prisma", () => ({
  prisma: {
    sharedCheck: { deleteMany: async () => ({ count: 0 }) },
    milestone: {
      findMany: async ({ where, include }: FindArgs) =>
        (db.rows as Row[])
          .filter((r) => where.status.in.includes(r.status) && r.dueDate >= where.dueDate.gte && r.dueDate <= where.dueDate.lte)
          .map((r) => ({
            ...r,
            contract: Object.fromEntries(Object.keys(include.contract.select).map((key) => [key, r.contract[key]])),
          })),
      updateMany: async ({ where, data }: UpdateManyArgs) => {
        const hit = (db.rows as Row[]).filter((r) => r.status === where.status && r.dueDate < where.dueDate.lt);
        hit.forEach((r) => Object.assign(r, data));
        return { count: hit.length };
      },
      update: db.update,
    },
  },
}));

import { GET } from "@/app/api/cron/reminders/route";
import { isContractConcluded } from "@/lib/case-store";

const EMAIL = "recipient@example.test";
const NAME = "王測試";
const NO_FLAGS: Flags = { remindedD7: false, remindedD1: false, remindedD0: false, remindedD1p: false };
const dueOn = (day: string) => new Date(`${day}T00:00:00Z`); // 正式站（UTC）存到期日的樣子

function seed(signingStatus: string, day: string, templateId: string | null = "freelance"): Row {
  const row: Row = {
    id: "m1", contractId: "c1", title: "簽約款 30%", kind: "PAYMENT", amount: 30000,
    status: "PENDING", dueDate: dueOn(day), ...NO_FLAGS,
    contract: {
      id: "c1", recipientEmail: EMAIL, recipientName: NAME, signingToken: "tok", values: {},
      templateId, uid: "owner-1", signingStatus,
    },
  };
  db.rows = [row];
  return row;
}

/** 在台灣時間某天早上 9 點跑一次排程。 */
async function runAt(day: string) {
  vi.setSystemTime(new Date(`${day}T09:00:00+08:00`));
  const res = await GET(new Request("http://localhost/api/cron/reminders", {
    headers: { authorization: "Bearer test-only" },
  }));
  expect(res.status).toBe(200);
  return (await res.json()) as { ok: boolean; sent: number; skipped: number; log: string[] };
}

const flagsOf = ({ remindedD7, remindedD1, remindedD0, remindedD1p }: Row): Flags =>
  ({ remindedD7, remindedD1, remindedD0, remindedD1p });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("CRON_SECRET", "test-only");
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("測試不可連外"); }));
  mail.sendEmail.mockReset().mockResolvedValue({ ok: true });
  hooks.fireUserWebhook.mockReset().mockResolvedValue(undefined);
  hooks.retryPendingWebhooks.mockReset().mockResolvedValue({ retried: 0, succeeded: 0, gaveUp: 0 });
  db.update.mockReset().mockImplementation(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) =>
    Object.assign((db.rows as Row[]).find((r) => r.id === where.id)!, data));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const PLEASE = "請於到期日前完成處理。如已完成請通知對方。";
const LATE = "此項已逾原訂期限 1 日。若已處理請忽略本通知；如有疑慮請與對方聯繫。";
// 到期日固定 2026-12-31；主旨與說明是改動前的原文。
const BUCKETS = [
  { name: "7 天前", today: "2026-12-24", flag: "remindedD7", subject: "[DocGen TW] 簽約款 30% 將於 7 日後到期（2026/12/31）", note: PLEASE, event: { type: "milestone.due", bucket: "D7" } },
  { name: "1 天前", today: "2026-12-30", flag: "remindedD1", subject: "[DocGen TW] 簽約款 30% 明日到期（2026/12/31）", note: PLEASE, event: { type: "milestone.due", bucket: "D1" } },
  { name: "當天", today: "2026-12-31", flag: "remindedD0", subject: "[DocGen TW] 簽約款 30% 今日到期（2026/12/31）", note: PLEASE, event: { type: "milestone.due", bucket: "D0" } },
  { name: "逾期 1 天", today: "2027-01-01", flag: "remindedD1p", subject: "[DocGen TW] 簽約款 30% 已逾期 1 日（原定 2026/12/31）", note: LATE, event: { type: "milestone.overdue", amount: 30000 } },
] as const;

describe.each([["UTC", 0], ["Asia/Taipei", -480]])("提醒信只寄給已成立的合約，伺服器時區 %s", (tz, offset) => {
  beforeEach(() => {
    vi.stubEnv("TZ", tz);
    expect(new Date("2026-12-31T00:00:00Z").getTimezoneOffset()).toBe(offset); // 時區真的有換
  });

  it("狀態等待對方簽署、到期日昨天，寄出 0 封", async () => {
    seed("AWAITING_RECIPIENT", "2026-12-30");
    const body = await runAt("2026-12-31");
    expect(mail.sendEmail).toHaveBeenCalledTimes(0);
    expect(body).toMatchObject({ ok: true, sent: 0, skipped: 1 });
  });

  describe.each(["UNSIGNED", "SENDER_SIGNED", "AWAITING_RECIPIENT"])("雙方合約 %s", (status) => {
    it.each(BUCKETS)("$name：不寄、不打勾，擁有者的事件通知照送", async ({ today, event }) => {
      const row = seed(status, "2026-12-31");
      const body = await runAt(today);
      expect(mail.sendEmail).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
      expect(flagsOf(row)).toEqual(NO_FLAGS);
      expect(hooks.fireUserWebhook).toHaveBeenCalledExactlyOnceWith("owner-1", {
        milestoneId: "m1", contractId: "c1", title: "簽約款 30%", dueDate: "2026/12/31", ...event,
      });
      expect(body).toMatchObject({ sent: 0, skipped: 1 });
      expect(body.log).toContain("m=m1 skipped: not signed yet");
      expect(JSON.stringify(body)).not.toContain(EMAIL);
      expect(JSON.stringify(body)).not.toContain(NAME);
    });
  });

  it.each(BUCKETS)("FULLY_SIGNED $name：收件人、主旨、內文不變，並打勾", async ({ today, flag, subject, note, event }) => {
    const row = seed("FULLY_SIGNED", "2026-12-31");
    expect(await runAt(today)).toMatchObject({ sent: 1, skipped: 0 });
    expect(mail.sendEmail).toHaveBeenCalledExactlyOnceWith({
      to: EMAIL,
      subject,
      text:
        "您好 王測試，\n\n這是來自 DocGen TW 的自動提醒：\n\n" +
        "項目：簽約款 30%\n類型：PAYMENT\n到期日：2026/12/31\n金額：NT$ 30,000\n\n" +
        "合約：https://docgen-tw.vercel.app/contracts/c1/sign?token=tok\n\n" +
        `${note}\n\n— DocGen TW 自動通知（請勿直接回覆）`,
    });
    expect(flagsOf(row)).toEqual({ ...NO_FLAGS, [flag]: true });
    expect(hooks.fireUserWebhook).toHaveBeenCalledExactlyOnceWith("owner-1", {
      milestoneId: "m1", contractId: "c1", title: "簽約款 30%", dueDate: "2026/12/31", ...event,
    });
    // 同一天重跑不會再寄
    expect(await runAt(today)).toMatchObject({ sent: 0, skipped: 1 });
    expect(mail.sendEmail).toHaveBeenCalledTimes(1);
  });

  it.each(["dunning", "cert-mail"])("單方文件 %s：自己簽完照常寄，還沒簽不寄", async (templateId) => {
    seed("AWAITING_RECIPIENT", "2026-12-30", templateId);
    expect(await runAt("2026-12-31")).toMatchObject({ sent: 1 });
    expect(mail.sendEmail).toHaveBeenCalledTimes(1);

    const unsigned = seed("UNSIGNED", "2026-12-30", templateId);
    expect(await runAt("2026-12-31")).toMatchObject({ sent: 0, skipped: 1 });
    expect(mail.sendEmail).toHaveBeenCalledTimes(1);
    expect(flagsOf(unsigned)).toEqual(NO_FLAGS);
  });

  it("12/30 還沒簽、1/2 簽完、1/5 到期：1/2 以前 0 封，1/4 寄「明日到期」一封", async () => {
    const row = seed("AWAITING_RECIPIENT", "2027-01-05");
    // 12/29 是 7 天前的提醒日；還沒簽，之後也不補寄
    for (const day of ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]) await runAt(day);
    expect(mail.sendEmail).not.toHaveBeenCalled();
    row.contract.signingStatus = "FULLY_SIGNED";
    for (const day of ["2027-01-02", "2027-01-03"]) await runAt(day);
    expect(mail.sendEmail).not.toHaveBeenCalled();
    await runAt("2027-01-04");
    expect(mail.sendEmail).toHaveBeenCalledTimes(1);
    expect(mail.sendEmail.mock.calls[0][0]).toMatchObject({
      to: EMAIL, subject: "[DocGen TW] 簽約款 30% 明日到期（2027/1/5）",
    });
    expect(flagsOf(row)).toEqual({ ...NO_FLAGS, remindedD1: true });
  });
});

it("跳過寄信時，等擁有者的事件通知送完才回應", async () => {
  let delivered = false;
  hooks.fireUserWebhook.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    delivered = true;
  });
  seed("AWAITING_RECIPIENT", "2026-12-30");
  await runAt("2026-12-31");
  expect(delivered).toBe(true);
});

it.each([
  ["FULLY_SIGNED", "retired-template", true],
  ["FULLY_SIGNED", null, true],
  ["AWAITING_RECIPIENT", "retired-template", false],
  ["AWAITING_RECIPIENT", null, false],
])("找不到範本時照雙方合約處理：%s、%s → %s", (signingStatus, templateId, expected) => {
  expect(isContractConcluded({ signingStatus, templateId })).toBe(expected);
});
