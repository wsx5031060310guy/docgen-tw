// 快檢頁給使用者看的說明，以及接口新增的欄位。合約文字全部虛構，AI 與資料庫都是假的。
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  aiNotice,
  checkFailureMessage,
  formatTaipeiDate,
  formatTaipeiDateTime,
  requestCheck,
  shareFailedMessage,
  staleResultMessage,
  tooLongMessage,
} from "../lib/check-messages";

const db = vi.hoisted(() => ({
  create: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(async () => ({})),
  deleteMany: vi.fn(async () => ({ count: 1 })),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { sharedCheck: db } }));
vi.mock("@/components/TopNav", () => ({ TopNav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("@/lib/case-store", () => ({
  markOverdue: async () => ({ count: 0 }),
  listMilestonesNeedingReminder: async () => [],
}));
vi.mock("@/lib/webhooks", () => ({
  fireUserWebhook: async () => undefined,
  retryPendingWebhooks: async () => ({ retried: 0, succeeded: 0, gaveUp: 0 }),
}));

const { POST } = await import("../app/api/check-text/route");

const HAN = /[　-鿿＀-￯]/;
const INTERNAL = /rate limited|text too long|Failed to fetch|Unexpected token|OPENROUTER|JSON|HTTP/i;
const SECRET = "虛構甲方王大明應付虛構乙方";

let ip = 0;
const post = (body: unknown, from = `10.0.0.${++ip}`) =>
  POST(new Request("http://localhost/api/check-text", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": from },
    body: JSON.stringify(body),
  }));

const aiReply = (content: string) =>
  vi.fn(async () => Response.json({ choices: [{ message: { content } }] }));
const FINDING = JSON.stringify([{ title: "付款期限不明", detail: "沒有寫付款日。", level: "yellow" }]);

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("OPENROUTER_API_KEY", "");
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("測試不可連外"); }));
  logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  db.create.mockReset();
  db.findUnique.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 讓接口的假回應走一次畫面用的流程，回傳中英文說明。 */
async function shown(respond: () => Promise<Response>, chars = 500, usedAi = true) {
  vi.stubGlobal("fetch", vi.fn(respond));
  const r = await requestCheck({ text: "虛構合約" });
  if (r.ok) throw new Error("應該要失敗");
  return {
    zh: checkFailureMessage("zh-Hant", r.failure, { chars, usedAi }),
    en: checkFailureMessage("en", r.failure, { chars }),
  };
}
const html = (status: number) => async () => new Response("<html>An error</html>", { status });

describe("檢查失敗的說明", () => {
  it("413 得到有「50,000 字」與「分段」的中文說明", async () => {
    const { zh, en } = await shown(
      async () => Response.json({ error: "text too long (max 50,000 chars)" }, { status: 413 }), 50_001);
    expect(zh).toContain("50,000 字");
    expect(zh).toContain("50,001 字");
    expect(zh).toContain("分段");
    expect(en).toContain("50,001 characters");
    expect(en).toContain("50,000");
    expect(tooLongMessage("zh-Hant", 50_001)).toBe(zh);
  });

  it("429 寫出 37 秒，沒有秒數時不亂寫", async () => {
    const body = { error: "rate limited (5/min per IP)", retryAfter: 37 };
    const { zh, en } = await shown(async () => Response.json(body, { status: 429 }));
    expect(zh).toContain("37 秒");
    expect(en).toContain("37 seconds");

    const header = await shown(async () => new Response("", { status: 429, headers: { "retry-after": "37" } }));
    expect(header.zh).toContain("37 秒");
    for (const retryAfter of [null, "", " ", "soon", -1, 0]) {
      const { zh } = await shown(async () => Response.json({ retryAfter }, { status: 429 }));
      expect(zh, String(retryAfter)).toContain("1 分鐘");
      expect(zh).not.toMatch(/NaN|undefined|null/);
    }
  });

  it("逾時回網頁：有開 AI 才建議取消 AI", async () => {
    const { zh, en } = await shown(html(504));
    expect(zh).toContain("取消勾選「AI 補充檢查」");
    expect(en).toContain("too long");
    expect((await shown(html(504), 500, false)).zh).not.toContain("AI");
  });

  it.each([
    ["413", async () => Response.json({ error: "text too long (max 50,000 chars)" }, { status: 413 })],
    ["429", async () => Response.json({ error: "rate limited (5/min per IP)", retryAfter: 37 }, { status: 429 })],
    ["斷線", async () => { throw new TypeError("Failed to fetch"); }],
    ["504 網頁", html(504)],
    ["500", html(500)],
    ["400", async () => Response.json({ error: "text required" }, { status: 400 })],
    ["200 但不是結果", html(200)],
    ["200 但是 null", async () => new Response("null")],
  ] as [string, () => Promise<Response>][])("%s：中英文都看得懂，沒有內部字樣", async (_name, respond) => {
    const { zh, en } = await shown(respond);
    expect(zh).toMatch(HAN);
    expect(zh).not.toMatch(INTERNAL);
    expect(en).not.toMatch(HAN);
    expect(en).not.toMatch(INTERNAL);
    expect(zh).toMatch(/再按一次|再試|分段/);
    expect(en).toMatch(/again|one part/);
  });

  it("各種原因的說明不會混在一起", async () => {
    const all = [
      await shown(async () => { throw new TypeError("Failed to fetch"); }),
      await shown(html(504)), await shown(html(500)), await shown(html(429)), await shown(html(413)),
    ];
    expect(new Set(all.map((m) => m.zh)).size).toBe(5);
    expect(new Set(all.map((m) => m.en)).size).toBe(5);
    expect(all[0].zh).toContain("沒有連上網路");
  });

  it("成功時原樣交回結果", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ summary: { level: "red" }, chars: 4 })));
    expect(await requestCheck({ text: "虛構合約" })).toEqual({ ok: true, data: { summary: { level: "red" }, chars: 4 } });
  });

  it("英文提醒沒有中文字", () => {
    const en = [
      aiNotice("en", { findings: [], reason: "x" }), aiNotice("en", { findings: [], truncated: true }),
      shareFailedMessage("en"), staleResultMessage("en"),
    ];
    for (const message of en) expect(message).toMatch(/^[\x20-\x7e]+$/);
  });
});

