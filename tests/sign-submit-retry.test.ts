import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SignClient from "@/app/contracts/[id]/sign/SignClient";
import { GET as signFetch } from "@/app/api/contracts/[id]/sign-fetch/route";
import { POST as recipientSign } from "@/app/api/contracts/[id]/recipient-sign/route";
import { createContract, findContractById, type StoredContract } from "@/lib/contract-store";
import { contractSignStrings } from "@/lib/i18n/pages/contract-sign";
import { notifyFullySigned } from "@/lib/notify";
import {
  ALREADY_SIGNED_CODE,
  checkSignStatus,
  signNotice,
  STATUS_TIMEOUT_MS,
  SUBMIT_TIMEOUT_MS,
  submitSignature,
} from "@/lib/sign-submit";

// 專案測試環境沒有 DOM。這裡只換掉 SignClient 用到的三個 hook，
// 就能直接按元件上的按鈕，看按完之後畫面留下什麼。
const ui = vi.hoisted(() => ({ states: [] as unknown[], cursor: 0, pathname: "/contracts/demo/sign", after: [] as (() => Promise<void>)[] }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useEffect: () => {},
  useRef: (initial: unknown) => {
    const slot = ui.cursor++;
    return (ui.states[slot] ??= { current: initial });
  },
  useState: (initial: unknown) => {
    const slot = ui.cursor++;
    if (!(slot in ui.states)) ui.states[slot] = typeof initial === "function" ? initial() : initial;
    return [ui.states[slot], (next: unknown) => {
      ui.states[slot] = typeof next === "function" ? next(ui.states[slot]) : next;
    }];
  },
}));
vi.mock("next/navigation", () => ({ usePathname: () => ui.pathname, useRouter: () => ({ push: () => {} }) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<void>) => { ui.after.push(task); },
}));
vi.mock("@/lib/notify", () => ({ notifyFullySigned: vi.fn(async () => {}) }));
vi.mock("@/lib/webhooks", () => ({ fireUserWebhook: vi.fn(async () => {}) }));
vi.mock("@/lib/services/signing_service", () => ({
  persistSignaturePng: async (_name: string, png: string) => ({ url: png, sha256: `hash-of-${png}` }),
}));

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const PROGRAM_TEXT = /Failed to fetch|Unexpected token|TypeError|SyntaxError|undefined|null|\[object/;
const SIGNED_AT = "2026-12-26T03:04:05.000Z";
const link = { id: "demo", token: "abc" };
const submission = { ...link, signature: "sig", recipientName: "王小明", recipientEmail: "ming@example.test" };
const zh = contractSignStrings["zh-Hant"];
const en = contractSignStrings.en;

type Reply = () => Response | Promise<Response>;
const json = (body: unknown, status = 200): Reply => () => Response.json(body, { status });
const html = (status: number): Reply => () => new Response("<html>Gateway</html>", { status, headers: { "content-type": "text/html" } });
const offline: Reply = () => Promise.reject(new TypeError("Failed to fetch"));
const hang: Reply = () => new Promise<Response>(() => {});
const signedStatus = json({ signingStatus: "FULLY_SIGNED", fullySigned: true, recipientSignedAt: SIGNED_AT, recipientEmail: "first@example.test" });
const pendingStatus = json({ signingStatus: "AWAITING_RECIPIENT" });
const alreadySigned = json({ error: "本合約已完成簽署", code: ALREADY_SIGNED_CODE }, 403);

/** 假網路：分開回答送出與查狀態，並記下每次呼叫。 */
function network(submit: Reply, status: Reply) {
  const calls: string[] = [];
  const server = { submit, status, calls, count: (kind: string) => calls.filter((call) => call === kind).length };
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    const isSubmit = (init.method ?? "GET") !== "GET";
    expect(url).toContain(isSubmit ? "/api/contracts/demo/recipient-sign" : "/api/contracts/demo/sign-fetch?token=abc");
    calls.push(isSubmit ? "submit" : "status");
    return isSubmit ? server.submit() : server.status();
  });
  return server;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("送出簽名後的結果", () => {
  it("送出丟出 TypeError: Failed to fetch，查狀態是已完成，結果是完成畫面", async () => {
    const server = network(offline, signedStatus);
    const outcome = await submitSignature(submission);
    expect(outcome).toEqual({ kind: "signed", signedAt: SIGNED_AT, recipientEmail: "first@example.test" });
    expect(signNotice(outcome, "zh-Hant")).toBeNull();
    expect(server.calls).toEqual(["submit", "status"]);
  });

  it.each<[string, Reply, Reply, string, string, boolean, string[]]>([
    ["斷線且狀態未完成", offline, pendingStatus, zh.notSigned, en.notSigned, false, ["submit", "status"]],
    ["斷線且查不到狀態", offline, offline, zh.statusUnknown, en.statusUnknown, true, ["submit", "status"]],
    ["504 回網頁且狀態未完成", html(504), pendingStatus, zh.notSigned, en.notSigned, false, ["submit", "status"]],
    ["500 回資料且狀態未完成", json({ error: "Database timeout" }, 500), pendingStatus, zh.notSigned, en.notSigned, false, ["submit", "status"]],
    ["200 回網頁且狀態也回網頁", html(200), html(200), zh.statusUnknown, en.statusUnknown, true, ["submit", "status"]],
    ["403 連結無效", json({ error: "簽署連結無效或已過期" }, 403), signedStatus, "簽署連結無效或已過期", "The signing link is invalid or has expired.", false, ["submit"]],
    ["400 信箱錯誤", json({ error: "電子郵件格式不正確" }, 400), signedStatus, "電子郵件格式不正確", "The email address is invalid.", false, ["submit"]],
    ["400 帶程式訊息", json({ error: "Unexpected token < in JSON" }, 400), signedStatus, zh.submitFailed, "Signing failed (HTTP 400). Please try again.", false, ["submit"]],
    ["斷線後查到連結無效", offline, json({ error: "invalid token or contract" }, 404), zh.invalidLink, en.invalidLink, false, ["submit", "status"]],
  ])("%s", async (_name, submit, status, zhText, enText, canRecheck, calls) => {
    const server = network(submit, status);
    const outcome = await submitSignature(submission);
    expect(signNotice(outcome, "zh-Hant")).toEqual({ text: zhText, canRecheck });
    expect(signNotice(outcome, "en")).toEqual({ text: enText, canRecheck });
    expect(server.calls).toEqual(calls);
    expect(zhText).toMatch(CJK);
    expect(enText).not.toMatch(CJK);
    for (const text of [zhText, enText]) expect(text).not.toMatch(PROGRAM_TEXT);
  });

  it.each([
    ["403 已完成", alreadySigned],
    ["504 回網頁", html(504)],
    ["200 但內容不是資料", html(200)],
  ])("%s，狀態是已完成：用伺服器存的時間與信箱切到完成畫面", async (_name, submit) => {
    network(submit, signedStatus);
    expect(await submitSignature(submission)).toEqual({ kind: "signed", signedAt: SIGNED_AT, recipientEmail: "first@example.test" });
  });

  it("說明文字照規格", () => {
    expect(zh.notSigned).toBe("剛才網路不穩，簽名還沒有送出成功。你的簽名還在，請再按一次『正式簽署』。");
    expect(zh.statusUnknown).toBe("目前連不上網路，還不確定有沒有簽成功。連上網路後按『重新確認』。");
    expect(zh.notSigned).toContain(zh.signNow);
    expect(zh.statusUnknown).toContain(zh.recheck);
    expect(en.notSigned).toContain(en.signNow);
    expect(en.statusUnknown).toContain(en.recheck);
  });

  it("「重新確認」只查狀態，不會送出簽名", async () => {
    const server = network(signedStatus, pendingStatus);
    expect(await checkSignStatus(link)).toEqual({ kind: "not-signed" });
    expect(server.calls).toEqual(["status"]);
  });

  it("送出與查狀態都沒回應時，時間到就停下來", async () => {
    vi.useFakeTimers();
    expect(STATUS_TIMEOUT_MS).toBe(10_000);
    network(hang, hang);
    let outcome: unknown;
    void submitSignature(submission).then((value) => { outcome = value; });
    await vi.advanceTimersByTimeAsync(SUBMIT_TIMEOUT_MS + STATUS_TIMEOUT_MS - 1);
    expect(outcome).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toEqual({ kind: "unknown" });
  });
});

