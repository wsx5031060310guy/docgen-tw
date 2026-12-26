import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = { status: string; dueDate: Date };
type Where = { status?: unknown; dueDate?: { lt?: Date } };

const db = vi.hoisted(() => ({ updateMany: vi.fn() }));
const page = vi.hoisted(() => ({ data: null as unknown }));
vi.mock("@/lib/prisma", () => ({ prisma: { milestone: { updateMany: db.updateMany } } }));
vi.mock("@/components/TopNav", () => ({ TopNav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
// 案件頁在 effect 裡才抓資料；伺服器渲染不跑 effect，所以直接把第一個 state 換成假案件。
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  let calls = 0;
  return {
    ...react,
    use: () => { calls = 0; return { id: "k1" }; },
    useState: (init: unknown) => (calls++ === 0 ? [page.data, () => undefined] : react.useState(init)),
  };
});

import CaseDetailPage from "@/app/cases/[id]/page";
import { markOverdue } from "@/lib/case-store";

const taipei = (text: string) => new Date(`${text}+08:00`);
const dueOn = (day: string) => new Date(`${day}T00:00:00Z`); // 正式站（UTC）存到期日的樣子

/** 假的 updateMany：照查詢條件真的去改記憶體裡的資料。 */
function seedRows(rows: Row[]) {
  db.updateMany.mockImplementation(async ({ where, data }: { where: Where; data: Partial<Row> }) => {
    const hit = rows.filter((r) => r.status === where.status && r.dueDate < where.dueDate!.lt!);
    hit.forEach((r) => Object.assign(r, data));
    return { count: hit.length };
  });
  return rows;
}

async function statusAt(now: string, dueDate: Date) {
  const [row] = seedRows([{ status: "PENDING", dueDate }]);
  await markOverdue(taipei(now));
  return row.status;
}

beforeEach(() => {
  db.updateMany.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each([["UTC", 0], ["Asia/Taipei", -480], ["America/Los_Angeles", 480]])("markOverdue，伺服器時區 %s", (tz, offset) => {
  beforeEach(() => {
    vi.stubEnv("TZ", tz);
    expect(new Date("2026-12-31T00:00:00Z").getTimezoneOffset()).toBe(offset); // 時區真的有換
  });

  it("現在是台灣 2026-12-31 早上 9 點，到期日 2026-12-31 的付款不會被標成逾期", async () => {
    expect(await statusAt("2026-12-31T09:00:00", dueOn("2026-12-31"))).toBe("PENDING");
  });

  it.each([
    ["2026-12-31T00:00:00", "PENDING"],
    ["2026-12-31T09:00:00", "PENDING"],
    ["2026-12-31T23:59:59.999", "PENDING"],
    ["2027-01-01T00:00:00", "OVERDUE"],
  ])("12 月 31 日到期，台灣 %s 是 %s", async (now, expected) => {
    expect(await statusAt(now, dueOn("2026-12-31"))).toBe(expected);
    // 開發機（台灣時區）存的是台灣當天 0 點，結果要一樣
    expect(await statusAt(now, taipei("2026-12-31T00:00:00"))).toBe(expected);
  });

  it.each(["2026-12-31T00:00:00", "2026-12-31T09:00:00", "2026-12-31T23:59:00"])(
    "12 月 30 日到期，台灣 %s 已逾期", async (now) => {
      expect(await statusAt(now, dueOn("2026-12-30"))).toBe("OVERDUE");
    });

  it("查詢只包含待辦的項目，已完成與已取消的不會被改", async () => {
    const dueDate = dueOn("2026-12-01");
    const rows = seedRows(["PENDING", "DONE", "CANCELLED", "OVERDUE"].map((status) => ({ status, dueDate })));
    await expect(markOverdue(taipei("2026-12-31T09:00:00"))).resolves.toEqual({ count: 1 });
    expect(rows.map((r) => r.status)).toEqual(["OVERDUE", "DONE", "CANCELLED", "OVERDUE"]);
    expect(db.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { status: "PENDING", dueDate: { lt: taipei("2026-12-31T00:00:00") } },
      data: { status: "OVERDUE" },
    });
  });
});

describe("案件頁", () => {
  const milestone = (title: string, day: string, status = "PENDING") => ({
    id: title, kind: "PAYMENT", title, amount: 1000, dueDate: `${day}T00:00:00.000Z`, status, doneAt: null, note: null,
  });
  const contract = (templateId: string | null, values: unknown, signingStatus = "AWAITING_RECIPIENT", milestones: unknown[] = []) => ({
    id: `c-${templateId}`, templateId, values, signingStatus, expiryDate: null, createdAt: "2026-12-01T00:00:00Z", milestones,
  });

  /** 每張卡片（或每筆追蹤項目）的純文字。 */
  function render(contracts: unknown[], split: string, now = "2026-12-31T09:00:00") {
    vi.useFakeTimers({ now: taipei(now) });
    page.data = {
      id: "k1", title: "測試案件", clientName: null, counterparty: null, notes: null, status: "OPEN",
      createdAt: "2026-12-01T00:00:00Z", attachments: [], contracts,
    };
    const element: ReactNode = createElement(CaseDetailPage, { params: Promise.resolve({ id: "k1" }) });
    expect(isValidElement(element)).toBe(true);
    return renderToStaticMarkup(element).split(split).slice(1).map((html) => html.replace(/<[^>]*>/g, "|"));
  }
  const cards = (contracts: unknown[]) => render(contracts, "<article");

  it("標題用中文名稱，下面列出雙方稱呼與姓名", () => {
    const [a, b, custom, unknown, none] = cards([
      contract("freelance", { party_a_name: "好好有限公司", party_b_name: "陳設計" }),
      contract("freelance", { party_a_name: "好好有限公司", party_b_name: "  " }),
      contract("custom", { title: "社群代操服務契約", party_a_name: "甲公司" }),
      contract("retired-template", { party_b_name: "林測試" }),
      contract(null, null),
    ]);
    expect(a).toContain("|接案 / 承攬合約|");
    expect(a).toContain("|定作人：好好有限公司　承攬人：陳設計|");
    expect(b).toContain("|定作人：好好有限公司|");
    expect(b).not.toContain("承攬人：");
    expect(custom).toContain("|社群代操服務契約|");
    expect(unknown).toContain("|電子合約|");
    expect(unknown).toContain("|乙方：林測試|");
    expect(none).toContain("|電子合約|");
    expect([a, b, custom, unknown, none].join()).not.toMatch(/freelance|retired-template|custom/);
  });

  it("單方文件簽名後顯示已完成，其他狀態不變", () => {
    const [signed, unsigned, two] = cards([
      contract("dunning", {}), contract("dunning", {}, "UNSIGNED"), contract("nda", {}),
    ]);
    expect(signed).toContain("|已完成（單方文件）|");
    expect(unsigned).toContain("|未簽|");
    expect(two).toContain("|待對方簽|");
  });

  it.each(["UTC", "Asia/Taipei", "America/Los_Angeles"])("昨天、今天、明天到期的顯示（瀏覽器時區 %s）", (tz) => {
    vi.stubEnv("TZ", tz);
    for (const now of ["2026-12-31T00:00:00", "2026-12-31T09:00:00", "2026-12-31T23:59:00"]) {
      const [yesterday, today, early, tomorrow, cancelled] = render([contract("nda", {}, "FULLY_SIGNED", [
        milestone("昨天", "2026-12-30"), milestone("今天", "2026-12-31"),
        milestone("今天但舊資料已標逾期", "2026-12-31", "OVERDUE"), milestone("明天", "2027-01-01"),
        milestone("取消", "2026-12-01", "CANCELLED"),
      ])], 'class="dg-case-milestone-item"', now);
      expect(yesterday).toContain("已逾 1 日");
      expect(yesterday).toContain("|逾期|");
      expect(yesterday).toContain("催款");
      for (const text of [today, early]) {
        expect(text).toContain("2026/12/31");
        expect(text).toContain("今天到期");
        expect(text).toContain("|待辦|");
        expect(text).not.toMatch(/催款|\|逾期\||還剩 0/);
      }
      expect(tomorrow).toContain("還剩 1 日");
      expect(tomorrow).not.toContain("催款");
      expect(cancelled).toContain("|已取消|");
      expect(cancelled).not.toContain("催款");
    }
  });
});
