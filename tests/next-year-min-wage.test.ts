import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { englishRiskFinding } from "@/lib/i18n/pages/contract-new";
import { runRiskCheck } from "@/lib/risk-rules";
import { runTextOnlyRiskCheck } from "@/lib/risk-rules-text";

const MONTHLY = "employ-below-min-wage";
const HOURLY = "employ-hourly-below-min-wage";
const DEC_26 = "2026-12-26T12:00:00";

const setTaipei = (at: string) => vi.setSystemTime(new Date(`${at}+08:00`));
const form = (salary: string, start_date?: string) =>
  runRiskCheck({ templateId: "employ", values: start_date === undefined ? { salary } : { salary, start_date }, fullText: "" });
const wages = (text: string) => runTextOnlyRiskCheck(text).filter((f) => f.id === MONTHLY || f.id === HOURLY);
const wageIds = (text: string) => wages(text).map((f) => f.id);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setTaipei(DEC_26);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("填表：到職日在明年就用明年的最低工資", () => {
  it("今天 2026-12-26，月薪 29500、到職日 2027/01/04 → 紅燈，金額 30900", () => {
    const f = form("29500", "2027/01/04").find((x) => x.id === MONTHLY);
    expect(f?.level).toBe("red");
    expect(f?.params).toEqual({ salary: 29500, minWage: 30900 });
    expect(f?.title).toBe("月薪 NT$29,500 低於基本工資");
    expect(f?.detail).toContain("到職日 2027/1/4 適用 2027-01-01 起的標準，月薪 NT$30,900。");
    expect(f?.suggestion).toBe("調至 NT$30,900 以上；部分工時應換算最低時薪。");
    expect(englishRiskFinding(f!).detail).toContain("NT$30,900");
  });

  it.each([
    "2027/01/04", "2027-1-4", "2027.1.4", "2027 年 1 月 4 日", "116/1/4", "116 年 1 月 4 日", "民國116年1月4日",
    "２０２７／０１／０４", "１１６ 年 １ 月 ４ 日", " 2027/01/04 ", "2027/01/04（一）",
  ])("認得「%s」", (start) => {
    expect(form("29500", start)[0]?.detail).toContain("到職日 2027/1/4 適用");
  });

  it.each([
    "2026/12/28", "2026/12/31", "115/12/31", "", "   ", "明年初", "2027/2/30", "116/2/29", "2027/13/1", "2027/1/0", "2027/1/45", "2027 年 1 月",
  ])("到職日「%s」沒有提示", (start) => {
    expect(form("29500", start)).toEqual([]);
  });

  it("到職日 2027/01/01、月薪 30900 沒有提示", () => {
    expect(form("30900", "2027/01/01")).toEqual([]);
    expect(form("30899", "2027/01/01").map((f) => f.id)).toEqual([MONTHLY]);
  });

  it("今天 2027-01-05、到職日 2026/12/01 → 用今天的標準，文字和沒寫到職日一樣", () => {
    setTaipei("2027-01-05T12:00:00");
    const found = form("29500", "2026/12/01");
    expect(found[0]?.level).toBe("red");
    expect(found[0]?.params?.minWage).toBe(30900);
    expect(found).toEqual(form("29500"));
  });

  it.each([
    [DEC_26, ["2026/12/01", "2026/12/28", "", "明年初", "2027/2/30"]],
    ["2027-01-05T12:00:00", ["2026/12/01", "2027/02/01", "", "明年初", "2027/2/30"]],
  ])("今天 %s：標準沒有因為到職日改變時，結果和沒寫到職日一字不差", (at, starts) => {
    setTaipei(at);
    expect(form("25000")).toHaveLength(1);
    for (const start of starts) expect(form("25000", start)).toEqual(form("25000"));
  });
});

describe("現況的三種寫法在四個時間點都有提示", () => {
  it.each(["2026-12-26T12:00:00", "2026-12-31T23:50:00", "2027-01-01T00:10:00", "2027-02-01T12:00:00"])("%s", (at) => {
    setTaipei(at);
    expect(form("29500", "2027/01/04").map((f) => [f.id, f.params?.minWage])).toEqual([[MONTHLY, 30900]]);
    expect(wages("乙方於 2027 年 1 月 4 日到職，月薪 29,500 元，時薪 200 元").map((f) => [f.id, f.params?.minWage])).toEqual([[MONTHLY, 30900], [HOURLY, 205]]);
    expect(wages("自 116 年 1 月 1 日起僱用，每月薪資 29,500 元").map((f) => [f.id, f.params?.minWage])).toEqual([[MONTHLY, 30900]]);
  });
});