type Node = ReactElement<Record<string, unknown> & { children?: ReactNode }>;

function openPage(pathname = "/contracts/demo/sign") {
  ui.states = [];
  ui.pathname = pathname;
  const initial = {
    id: "demo", templateId: "custom", signingStatus: "AWAITING_RECIPIENT" as const, senderName: "陳大文",
    recipientName: null, recipientEmail: null, senderSignatureUrl: null,
    values: { title: "虛構合約", body: "第一條：測試內容", party_a_name: "陳大文" },
  };
  const render = () => {
    ui.cursor = 0;
    const nodes: Node[] = [];
    const walk = (node: ReactNode): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== "object" || !("props" in node)) return;
      const element = node as Node;
      nodes.push(element);
      walk(element.props.children);
    };
    walk(SignClient({ id: "demo", token: "abc", initial }));
    const inner = nodes.find((node) => typeof node.type === "function" && node.type.name === "SignInner")!;
    nodes.length = 0;
    walk((inner.type as (props: unknown) => ReactNode)(inner.props));
    return nodes;
  };
  const text = (node: ReactNode): string => Array.isArray(node)
    ? node.map(text).join("")
    : node && typeof node === "object" && "props" in node
      ? text((node as Node).props.children)
      : typeof node === "string" || typeof node === "number" ? String(node) : "";
  const page = {
    button: (label: string) => render().find((node) => node.type === "button" && text(node) === label),
    press: (label: string) => (page.button(label)!.props.onClick as () => Promise<void>)(),
    heading: () => text(render().find((node) => node.type === "h1")),
    alert: () => text(render().find((node) => node.props.role === "alert")),
    all: () => render().filter((node) => typeof node.type === "string").map(text).join("\n"),
    field: (id: string) => render().find((node) => node.props.id === id)!,
    pad: () => render().find((node) => node.props.label === contractSignStrings[pathname.startsWith("/en") ? "en" : "zh-Hant"].signatureLabel)!,
  };
  (page.pad().props.onChange as (value: string) => void)("sig");
  (page.field("recipient-name").props.onChange as (event: unknown) => void)({ target: { value: "王小明" } });
  (page.field("recipient-email").props.onChange as (event: unknown) => void)({ target: { value: "ming@example.test" } });
  return page;
}

