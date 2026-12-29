import { describe, expect, it } from "vitest";
import { runTextOnlyRiskCheck } from "../lib/risk-rules-text";

const TAIL = "。違約者應負損害賠償責任。臺灣臺北地方法院管轄。簽名後生效。";
const findings = (text: string) => runTextOnlyRiskCheck(text + TAIL);
const moneyFlags = (text: string) => findings(text).filter((f) =>
  ["loan-rate-over-16", "loan-rate-high", "penalty-rate-high"].includes(f.id));

describe("利息金額換算", () => {
  it.each([
    ["借款新臺幣 100,000 元，每月利息 5,000 元，於 2027/6/30 前還清本金", 60],
    ["借款 50,000 元，每十日為一期，每期利息 5,000 元", 365],
    ["借款 100,000 元，甲方預扣第一個月利息 10,000 元，乙方實拿 90,000 元，一個月後應返還 100,000 元", 120],
    ["借款 100,000 元，三個月後應償還 150,000 元", 200],
    ["本金 100,000 元，月付利息三千元", 36],
    ["本金 100,000 元，利息每月伍仟元整", 60],
    ["本金 100,000 元，日息 300 元", 109.5],
    ["本金 100,000 元，每日利息 300 元", 109.5],
    ["本金 100,000 元，每週利息 2,000 元", 104],
    ["本金 100,000 元，利息：每個月 5000", 60],
  ] as const)("%s → 年利率 %d%%", (text, rate) => {
    const flags = moneyFlags(text);
    expect(flags).toHaveLength(1);
    expect(flags[0].id).toBe("loan-rate-over-16");
    expect(flags[0].level).toBe("red");
    expect(flags[0].params).toEqual({ rate });
    expect(flags[0].detail).toContain("換算");
  });

  it("金額與百分比同時出現，只列較高利率", () => {
    const flags = moneyFlags("借款 100,000 元，每月利息 5,000 元，月息 2%");
    expect(flags).toHaveLength(1);
    expect(flags[0].params).toEqual({ rate: 60 });
  });

  it("百分比較高時沿用原本換算", () => {
    const flags = moneyFlags("借款 100,000 元，每月利息 500 元，月息 2%");
    expect(flags).toHaveLength(1);
    expect(flags[0].params).toEqual({ rate: 24 });
  });

  it("12% 金額利率沿用黃色規則", () => {
    const flags = moneyFlags("本金 100,000 元，每月利息 1,000 元");
    expect(flags).toHaveLength(1);
    expect(flags[0].id).toBe("loan-rate-high");
    expect(flags[0].level).toBe("yellow");
    expect(flags[0].params).toEqual({ rate: 12 });
  });
});

describe("每日罰款金額換算", () => {
  it.each([
    ["報酬總額 50,000 元，每逾一日罰款 5,000 元", 10],
    ["總價 50,000 元，逾期每日加計違約金 1,000 元", 2],
    ["總價 50,000 元，逾期一日扣 5,000 元", 10],
    ["價金 50,000 元，每遲延一日應給付違約金新臺幣伍仟元", 10],
  ] as const)("%s → 每日 %d%%", (text, rate) => {
    const flags = moneyFlags(text);
    expect(flags).toHaveLength(1);
    expect(flags[0].id).toBe("penalty-rate-high");
    expect(flags[0].level).toBe("red");
    expect(flags[0].params).toEqual({ rate });
    expect(flags[0].detail).toContain("換算");
  });

  it("金額與百分比同時出現，只列較高罰款比例", () => {
    const flags = moneyFlags("報酬 50,000 元，每逾一日罰款 5,000 元，每逾一日按報酬 1% 計付違約金");
    expect(flags).toHaveLength(1);
    expect(flags[0].params).toEqual({ rate: 10 });
  });

  it("百分比較高時沿用原本罰款比例", () => {
    const flags = moneyFlags("報酬 50,000 元，每逾一日罰款 100 元，每逾一日按報酬 1% 計付違約金");
    expect(flags).toHaveLength(1);
    expect(flags[0].params).toEqual({ rate: 1 });
  });
});

describe("不確定的金額不換算", () => {
  it.each([
    "本金 100,000 元，每月利息 500 元",
    "借款 100,000 元，每月利息 5,000 元，自第二個月起免收",
    "借款 100,000 元，每月利息 5,000 元，收取一個月為止",
    "借款 100,000 元，每月利息 5,000 元。雙方同意利息全部免收",
    "借款 100,000 元，每月利息 5,000 元。本借款改為無息",
    "借款 100,000 元，三個月後應償還 150,000 元。利息部分不予計收",
    "報酬 50,000 元，每逾一日罰款 5,000 元。違約金總額以報酬 10% 為限",
    "報酬 50,000 元，每逾一日罰款 5,000 元。罰款合計至多 2,000 元",
    "報酬 50,000 元，每逾一日罰款 5,000 元。前項罰款不予計收",
    "本金 100,000 元，每月償還本金 5,000 元",
    "本金 100,000 元，每月攤還本息 9,000 元",
    "本金 100,000 元，每月利息依年利率 5% 計算，約 417 元",
    "本金 100,000 元，利息每月不得超過 1,000 元",
    "本金 100,000 元，六個月後應償還 100,000 元",
    "報酬 50,000 元，逾期一日應賠償 25 元",
    "租金每月 20,000 元，遲延一日加計 100 元",
    "總報酬 5,000,000 元，每逾一日罰款 5,000 元",
    "每日罰款 5,000 元",
    "逾期一日罰款 5,000 元，合計不超過總價 10%",
    "借款 100,000 元，另借款 50,000 元，每月利息 5,000 元",
    "借款 100,000 元。借款 50,000 元，每月利息 5,000 元",
    "報酬 50,000 元，另總價 100,000 元，每逾一日罰款 5,000 元",
    "本金 100,000 元，不得收取每月利息 5,000 元",
    "本金 100,000 元，並無每月利息",
    "本金 100,000 元，最高不超過每月利息 5,000 元",
    "本金 100,000 元，每月利息以 5,000 元為限",
    "本金 100,000 元，僅第一個月利息 5,000 元",
    "本金 100,000 元，自第四個月起每月利息 500 元",
    "本金 100,000 元，前三個月每月利息 5,000 元，其後每月利息 500 元",
    "本金 100,000 元，甲方主張每月利息 5,000 元",
    "本金 100,000 元，原約定每月利息 5,000 元",
    "本金 100,000 元，舊約每月利息 5,000 元",
    "本金 100,000 元，利息總計 5,000 元",
    "本金 100,000 元，利息合計 5,000 元",
    "本金 100,000 元，利息累計 5,000 元",
  ])("%s → 不亮", (text) => {
    expect(moneyFlags(text)).toEqual([]);
  });

  it("五萬字快檢低於一秒", () => {
    const text = "一般約定與簽署。".repeat(6250);
    const start = performance.now();
    runTextOnlyRiskCheck(text);
    const elapsed = performance.now() - start;
    console.log(`risk-rules-money 50k: ${elapsed.toFixed(2)} ms`);
    expect(elapsed).toBeLessThan(1000);
  });
});
