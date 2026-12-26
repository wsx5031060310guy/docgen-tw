import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoredContract } from "@/lib/contract-store";
import { renderCompletionEmail } from "@/lib/email-templates";
import { todayMinguo } from "@/lib/numberToChinese";
import { pdfInputFor } from "@/lib/pdf/input";

const SIGNED_AT = "2026-12-31T17:30:05.000Z";
const TAIPEI_TIME = "2027-01-01 01:30:05 (UTC+8)";
const SIGN_DATE = "中華民國 116 年 1 月 1 日";

function contract(overrides: Partial<StoredContract> = {}): StoredContract {
  return {
    id: "contract-test",
    templateId: "nda",
    values: { party_a_name: "測試甲公司", party_b_name: "測試乙公司" },
    client: "測試乙公司",
    content: "",
    senderSignatureUrl: null,
    senderSignedAt: new Date(SIGNED_AT),
    senderSignatureHash: "a1b2c3d4e5f60718",
    recipientName: "王測試",
    recipientEmail: null,
    recipientSignatureUrl: null,
    recipientSignedAt: new Date(SIGNED_AT),
    recipientSignatureHash: "0f1e2d3c4b5a6978",
    signingToken: "test",
    signingStatus: "FULLY_SIGNED",
    expiryDate: null,
    uid: null,
    senderIp: "203.0.113.10",
    recipientIp: "2001:db8::1",
    createdAt: new Date("2026-12-20T03:00:00.000Z"),
    updatedAt: new Date(SIGNED_AT),
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("pdfInputFor 簽署時間", () => {
  it("甲方與乙方都用台灣時間並標明時區，IP 與雜湊維持原樣", () => {
    const input = pdfInputFor(contract());

    expect(input.senderAudit).toBe(`${TAIPEI_TIME}　IP 203.0.113.10　#a1b2c3d4e5f60718`);
    expect(input.recipientAudit).toBe(`${TAIPEI_TIME}　IP 2001:db8::1　#0f1e2d3c4b5a6978`);
  });

  it("台灣午夜顯示 00 時", () => {
    const input = pdfInputFor(contract({ senderSignedAt: new Date("2026-12-31T16:05:09.000Z") }));

    expect(input.senderAudit).toContain("2027-01-01 00:05:09 (UTC+8)");
  });

  it("還沒簽名時沒有存證文字", () => {
    const input = pdfInputFor(contract({ senderSignedAt: null, recipientSignedAt: null }));

    expect(input.senderAudit).toBeNull();
    expect(input.recipientAudit).toBeNull();
  });
});

describe("pdfInputFor 簽約日期", () => {
  it.each([
    ["沒有這一欄", {}],
    ["空字串", { sign_date: "" }],
    ["半形與全形空白", { sign_date: " 　" }],
  ])("%s時補簽署日，哪一天下載都一樣，也不改到合約", (_name, extra) => {
    const c = contract({ values: { party_a_name: "測試甲公司", ...extra } });
    const before = structuredClone(c);
    vi.useFakeTimers();

    for (const now of ["2026-12-26T04:00:00Z", "2027-01-15T04:00:00Z", "2028-02-29T20:00:00Z"]) {
      vi.setSystemTime(new Date(now));
      expect(pdfInputFor(c).values.sign_date).toBe(SIGN_DATE);
    }
    expect(c).toEqual(before);
  });

  it("使用者填的日期原樣保留", () => {
    const signDate = " 2026/12/25 ";
    const input = pdfInputFor(contract({ values: { sign_date: signDate } }));

    expect(input.values.sign_date).toBe(signDate);
  });

  it("對外 API 沒有檢查型別，日期是數字時不會出錯", () => {
    const values = { sign_date: 20261225 } as unknown as Record<string, string>;

    expect(pdfInputFor(contract({ values })).values.sign_date).toBe(20261225);
  });

  it("沒有甲方簽名時間時用建立時間", () => {
    const input = pdfInputFor(contract({
      senderSignedAt: null,
      createdAt: new Date("2026-12-30T16:00:00.000Z"),
    }));

    expect(input.values.sign_date).toBe("中華民國 115 年 12 月 31 日");
  });
});

describe("todayMinguo", () => {
  it("用台灣日期，可傳入時間，沒傳就是現在", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(SIGNED_AT));

    expect(todayMinguo()).toBe(SIGN_DATE);
    expect(todayMinguo(new Date("2026-12-31T15:59:59.000Z"))).toBe("中華民國 115 年 12 月 31 日");
  });
});

describe("完成通知信", () => {
  const render = (signedAt: Date | string) => renderCompletionEmail({
    title: "測試契約",
    contractId: "contract-test",
    partyA: "測試甲公司",
    partyB: "測試乙公司",
    signedAt,
  });

  it("純文字版與網頁版都是台灣時間與中文狀態", () => {
    const email = render(new Date(SIGNED_AT));

    for (const body of [email.text, email.html]) {
      expect(body).toContain(TAIPEI_TIME);
      expect(body).toContain("FULLY_SIGNED（雙方已簽署）");
      expect(body).not.toContain("T17:30:05");
    }
  });

  it("傳字串與傳時間物件結果一樣", () => {
    expect(render(SIGNED_AT)).toEqual(render(new Date(SIGNED_AT)));
    expect(render("2027-01-01T01:30:05+08:00")).toEqual(render(new Date(SIGNED_AT)));
  });

  // 「第 1 次簽署」會被 V8 的 new Date() 當成 2001 年；沒寫時區的字串會隨主機時區變動。
  it.each(["", "尚未記錄", "第 1 次簽署", "2026-12-31 17:30:05", TAIPEI_TIME])(
    "無法確定時刻的字串照原樣顯示：%s",
    (raw) => {
      const email = render(raw);

      expect(email.text).toContain(`完成時間：${raw}\n`);
      expect(email.html).toContain(`>${raw}</td>`);
    },
  );
});