describe("簽署頁實際按下按鈕", () => {
  it.each([
    ["/contracts/demo/sign", zh],
    ["/en/contracts/demo/sign", en],
  ])("%s 回應被丟掉但已簽成：直接看到完成畫面、下載按鈕、編號與伺服器時間", async (pathname, t) => {
    network(offline, signedStatus);
    const page = openPage(pathname);
    await page.press(t.signNow);
    expect(page.heading()).toBe(t.successHeading);
    expect(page.button(t.downloadPdf)).toBeDefined();
    expect(page.alert()).toBe("");
    expect(page.all()).toContain(`${t.contractNumber}demo`);
    expect(page.all()).toContain("2026");
    expect(page.all()).toContain("first@example.test");
    expect(page.all()).not.toContain("ming@example.test");
  });

  it("伺服器沒收到：說明在 alert 裡，簽名、姓名、信箱都還在，再按一次就成功", async () => {
    const server = network(offline, pendingStatus);
    const page = openPage();
    await page.press(zh.signNow);
    expect(page.alert()).toBe(zh.notSigned);
    expect(page.button(zh.recheck)).toBeUndefined();
    expect(page.pad().props.value).toBe("sig");
    expect(page.field("recipient-name").props.value).toBe("王小明");
    expect(page.field("recipient-email").props.value).toBe("ming@example.test");
    server.submit = json({ signingStatus: "FULLY_SIGNED", recipientSignedAt: SIGNED_AT });
    await page.press(zh.signNow);
    expect(page.heading()).toBe(zh.successHeading);
    expect(page.all()).toContain("ming@example.test");
  });

  it("查不到狀態：按「重新確認」只查狀態，等待時按鈕都不能按", async () => {
    const server = network(offline, offline);
    const page = openPage();
    await page.press(zh.signNow);
    expect(page.alert()).toBe(zh.statusUnknown);

    let answer!: (response: Response) => void;
    server.status = () => new Promise((resolve) => { answer = resolve; });
    const waiting = page.press(zh.recheck);
    expect(page.button(zh.rechecking)!.props.disabled).toBe(true);
    expect(page.button(zh.signNow)!.props.disabled).toBe(true);
    await page.press(zh.signNow); // 等待中就算觸發也不會重複送
    answer(await signedStatus());
    await waiting;

    expect(page.heading()).toBe(zh.successHeading);
    expect(server.count("submit")).toBe(1);
    expect(server.count("status")).toBe(2);
  });

  it("英文頁的說明是英文，且標出信箱欄位錯誤", async () => {
    const server = network(offline, offline);
    const page = openPage("/en/contracts/demo/sign");
    await page.press(en.signNow);
    expect(page.alert()).toBe(en.statusUnknown);
    expect(page.button(en.recheck)).toBeDefined();
    server.submit = json({ error: "電子郵件格式不正確" }, 400);
    await page.press(en.signNow);
    expect(page.alert()).toBe("The email address is invalid.");
    expect(page.field("recipient-email").props["aria-invalid"]).toBe(true);
  });
});