describe("接口新增的欄位", () => {
  it.each([[20_001, true], [20_000, undefined]])("貼 %d 字，AI 截短標示是 %s", async (length, truncated) => {
    vi.stubEnv("OPENROUTER_API_KEY", "fake-key");
    const ai = aiReply(FINDING);
    vi.stubGlobal("fetch", ai);
    const res = await post({ text: "虛".repeat(length), llm: true });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.llm.findings).toHaveLength(1);
    expect(body.llm.truncated).toBe(truncated);
    const sent = JSON.stringify((ai.mock.calls as unknown[][])[0]);
    expect(sent.match(/虛/g)).toHaveLength(20_000);
    expect(aiNotice("zh-Hant", body.llm)).toBe(
      truncated ? "AI 只看了前 20,000 字，後面的內容只做了規則檢查" : null);
  });

  it("勾分享但沒有資料庫：標明沒有成功，原本的欄位都在", async () => {
    const text = "虛構合約，總價 5,000,000 元";
    const res = await post({ text, share: true });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.shareFailed).toBe(true);
    expect(body.shareId).toBeUndefined();
    expect(body).toMatchObject({ chars: text.length, llm: { findings: [] }, templateSuggestion: null });
    expect(body.summary.level).toBeTypeOf("string");
    expect(body.findings.length).toBeGreaterThan(0);
    expect(db.create).not.toHaveBeenCalled();
    expect(shareFailedMessage("zh-Hant")).toBe("分享連結沒有產生成功，合約沒有被保存；可以再按一次");
  });

  it("存檔出錯：標明沒有成功，紀錄裡沒有合約文字", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://fake");
    db.create.mockRejectedValue(Object.assign(new Error(`create({ text: "${SECRET}" })`), { code: "P1001" }));
    const body = await (await post({ text: SECRET, share: true })).json();
    expect(body.shareFailed).toBe(true);
    expect(body.shareId).toBeUndefined();
    expect(JSON.stringify(logged.mock.calls)).toContain("P1001");
    expect(JSON.stringify(logged.mock.calls)).not.toContain(SECRET);
  });

  it("存檔成功或沒勾分享：沒有失敗標示；沒勾就不寫資料庫", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://fake");
    const plain = await (await post({ text: SECRET })).json();
    expect(plain).not.toHaveProperty("shareFailed");
    expect(db.create).not.toHaveBeenCalled();

    db.create.mockResolvedValue({});
    const shared = await (await post({ text: SECRET, share: true })).json();
    expect(shared).not.toHaveProperty("shareFailed");
    const { data } = db.create.mock.calls[0][0];
    expect(data).toMatchObject({ id: shared.shareId, text: SECRET });
    expect(Math.round((data.expiresAt.getTime() - Date.now()) / 86_400_000)).toBe(30);
  });

  it("狀態碼與 error 英文字不變", async () => {
    const empty = await post({ text: " " });
    expect([empty.status, await empty.json()]).toEqual([400, { error: "text required" }]);
    const long = await post({ text: "虛".repeat(50_001) });
    expect([long.status, await long.json()]).toEqual([413, { error: "text too long (max 50,000 chars)" }]);
    expect((await post({ text: "虛".repeat(50_000) })).status).toBe(200);

    for (let i = 0; i < 5; i++) expect((await post({ text: "虛構", llm: true }, "10.1.1.1")).status).toBe(200);
    const limited = await post({ text: "虛構", llm: true }, "10.1.1.1");
    const body = await limited.json();
    expect(limited.status).toBe(429);
    expect(body.error).toBe("rate limited (5/min per IP)");
    expect(limited.headers.get("retry-after")).toBe(String(body.retryAfter));
  });
});

