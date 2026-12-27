import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Order = { id: string; status: string; paymentDate: Date; amount: number };
type OrderWhere = { status: string; paymentDate: { gte: Date } };

const db = vi.hoisted(() => ({
  billingProfile: { findMany: vi.fn() },
  usage: { findMany: vi.fn() },
  order: { findMany: vi.fn(), aggregate: vi.fn() },
  contract: { count: vi.fn() },
}));
const page = vi.hoisted(() => ({ states: null as unknown[] | null }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/components/TopNav", () => ({ TopNav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
// 後台頁在 effect 裡才抓資料；伺服器渲染不跑 effect，所以依序把前幾個 state 換成假資料。
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("key=test-admin") }));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useState: (init: unknown) => (page.states?.length ? [page.states.shift(), () => undefined] : react.useState(init)),
  };
});

import AdminPage from "@/app/admin/page";
import { GET } from "@/app/api/admin/usage/route";
import { taipeiDaysBetween } from "@/lib/taipei-days";

const taipei = (text: string) => new Date(`${text}+08:00`);
const order = (id: string, paymentDate: Date, status = "PAID"): Order => ({ id, status, paymentDate, amount: 100 });
const queries = [
  db.billingProfile.findMany, db.usage.findMany, db.order.findMany, db.order.aggregate, db.contract.count,
];

/** 假的訂單表：照查詢條件真的過濾記憶體裡的資料。 */
function seedOrders(rows: Order[]) {
  const match = (where: OrderWhere) =>
    rows.filter((r) => r.status === where.status && r.paymentDate >= where.paymentDate.gte);
  db.order.findMany.mockImplementation(async ({ where }: { where: OrderWhere }) => match(where));
  db.order.aggregate.mockImplementation(async ({ where }: { where: OrderWhere }) => {
    const hit = match(where);
    return { _count: hit.length, _sum: { amount: hit.reduce((sum, r) => sum + r.amount, 0) } };
  });
}

async function usageAt(now: string) {
  vi.useFakeTimers({ now: taipei(now) });
  const res = await GET(new Request("https://example.test/api/admin/usage?key=test-admin"));
  expect(res.status).toBe(200);
  return res.json();
}
const queriedStart = () => (db.order.findMany.mock.calls[0][0].where as OrderWhere).paymentDate.gte.toISOString();

