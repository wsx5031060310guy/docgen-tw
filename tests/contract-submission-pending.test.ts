import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetSubmission, pendingSubmission } from "../lib/contract-submission";

const draft = { id: "d1", token: "t1" };
function useStorage(storage: Partial<Storage>) {
  vi.stubGlobal("window", { sessionStorage: storage });
}
function workingStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe("送出編號", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    forgetSubmission();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("同一份內容重送用同一個編號，內容不同或超過 10 分鐘才換", () => {
    useStorage(workingStorage());
    const { id } = pendingSubmission("a", null);
    expect(pendingSubmission("a", null).id).toBe(id);
    vi.advanceTimersByTime(10 * 60_000);
    const later = pendingSubmission("a", null).id;
    expect(later).not.toBe(id);
    expect(pendingSubmission("b", null).id).not.toBe(later);
  });

  it("重新整理後草稿顯示已使用，重送仍帶著原本的草稿憑證", async () => {
    useStorage(workingStorage());
    const first = pendingSubmission("a", draft);
    vi.resetModules(); // 重新整理：記憶體沒了，只剩分頁儲存
    const reloaded = await import("../lib/contract-submission");
    expect(reloaded.pendingSubmission("a", null)).toEqual(first);
    expect(reloaded.pendingSubmission("b", null).draft).toBeNull();
  });

  it.each([
    ["禁止讀寫", () => { throw new Error("SecurityError"); }],
    ["讀得到但存滿", () => null],
  ])("分頁儲存%s時照樣拿得到編號，重按也不變", (_, getItem) => {
    const refuse = () => { throw new Error("QuotaExceededError"); };
    useStorage({ getItem, setItem: refuse, removeItem: refuse });
    const { id } = pendingSubmission("a", null);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(pendingSubmission("a", null).id).toBe(id);
    expect(() => forgetSubmission()).not.toThrow();
    expect(pendingSubmission("a", null).id).not.toBe(id);
  });

  it("存檔壞掉時換新的編號", () => {
    const storage = workingStorage();
    useStorage(storage);
    storage.setItem("docgen:contract-submission", "{壞掉");
    expect(pendingSubmission("a", null).id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
