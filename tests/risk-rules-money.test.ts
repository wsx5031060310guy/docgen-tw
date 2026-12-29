import { describe, expect, it } from "vitest";
import { runTextOnlyRiskCheck } from "../lib/risk-rules-text";

const TAIL = "。違約者應負損害賠償責任。臺灣臺北地方法院管轄。簽名後生效。";
const flags = (text: string) => runTextOnlyRiskCheck(text + TAIL).filter((finding) =>
  /^(?:loan-rate|penalty-rate)/.test(finding.id));
const money = (text: string) => flags(text).filter((finding) => finding.id.endsWith("-unclear"));

describe("照字面換算金額", () => {
  it.each([
    ["借款新臺幣 100,000 元，每月利息 5,000 元", 60],
    ["本金 100,000 元，月付利息三千元", 36],
    ["本金 100,000 元，利息每月伍仟元整", 60],
    ["本金 100,000 元，月息 5,000 元", 60],
    ["本金 100,000 元，每週利息 2,000 元", 104.2857],
    ["本金 100,000 元，每周利息 2,000 元", 104.2857],
    ["本金 100,000 元，利息每週 2,000 元", 104.2857],
    ["本金 100,000 元，利息每周 2,000 元", 104.2857],
    ["本金 100,000 元，日息 300 元", 109.5],
    ["本金 100,000 元，每日利息 300 元", 109.5],
    ["本金 100,000 元，利息每日 300 元", 109.5],
    ["借款 100,000 元，甲方預扣第一個月利息 10,000 元", 120],
    ["本金 100,000 元，利息：每個月 5000", 60],
    ["借款 50,000 元，每十日為一期，每期利息 5,000 元", 365],
    ["借款 100,000 元，三個月後應償還 150,000 元", 200],
    ["借款 100,000 元，三個月後應返還 150,000 元", 200],
  ] as const)("借款：%s → %d%% 黃燈", (text, rate) => {
    expect(money(text)).toMatchObject([{ id: "loan-rate-unclear", level: "yellow", referLawyer: false, params: { rate } }]);
    expect(money(text)[0].title).toBe(`請確認：照金額換算年利率約 ${rate}%`);
    expect(money(text)[0].detail).toContain("若這筆金額確實照收：");
    expect(money(text)[0].detail).toContain("（由");
  });

  it.each([
    ["報酬總額 50,000 元，每逾一日罰款 5,000 元", 10],
    ["報酬 50,000 元，逾期一日罰款 5,000 元", 10],
    ["總價 50,000 元，每日罰款 5,000 元", 10],
    ["總價 50,000 元，逾期每日加計違約金 1,000 元", 2],
    ["總價 50,000 元，逾期一日扣 5,000 元", 10],
    ["價金 50,000 元，每遲延一日應給付違約金新臺幣伍仟元", 10],
  ] as const)("罰款：%s → %d%% 黃燈", (text, rate) => {
    expect(money(text)).toMatchObject([{ id: "penalty-rate-unclear", level: "yellow", referLawyer: false, params: { rate } }]);
    expect(money(text)[0].title).toBe(`請確認：照金額換算每日違約金約 ${rate}%`);
  });

  it.each([
    "本金 100,000 元，每月利息 500 元",
    "本金 100,000 元，每七日為一期，每期利息 100 元",
    "借款 100,000 元，三個月後應償還 102,000 元",
    "報酬 50,000 元，每逾一日罰款 100 元",
  ])("未過既有門檻：%s", (text) => expect(money(text)).toEqual([]));
});

describe("本金、總價與期數的選法", () => {
  it.each([
    ["借款 50,000 元。每月利息 5,000 元，借款 100,000 元", 60],
    ["借款 50,000 元。借款 100,000 元。每月利息 5,000 元", 60],
    ["每月利息 5,000 元。借款 100,000 元。借款 50,000 元", 60],
    ["借款 100,000 元。每十日為一期。每期利息 5,000 元，每二十日為一期", 91.25],
    ["借款 100,000 元。每二十日為一期。每十日為一期。每期利息 5,000 元", 182.5],
    ["每期利息 5,000 元。每十日為一期。每二十日為一期。借款 100,000 元", 182.5],
  ] as const)("借款：%s", (text, rate) => expect(money(text)[0].params).toEqual({ rate }));

  it.each([
    ["總價 100,000 元。每日罰款 5,000 元，報酬 50,000 元", 10],
    ["總價 100,000 元。報酬 50,000 元。每日罰款 5,000 元", 10],
    ["每日罰款 5,000 元。總價 50,000 元。總價 100,000 元", 10],
  ] as const)("罰款：%s", (text, rate) => expect(money(text)[0].params).toEqual({ rate }));

  it("同類多筆只報最高換算值", () => {
    expect(money("借款 100,000 元，月息 1,000 元，月息 5,000 元。總價 50,000 元，每日罰款 1,000 元，每日罰款 5,000 元")
      .map((finding) => [finding.id, finding.params?.rate])).toEqual([["loan-rate-unclear", 60], ["penalty-rate-unclear", 10]]);
  });
});