describe("第一次送出的結果永遠算數", () => {
  let contract: StoredContract;
  const post = (signature: string, name: string, email: string, ip: string, token = contract.signingToken) =>
    recipientSign(
      new Request("http://localhost/api", {
        method: "POST",
        headers: { "x-forwarded-for": ip },
        body: JSON.stringify({ token, signature, recipientName: name, recipientEmail: email }),
      }),
      { params: Promise.resolve({ id: contract.id }) },
    );
  const stored = async () => {
    const c = (await findContractById(contract.id))!;
    return {
      hash: c.recipientSignatureHash, url: c.recipientSignatureUrl, name: c.recipientName,
      email: c.recipientEmail, ip: c.recipientIp, at: c.recipientSignedAt?.toISOString(), status: c.signingStatus,
    };
  };

  beforeEach(async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.mocked(notifyFullySigned).mockClear();
    ui.after = [];
    contract = await createContract({
      templateId: "custom", values: { title: "虛構合約" }, client: "陳大文", content: "內容",
      senderSignatureUrl: "sender", senderSignatureHash: "sender-hash", senderIp: "192.0.2.9",
    });
  });

  it("先後送兩次不同的簽名：第二次 403 帶固定代碼，資料不變，通知只寄一次", async () => {
    const first = await post("sig-1", "王小明", "first@example.test", "192.0.2.1");
    expect(first.status).toBe(200);
    const before = await stored();
    expect(before).toMatchObject({ hash: "hash-of-sig-1", url: "sig-1", name: "王小明", email: "first@example.test", ip: "192.0.2.1", status: "FULLY_SIGNED" });

    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await post("sig-2", "林小華", "second@example.test", "192.0.2.2");
    expect(second.status).toBe(403);
    expect(await second.json()).toEqual({ error: "本合約已完成簽署", code: "ALREADY_SIGNED" });
    expect(await stored()).toEqual(before);
    for (const task of ui.after) await task();
    expect(notifyFullySigned).toHaveBeenCalledTimes(1);

    const status = await signFetch(
      new Request(`http://localhost/api?token=${contract.signingToken}`),
      { params: Promise.resolve({ id: contract.id }) },
    );
    expect(await status.json()).toMatchObject({ signingStatus: "FULLY_SIGNED", recipientSignedAt: before.at, recipientEmail: "first@example.test" });
  });

  it("同時送兩次：只有一次成立，另一次一樣帶固定代碼，通知只寄一次", async () => {
    const replies = await Promise.all([
      post("sig-1", "王小明", "first@example.test", "192.0.2.1"),
      post("sig-2", "林小華", "second@example.test", "192.0.2.2"),
    ]);
    expect(replies.map((reply) => reply.status)).toEqual([200, 403]);
    expect(await replies[1].json()).toEqual({ error: "本合約已完成簽署", code: "ALREADY_SIGNED" });
    expect(await stored()).toMatchObject({ hash: "hash-of-sig-1", name: "王小明", email: "first@example.test", ip: "192.0.2.1" });
    for (const task of ui.after) await task();
    expect(notifyFullySigned).toHaveBeenCalledTimes(1);
  });

  it("連結無效時不帶代碼，也不會寫入", async () => {
    const reply = await post("sig-1", "王小明", "first@example.test", "192.0.2.1", "wrong-token");
    expect(reply.status).toBe(403);
    expect(await reply.json()).toEqual({ error: "簽署連結無效或已過期" });
    expect((await stored()).status).toBe("AWAITING_RECIPIENT");
  });
});