describe("貼文字：只認跟到職有關的日期", () => {
  it("月薪與時薪的說明都寫出到職日", () => {
    const [monthly, hourly] = wages("乙方於 2027 年 1 月 4 日到職，月薪 29,500 元，時薪 200 元");
    expect(monthly.detail).toContain("到職日 2027/1/4 適用 2027-01-01 起的標準，月薪 NT$30,900。");
    expect(hourly.detail).toContain("到職日 2027/1/4 適用 2027-01-01 起的標準，每小時 NT$205。");
    expect(hourly.title).toBe("時薪 NT$200 低於每小時最低工資 NT$205");
  });

  it.each([
    "乙方應於 2027/01/04 到職",
    "乙方應於 2027/01/04（星期一）報到",
    "甲方自 2027 年 1 月 4 日起僱用乙方",
    "甲方自 2027 年 1 月 4 日起雇用乙方",
    "乙方自 116/1/4 起受僱於甲方",
    "乙方自民國 116 年 1 月 4 日起任職",
    "本契約自 2027-1-4 起生效",
    "本契約經雙方簽署，自 2027-1-4 起生效",
    "本契約書（下稱本約）自 2027-1-4 起生效",
    "本契約一式兩份，雙方各執一份，自 2027-1-4 起生效",
    "本契約經雙方簽署後自 2027-1-4 起生效",
    "第二條 契約自 2027-1-4 起生效",
    "本勞動契約有效期間自 2027-1-4 起生效",
    "定期勞動契約應於 2027-1-4 起生效",
    "聘僱合約自民國 116 年 1 月 4 日起生效",
    "聘僱期間自 2027-1-4 起生效",
    "本聘僱契約期間自 2027/1/4 起至 2027/12/31 止",
    "到職日：2027/01/04",
    "到職日期為民國１１６年１月４日",
    "起聘日 2027/1/4",
    "僱用期間自 2027/1/4 起至 2027/12/31 止",
    "聘僱期間自 2027/1/4 起至 2027/12/31 止",
    "聘用期間：自民國 116 年 1 月 4 日起",
    "任職期間自 2027/1/4 起",
    "工作期間自 2027/1/4 起",
    "契約期間：自 2027 年 1 月 4 日至 2027 年 12 月 31 日",
  ])("「%s」→ 用到職日的標準", (text) => {
    const found = wages(`${text}。月薪 29,500 元。`);
    expect(found.map((f) => f.id)).toEqual([MONTHLY]);
    expect(found[0].detail).toContain("到職日 2027/1/4 適用");
  });

  it.each([
    "本約於 2027 年 1 月 5 日前給付首月薪資，月薪 29,500 元，乙方已於 2026 年 11 月 1 日到職",
    "簽約日 2027/1/4，月薪 29,500 元",
    "立約日期：2027 年 1 月 4 日。月薪 29,500 元",
    "甲方於 2027 年 1 月 5 日給付薪資，月薪 29,500 元",
    "契約期間自 2026/12/1 起至 2027/11/30 止，月薪 29,500 元",
    "新版保密條款自 2027/1/1 起生效，月薪 29,500 元",
    "乙方於2026/12/28開始工作。保密期間自2027/1/1起生效，月薪29,500元。",
    "保密合約自 2027/1/1 起生效，月薪 29,500 元",
    "本保密契約書自 2027/1/1 起生效，月薪 29,500 元",
    "保密契約期間自 2027/1/1 起至 2027/12/31 止，月薪 29,500 元",
    "競業禁止期間，自 2027/1/1 起生效，月薪 29,500 元",
    "保密條款（附件一）自 2027/1/1 起生效，月薪 29,500 元",
    "本契約之保密期間自 2027/1/1 起生效，月薪 29,500 元",
    "本契約經雙方簽署，保密期間自 2027/1/1 起生效，月薪 29,500 元",
    "本契約經雙方同意保密義務自 2027/1/1 起生效，月薪 29,500 元",
    "保密期間依本契約經雙方同意，自 2027/1/1 起生效，月薪 29,500 元",
    "勞工保險契約自 2027/1/1 起生效，月薪 29,500 元",
    "乙方到職。2027/1/4 舉辦尾牙，月薪 29,500 元",
    "2027/1/4\n到職須知。月薪 29,500 元",
    "乙方於 2027 年 2 月 30 日到職，月薪 29,500 元",
    "乙方於明年初到職，月薪 29,500 元",
    "月薪 29,500 元，時薪 200 元",
  ])("「%s」→ 沒有提示", (text) => {
    expect(wageIds(text)).toEqual([]);
  });

  it("兩個以上到職日用最早的那一個，跟出現順序無關", () => {
    expect(wageIds("甲員於 2027/1/4 到職，乙員於 2026/12/28 到職，月薪 29,500 元")).toEqual([]);
    expect(wages("甲員於 2027/3/1 到職，乙員於 2027/1/4 到職，月薪 29,500 元")[0]?.detail).toContain("到職日 2027/1/4 適用");
  });

  it("到職日沒有改變標準時，結果和沒寫到職日一字不差", () => {
    const pay = "月薪 25,000 元，時薪 150 元";
    expect(wages(pay)).toHaveLength(2);
    expect(wages(`乙方於 2026/12/28 到職，${pay}`)).toEqual(wages(pay));
    setTaipei("2027-01-05T12:00:00");
    expect(wages(`乙方於 2027/2/1 到職，${pay}`)).toEqual(wages(pay));
  });

  it("五萬字在 2 秒內跑完", () => {
    const text = "乙方於 2027/1/4 到職，月薪 29,500 元。".repeat(2000).slice(0, 50_000);
    const start = performance.now();
    expect(wageIds(text)).toEqual([MONTHLY]);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