describe("AI 沒有完成", () => {
  const NOT_DONE = "AI 補充檢查這次沒有完成，下面只有本站規則檢查的結果";

  it.each([
    ["沒有設定", "", vi.fn(), "OPENROUTER_API_KEY not configured"],
    ["服務回錯誤，內容夾帶合約", "fake-key", vi.fn(async () => new Response(SECRET, { status: 429 })), "openrouter 429"],
    ["逾時", "fake-key", vi.fn(async () => { throw new DOMException(SECRET, "AbortError"); }), "timeout"],
    ["回一般文字", "fake-key", aiReply(`${SECRET}沒有問題`), "could not parse"],
    ["回壞掉的陣列", "fake-key", aiReply(`[${SECRET}]`), "parse failed"],
    ["回物件", "fake-key", aiReply(`{"a":"${SECRET}"}`), "not a JSON array"],
    ["每一筆都缺欄位", "fake-key", aiReply(`[{"title":"${SECRET}"}]`), "missing title or detail"],
  ])("%s：只說沒有完成，原因只進伺服器紀錄", async (_name, key, ai, cause) => {
    vi.stubEnv("OPENROUTER_API_KEY", key);
    vi.stubGlobal("fetch", ai);
    const res = await post({ text: SECRET, llm: true });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.llm.findings).toEqual([]);
    expect(body.llm.reason).toBeTypeOf("string");
    expect(body.llm.reason).not.toMatch(INTERNAL);
    expect(aiNotice("zh-Hant", body.llm)).toBe(NOT_DONE);
    expect(aiNotice("zh-Hant", body.llm)).not.toMatch(/OPENROUTER|JSON|HTTP/);
    const log = JSON.stringify(logged.mock.calls);
    expect(log).toContain(cause);
    expect(log).not.toContain(SECRET);
  });

  it("AI 看完沒有新發現，不算沒完成", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "fake-key");
    vi.stubGlobal("fetch", aiReply("[]"));
    const body = await (await post({ text: SECRET, llm: true })).json();
    expect(body.llm).toEqual({ findings: [] });
    expect(aiNotice("zh-Hant", body.llm)).toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("分享頁", () => {
  const createdAt = new Date("2026-12-26T17:30:00Z");
  const row = {
    text: SECRET, createdAt, findings: [],
    summary: { level: "green-info", reds: 0, yellows: 0, needsLawyer: false, oneliner: "虛構摘要" },
  };
  const render = async (expiresAt: string) => {
    vi.stubEnv("DATABASE_URL", "postgres://fake");
    vi.stubEnv("TZ", "UTC");
    expect(new Date().getTimezoneOffset()).toBe(0);
    db.findUnique.mockResolvedValue({ ...row, expiresAt: new Date(expiresAt) });
    const { default: Page } = await import("../app/shared/check/[id]/page");
    return renderToStaticMarkup(await Page({ params: Promise.resolve({ id: "abc" }) }));
  };

  it("伺服器用世界標準時間，畫面仍是台灣時間", async () => {
    const page = await render("2999-01-25T17:30:00Z");
    expect(page).toContain("2026/12/27 上午 1:30");
    expect(page).toContain("2999/1/26");
    expect(page).toContain("這份內容會在到期日後刪除");
    expect(page).not.toContain("不儲存內容");
  });

  it("過期頁的建立日期是台灣日期，而且不顯示合約", async () => {
    const page = await render("2020-01-01T00:00:00Z");
    expect(page).toContain("2026/12/27");
    expect(page).not.toContain(SECRET);
  });

  it("中午、半夜與跨年", () => {
    expect(formatTaipeiDateTime(new Date("2026-12-26T04:05:00Z"))).toBe("2026/12/26 下午 12:05");
    expect(formatTaipeiDateTime(new Date("2026-12-31T16:00:00Z"))).toBe("2027/1/1 上午 12:00");
    expect(formatTaipeiDate(new Date("2026-12-31T15:59:59Z"))).toBe("2026/12/31");
  });

  it("每日排程真的會刪掉到期的分享，頁面才可以說會刪除", async () => {
    vi.stubEnv("CRON_SECRET", "fake-cron");
    const { GET } = await import("../app/api/cron/reminders/route");
    const res = await GET(new Request("http://localhost/api/cron/reminders", { headers: { authorization: "Bearer fake-cron" } }));
    expect(res.status).toBe(200);
    expect(db.deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: expect.any(Date) } } });
    expect((await res.json()).log).toContain("purged 1 expired shared checks");
  });
});