beforeEach(() => {
  queries.forEach((q) => q.mockReset());
  db.billingProfile.findMany.mockResolvedValue([]);
  db.usage.findMany.mockResolvedValue([]);
  db.contract.count.mockResolvedValue(0);
  seedOrders([]);
  vi.stubEnv("ADMIN_KEY", "test-admin");
  vi.stubEnv("DATABASE_URL", "postgres://example.test/fake");
});
afterEach(() => {
  page.states = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe.each([["UTC", 0], ["Asia/Taipei", -480], ["America/Los_Angeles", 480]])("時區 %s", (tz, offset) => {
  beforeEach(() => {
    vi.stubEnv("TZ", tz);
    expect(new Date("2026-12-31T00:00:00Z").getTimezoneOffset()).toBe(offset); // 時區真的有換
  });

  it.each([
    ["2026-12-31T23:50:00", "2026-12", "2026-11-30T16:00:00.000Z"],
    ["2027-01-01T00:10:00", "2027-01", "2026-12-31T16:00:00.000Z"],
    ["2027-01-01T08:30:00", "2027-01", "2026-12-31T16:00:00.000Z"],
    ["2027-02-01T00:10:00", "2027-02", "2027-01-31T16:00:00.000Z"],
  ])("台灣時間 %s，月份是 %s，查訂單的起點是 %s", async (now, month, start) => {
    const body = await usageAt(now);
    expect(queriedStart()).toBe(start);
    expect(body.month).toBe(month);
    expect(db.usage.findMany.mock.calls[0][0].where).toEqual({ month });
  });

  it("12/31 23:59:59 付款的不在 1 月，1/1 00:00:00 付款的在 1 月；近 30 日照舊往回算 30 天", async () => {
    seedOrders([
      order("超過 30 天", taipei("2026-12-02T08:29:59")),
      order("剛好 30 天", taipei("2026-12-02T08:30:00")),
      order("12 月最後一秒", taipei("2026-12-31T23:59:59")),
      order("1 月第一秒", taipei("2027-01-01T00:00:00")),
      order("1 月早上", taipei("2027-01-01T07:00:00")),
      order("未付款", taipei("2027-01-01T07:00:00"), "PENDING"),
    ]);
    const body = await usageAt("2027-01-01T08:30:00");
    expect(body.paidOrdersThisMonth.map((o: Order) => o.id)).toEqual(["1 月第一秒", "1 月早上"]);
    expect(body.stats).toMatchObject({ paidOrdersLast30: 4, revenueLast30Ntd: 400 });
  });

  it.each([
    ["2026-12-31T00:10:00", 1],
    ["2026-12-31T09:00:00", 1],
    ["2026-12-31T20:30:00", 1],
    ["2026-12-31T23:50:00", 1],
    ["2027-01-01T00:10:00", 2],
  ])("到期日 2026-12-30，台灣時間 %s 逾期 %i 天", (now, days) => {
    // 正式站（UTC）存的是台灣早上 8 點，開發機存的是台灣 0 點，結果要一樣
    expect(taipeiDaysBetween(new Date("2026-12-30T00:00:00Z"), taipei(now))).toBe(days);
    expect(taipeiDaysBetween(taipei("2026-12-30T00:00:00"), taipei(now))).toBe(days);
    expect(renderPage(now)).toContain(`原訂 2026/12/30 · 已逾 ${days} 日`);
  });

  it("後台頁的付款日、投遞時間、轉介日期都用台灣時區", () => {
    const text = renderPage("2027-01-01T09:00:00");
    expect(text).toContain("NT$ 299 · 2027/1/1"); // 台灣 1/1 00:30 付款
    expect(text).toMatch(/12 ms\|+[^|]*12:40:00/); // 台灣 00:40 投遞
    expect(text).toContain("|2027/1/2|"); // 台灣 1/2 00:50 轉介
  });
});

it("查詢當下剛好跨月，月份與起點仍用同一個時間", async () => {
  const RealDate = Date;
  const start = taipei("2026-12-31T23:59:59").getTime();
  let tick = 0;
  // 每取一次現在時間就往前 1 秒：第一次是 12/31 23:59:59，第二次已是 1 月
  vi.stubGlobal("Date", class extends RealDate {
    constructor(...args: [] | [number | string | Date]) {
      super(args.length ? args[0] : start + 1000 * tick++);
    }
  });
  const res = await GET(new Request("https://example.test/api/admin/usage?key=test-admin"));
  expect((await res.json()).month).toBe("2026-12");
  expect(queriedStart()).toBe("2026-11-30T16:00:00.000Z");
});

it.each(["", "?key=wrong"])("沒有管理權限（%s）會擋下，沒有查任何資料", async (query) => {
  const res = await GET(new Request(`https://example.test/api/admin/usage${query}`));
  expect(res.status).toBe(401);
  await expect(res.json()).resolves.toEqual({ error: "unauthorised" });
  queries.forEach((q) => expect(q).not.toHaveBeenCalled());
});

/** 後台頁的純文字，標籤換成 |。 */
function renderPage(now: string) {
  vi.useFakeTimers({ now: taipei(now) });
  page.states = [
    {
      stats: { cases: 0, contracts: 0, milestones: 1, overdueCount: 1, outstandingNtd: 0 },
      overdueMilestones: [{
        id: "m1", kind: "PAYMENT", title: "尾款", amount: 1000, dueDate: "2026-12-30T00:00:00.000Z", contract: null,
      }],
      recentContracts: [], recentCases: [],
    },
    [{
      id: "r1", name: "測試", email: "referral@example.test", phone: null, city: null, topic: null, budget: null,
      description: "測試", status: "NEW", createdAt: "2027-01-01T16:50:00.000Z",
    }],
    {
      month: "2027-01",
      stats: {
        proActive: 0, proExpired: 0, totalUidsWithProfile: 0, totalContracts: 0,
        paidOrdersLast30: 1, revenueLast30Ntd: 299, conversionPct: 0,
      },
      topUsageThisMonth: [],
      paidOrdersThisMonth: [{
        id: "o1", merchantTradeNo: "T1", planCode: "PRO", buyerEmail: "buyer@example.test", amount: 299,
        paymentDate: "2026-12-31T16:30:00.000Z", uid: null,
      }],
    },
    {
      fails24h: 0,
      deliveries: [{
        id: "w1", uid: "u1", event: "test", url: "https://example.test/hook", status: 200, ok: true,
        durationMs: 12, reason: null, createdAt: "2026-12-31T16:40:00.000Z",
      }],
    },
  ];
  return renderToStaticMarkup(createElement(AdminPage)).replace(/<[^>]*>/g, "|");
}
