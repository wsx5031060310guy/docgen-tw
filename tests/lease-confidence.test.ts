import { describe, expect, it } from "vitest";
import { englishRiskFinding } from "../lib/i18n/pages/contract-new";
import { runRiskCheck } from "../lib/risk-rules";
import { runTextOnlyRiskCheck } from "../lib/risk-rules-text";

const HEAD = "住宅租賃契約。每月租金15000元。";
const DEPOSIT = "lease-deposit-review";
const OVER = "lease-deposit-over-2-months";
const CONSENT = "lease-consent-review";
const SUBSIDY = "lease-no-rent-subsidy";
const ENTRY = "lease-landlord-enters-anytime";
const check = (text: string) => runTextOnlyRiskCheck(HEAD + text);
const ids = (text: string) => check(text).map((f) => f.id);

describe("貼上租約快檢的確定性門檻", () => {
  it.each([
    "押金三個月分期繳清，雙方同意調降為二個月。",
    "押金60000元，已全數退還，乙方確認收訖。",
    "押金60000元，分3次付，每次20000元。",
    "押金分兩期，第一期繳納30000元為上限，第二期繳納15000元，實收合計30000元。",
    "押金分兩期，第一期繳納30000元，第二期繳納30000元。",
    "押金分兩次繳，每次三萬元。",
    "押金60000元。雙方同意改約，押金調降為30000元。",
    "押金原收45000元，現改收30000元。",
    "押金60000元，退租時無息退還。",
    "押金60000元。已全數退還。",
    "押金退清。",
    "押金60000元。雙方同意變更為30000元。",
    "押金60000元，變更為30000元。",
    "押金60000元。乙方得分期繳納。",
    "押金60000元。乙方得分三期繳交。",
    "押金60000元。其後已退清。",
    "押金一個月租金另加現金30000元。",
    "押金30000元，另收履約保證金30000元。",
  ])("複雜押金只請讀者確認實收：%s", (clause) => {
    const findings = check(clause);
    expect(findings.some((f) => f.id.startsWith("lease-deposit-over"))).toBe(false);
    const neutral = findings.find((f) => f.id === DEPOSIT);
    expect(neutral).toMatchObject({ level: "yellow", title: "請確認實收押金是多少" });
    expect(neutral?.params).toBeUndefined();
    expect(englishRiskFinding(neutral!).title).toBe("Confirm how much deposit was actually collected");
    expect(englishRiskFinding(neutral!).detail).not.toMatch(/months' rent|above the limit/i);
  });

  it.each([
    "押金60000元。",
    "月租包含網路服務，另收押金60000元。",
    "押金60000元，管理費已退還。",
    "管理費分期繳付。押金60000元。",
    "押金60000元。甲方已退還管理費500元。",
    "押金以現金交付60000元。",
    "押金：60000元。",
    "押金60000元。匯款手續費由房東退還。",
  ])("單筆且明確，其他款項不稀釋警示：%s", (clause) => {
    expect(check(clause).find((f) => f.id === OVER)).toMatchObject({ level: "red", params: { months: 4 } });
    expect(ids(clause)).not.toContain(DEPOSIT);
  });

  it("維持建約表單的單筆押金計算", () => {
    const found = runRiskCheck({ templateId: "lease", values: { address: "臺北市住宅", rent: "15000", deposit: "60000" }, fullText: "" });
    expect(found.find((f) => f.id === OVER)).toMatchObject({ level: "red", params: { months: 4 } });
  });

  it("內嵌的房東同意條件只判間接限制，不下直接無效結論", () => {
    for (const clause of ["乙方不得未經甲方同意申請租金補貼。", "未經甲方同意，乙方不得申請租金補貼。"]) {
      const f = check(clause).find((finding) => finding.id === SUBSIDY);
      expect(f).toMatchObject({ level: "yellow", params: { variant: "indirect" } });
      expect(f?.title).toMatch(/變相限制/);
      expect(englishRiskFinding(f!).title).toMatch(/Indirect limit/);
    }
  });

  it.each([
    "乙方不得未經同意申請租金補貼。",
    "乙方不能不經同意申請租金補貼。",
    "甲方得隨時進入屋內，但未經同意不得進入。",
    "甲方得隨時進入屋內，但不得不先取得同意。",
  ])("主詞或否定難判只提醒看原文：%s", (clause) => {
    const findings = check(clause);
    const f = findings.find((finding) => finding.id === CONSENT);
    expect(f).toMatchObject({ level: "yellow", title: "請核對同意條件的原文" });
    expect(findings.some((finding) => [SUBSIDY, ENTRY].includes(finding.id))).toBe(false);
    expect(englishRiskFinding(f!).title).toBe("Check the original consent clause");
    expect(f?.detail).not.toContain("無效");
  });

  it("明確進屋權限、明確同意方或禁止申請仍按原語意", () => {
    expect(ids("甲方得隨時進入屋內，無須通知乙方。")).toContain(ENTRY);
    expect(ids("甲方得隨時進入屋內，但乙方未同意前不得進入。")).not.toContain(ENTRY);
    expect(ids("甲方得隨時進入屋內，但乙方未同意前不得進入。")).not.toContain(CONSENT);
    expect(check("乙方不得申請租金補貼。").find((f) => f.id === SUBSIDY)?.params?.variant).toBeUndefined();
    expect(ids("乙方不得申請租金補貼。")).toContain(SUBSIDY);
  });

  it.each([
    "乙方若申請租金補貼，甲方得收取手續費3000元。",
    "乙方若申請租金補貼，甲方另收手續費3000元。",
    "乙方若申請租金補貼，乙方須繳納申辦費3000元。",
  ])("申請才收的手續費應提醒：%s", (clause) => {
    expect(check(clause).find((f) => f.id === SUBSIDY)).toMatchObject({ level: "yellow", params: { variant: "indirect" } });
  });
  it.each([
    "乙方若申請租金補貼，甲方不得收取手續費3000元。",
    "乙方若申請租金補貼，甲方不應收取手續費。",
    "乙方可以申請租金補貼。甲方收取停車費3000元。",
    "乙方若申請租金補貼，甲方不得收取手續費。換鎖費由乙方負擔。",
  ])("不得收費或不相關費用不誤判：%s", (clause) => {
    expect(ids(clause)).not.toContain(SUBSIDY);
  });
});
