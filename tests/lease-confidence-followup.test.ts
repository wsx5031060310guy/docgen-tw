import { describe, expect, it } from "vitest";
import { runTextOnlyRiskCheck } from "../lib/risk-rules-text";

const check = (text: string) => runTextOnlyRiskCheck("住宅租賃契約。每月租金15000元。" + text);
const ids = (text: string) => check(text).map((f) => f.id);
const entry = "lease-landlord-enters-anytime";
const subsidy = "lease-no-rent-subsidy";

describe("快檢不從不確定的通知、非租約後果或已刪條款推論", () => {
  it.each([
    "甲方得隨時進入屋內，應通知乙方但不必事先通知。",
    "甲方得隨時進入屋內，應事先通知乙方的家人即可。",
    "甲方得隨時進入屋內，應事先通知乙方之緊急聯絡人。",
  ])("通知時間或對象沒有把握時只提醒核對：%s", (text) => {
    expect(check(text)).toContainEqual(expect.objectContaining({ id: "lease-consent-review", level: "yellow" }));
    expect(ids(text)).not.toContain(entry);
  });
  it.each([
    "乙方若申請租金補貼，甲方應解除乙方提供保證人之義務。",
    "乙方若申請租金補貼，甲方應收回欠租催告。",
  ])("非租約後果不當成處罰：%s", (text) => {
    expect(ids(text)).not.toContain(subsidy);
  });
  it.each([
    ["申請租金補貼", subsidy],
    ["申報租金支出", "lease-no-tax-deduction"],
    ["遷入戶籍", "lease-no-household-registration"],
  ])("已合意刪除的條文不當成現行禁止：%s", (act, id) => {
    expect(ids(`乙方不得${act}，此條款經雙方同意刪除。`)).not.toContain(id);
    expect(ids(`乙方不得${act}，此條款不得刪除。`)).toContain(id);
  });
  it("保留明確先通知本人、明確處罰及明確單筆押金的對照", () => {
    const notified = ids("甲方得隨時進入屋內，應事先通知乙方本人。");
    expect(notified).not.toContain(entry);
    expect(notified).not.toContain("lease-consent-review");
    expect(ids("甲方得隨時進入屋內，不必事先通知乙方。")).toContain(entry);
    expect(ids("乙方若申請租金補貼，甲方得立即終止租約。")).toContain(subsidy);
    expect(ids("乙方申請租金補貼，租約即行終止。")).toContain(subsidy);
    expect(ids("乙方若申請租金補貼，甲方得收取手續費。")).toContain(subsidy);
    expect(check("押金60000元。")).toContainEqual(expect.objectContaining({ id: "lease-deposit-over-2-months", level: "red" }));
  });
});