describe("金額的單位與名目", () => {
  it.each([
    "本金 1,000 元，年利率 6%，利息：每月 20 日支付",
    "本金 1,000 元，利息：每月百分之一",
    "借款本金 5,000 元，每萬元月息 50 元",
    "借款本金 5,000 元，每萬元之每月利息 50 元",
    "借款本金 5,000 元，每 10,000 元，月息 50 元",
  ])("日期、百分比與每萬元的利息不當成整筆金額：%s", (text) => {
    expect(money(text)).toEqual([]);
  });
  it.each([
    ["借款本金 100,000 元，利息：每月 5,000", "loan-rate-unclear", "60%"],
    ["借款本金 100,000 元，利息：每月 5,000 元", "loan-rate-unclear", "60%"],
    ["借款本金 100,000 元，每月利息 5,000 元，違約金另計", "loan-rate-unclear", "60%"],
    ["借款本金 100,000 元，每月利息 5,000 元及違約金", "loan-rate-unclear", "60%"],
    ["借款本金 100,000 元，逾期按日息 1,000 元計付違約金", "penalty-rate-unclear", "1%"],
    ["借款本金 100,000 元，逾期違約金按日息 1,000 元計算", "penalty-rate-unclear", "1%"],
  ])("%s", (text, id, rate) => {
    const found = money(text);
    expect(found.map((finding) => finding.id)).toEqual([id]);
    expect(found[0].title).toContain(rate);
  });
});

describe("但書不改金額提醒", () => {
  it.each([
    "借款 100,000 元，每月利息 5,000 元。利息全部免收",
    "借款 100,000 元，每月利息 5,000 元。月息免收",
    "借款 100,000 元，每月利息 5,000 元。利息總額以 1,000 元為上限",
    "借款 100,000 元，每月利息 5,000 元。原約條件仍適用",
    "原約定借款 100,000 元，每月利息 5,000 元",
    "例如借款 100,000 元，每月利息 5,000 元",
    "借款 100,000 元。以下僅為舉例：\n每月利息 5,000 元",
    "若雙方日後另行簽約，借款 100,000 元，每月利息 5,000 元",
    "借款 100,000 元，每月利息 5,000 元。日後利息取代前述利息",
    "借款 100,000 元，三個月後應償還 150,000 元，其中 50,000 元為代墊款",
    "報酬 50,000 元，每逾一日罰款 5,000 元。罰款全額豁免",
    "報酬 50,000 元，每逾一日罰款 5,000 元。違約金總額以 1,000 元為上限",
    "報酬 50,000 元，每逾一日罰款 5,000 元。罰款僅計收一次",
    "報酬 50,000 元，每逾一日罰款 5,000 元。舊約已刪除",
    "報酬 50,000 元，每逾一日罰款 5,000 元。僅供試算",
  ])("仍只出黃燈：%s", (text) => {
    const found = flags(text);
    expect(found).toHaveLength(1);
    expect(found[0].id).toMatch(/-unclear$/);
    expect(found[0].level).toBe("yellow");
  });
});

describe("直接百分比與不相干金額", () => {
  it("直接百分比維持原有紅燈；較高金額另外黃燈", () => {
    expect(flags("本金 100,000 元，年利率 24%，每月利息 5,000 元").map((f) => [f.id, f.level, f.params?.rate]))
      .toEqual([["loan-rate-over-16", "red", 24], ["loan-rate-unclear", "yellow", 60]]);
    expect(flags("總價 50,000 元，逾期違約金每日 1%，每逾一日罰款 5,000 元").map((f) => [f.id, f.level, f.params?.rate]))
      .toEqual([["penalty-rate-high", "red", 1], ["penalty-rate-unclear", "yellow", 10]]);
  });

  it("金額換算不高於直接百分比就不另外報", () => {
    expect(money("本金 100,000 元，年利率 24%，每月利息 1,000 元")).toEqual([]);
    expect(money("總價 50,000 元，逾期違約金每日 1%，每逾一日罰款 100 元")).toEqual([]);
  });

  it.each([
    "手續費 5,000 元", "押金 50,000 元", "管理費每月 5,000 元",
    "租金每月 20,000 元，遲延一日加計 100 元", "保密違約金一次性 5,000 元",
    "本金 100,000 元，每月償還本金 5,000 元", "報酬 50,000 元，保密違約金 5,000 元",
  ])("無關文字：%s", (text) => expect(money(text)).toEqual([]));
});

it.each([
  "借款 100,000 元，每月利息 5,000 元。" + "一般約定與簽署。".repeat(6250),
  "借款 100,000 元，" + "每月利息 5,000 元，".repeat(3500),
])("五萬字快檢低於一秒", (text) => {
  const start = performance.now();
  expect(money(text)).toHaveLength(1);
  expect(performance.now() - start).toBeLessThan(1000);
});
