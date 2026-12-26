import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runRiskCheck } from "../lib/risk-rules";
import { runTextOnlyRiskCheck } from "../lib/risk-rules-text";
import { TEMPLATES, buildContractDocument } from "../lib/templates";

// 台灣合約常見寫法。人名與公司皆為虛構；補上管轄與違約文字，避免「缺條款」提示干擾。
const TAIL = "\n違約者應負損害賠償責任。\n雙方同意以臺灣臺北地方法院為第一審管轄法院。";
const check = (text: string) => runTextOnlyRiskCheck(text + TAIL);
const find = (text: string, id: string) => check(text).find((f) => f.id === id);
const ids = (text: string) => check(text).map((f) => f.id);

const RATE = "loan-rate-over-16";
const PENALTY = "penalty-rate-high";
const HOURS = "employ-over-8h";
const MONTHLY = "employ-below-min-wage";
const HOURLY = "employ-hourly-below-min-wage";

const setTaipei = (at: string) => vi.setSystemTime(new Date(`${at}+08:00`));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setTaipei("2026-12-31T23:59:00");
});
afterEach(() => {
  vi.useRealTimers();
});

describe("利率", () => {
  it("每萬元日息 20 元 → 紅燈，年利率 73%", () => {
    const f = find("借款新臺幣 10 萬元，每萬元日息 20 元，按日計息。", RATE);
    expect(f?.level).toBe("red");
    expect(f?.params).toEqual({ rate: 73 });
    expect(f?.detail).toBe("民法第 205 條規定，約定利率超過週年 16% 者，超過部分之約定無效。（由每萬元日息 20 元，即日息 0.2% 換算）");
  });

  it.each([
    ["利息以每萬元每日 20 元計算。", 73, "日息 0.2%"],
    ["乙方應按日利率 0.2% 支付利息。", 73, "日息 0.2%"],
    ["日息千分之二。", 73, "日息 0.2%"],
    ["每月利息 3%。", 36, "月息 3%"],
    ["利率：月 3%。", 36, "月息 3%"],
    ["借款人應每月支付本金 3% 之利息。", 36, "月息 3%"],
    // 同類寫法
    ["利息按每百元日息 5 分計算。", 18.25, "日息 0.05%"],
    ["日息每萬元 20 元。", 73, "日息 0.2%"],
    ["利息按日每壹萬元貳拾元計收。", 73, "日息 0.2%"],
    ["每１０，０００元日息２０元。", 73, "日息 0.2%"],
    ["每萬元之日息為 20 元。", 73, "日息 0.2%"],
    ["每萬元每月利息 200 元。", 24, "月息 2%"],
    ["借款日利率 0.2%。", 73, "日息 0.2%"],
    ["日息萬分之五。", 18.25, "日息 0.05%"],
    ["每日利息為本金之 0.2%。", 73, "日息 0.2%"],
    ["利率每日千分之二。", 73, "日息 0.2%"],
    ["每月利息 3 分。", 36, "月息 3%"],
    ["每個月利息為本金百分之三。", 36, "月息 3%"],
    ["利息每月按本金 3% 計算。", 36, "月息 3%"],
    ["每月 5 日前支付本金 3% 之利息。", 36, "月息 3%"],
    ["逾期應按日息千分之二計付遲延利息。", 73, "日息 0.2%"],
    ["日息千分之二，逾期另付違約金新臺幣 1,000 元。", 73, "日息 0.2%"],
  ])("%s → %d%%", (text, rate, from) => {
    const f = find(text, RATE);
    expect(f?.level).toBe("red");
    expect(f?.params).toEqual({ rate });
    expect(f?.detail).toContain(`${from} 換算）`);
  });

  it("對照：原本抓得到的寫法不變", () => {
    expect(find("年利率 30%。", RATE)?.params).toEqual({ rate: 30 });
    expect(find("月息 3 分。", RATE)?.params).toEqual({ rate: 36 });
    expect(find("日息 0.04%", "loan-rate-high")?.params).toEqual({ rate: 14.6 });
  });

  it.each([
    "逾期按日息萬分之五計付違約金",
    "逾期按日息千分之二計付滯納金",
    "逾期違約金按日利率 0.2% 計算",
    "逾期每日按日息千分之二計算，作為違約金",
    "每萬元每日 20 元之違約金",
    "日息萬分之一",
    "年利率 5%，利息按日計算",
    "每月利息依週年 5% 計算",
    "按月支付 5% 之利息",
    "利息按月支付 5%",
    "利息於每月 5 日支付，年利率 5%",
    "每月支付本金 5%，利息另計",
    "每月利息之 10% 作為代辦費",
    "依撥款日利率 2% 計算",
    "115 年 1 月 5 日利率 2%",
    "日息不得超過千分之二",
    "每萬元保險費每日 20 元",
    "每萬元日息 1 元",
  ])("%s → 沒有提示", (text) => {
    expect(ids(text)).toEqual([]);
  });

  it("括號裡的換算值四捨五入後略高於 16%，仍以寫明的年利率為準", () => {
    expect(ids("年利率 16%（日息約 0.044%）")).toEqual(["loan-rate-high"]);
  });

  it.each([
    "年利率 16%，即月息 1.34%",
    "年利率 16%，相當於每月利息 1.34%",
  ])("寫明是換算的才略過：%s", (text) => {
    expect(ids(text)).toEqual(["loan-rate-high"]);
  });

  it.each([
    "年利率16%，逾期後改按月息1.36%計息。",
    "年利率 16%（逾期後月息 1.36%）",
    "年利率 16%，逾期部分月息 1.36%",
  ])("另外約定的逾期利率只差一點點，也要提醒：%s", (text) => {
    expect(find(text, RATE)?.params).toEqual({ rate: 16.32 });
  });

  it("日息 4 元 5 角要連角一起算", () => {
    const f = find("借款每萬元日息4元5角。", RATE);
    expect(f?.params).toEqual({ rate: 16.425 });
    expect(f?.detail).toContain("（由每萬元日息 4 元 5 角，即日息 0.045% 換算）");
    expect(find("借款每萬元日息四元五角。", RATE)?.params).toEqual({ rate: 16.425 });
  });

  it("建議不再教人改用其他名目取利", () => {
    const f = runRiskCheck({ templateId: "loan", values: { rate: "20" }, fullText: "" }).find((x) => x.id === RATE);
    expect(f?.suggestion).toContain("超過 16% 部分之約定無效");
    expect(f?.suggestion).not.toContain("服務報酬");
  });
});

describe("違約金", () => {
  it.each([
    ["乙方逾期一日罰總價 1%。", 1],
    ["乙方逾期一日罰總價 1%，累計不超過總價 20%。", 1],
    ["乙方逾期一日罰總價1%，不得累計超過總價20%。", 1],
    ["逾期一天扣款總價百分之三，違約金無上限。", 3],
    ["乙方遲延一日扣報酬 1%。", 1],
    ["每遲一日罰 2%。", 2],
    ["逾期一日，應罰契約總額千分之六。", 0.6],
    ["逾期按日息千分之六計付違約金", 0.6],
    ["違約金以日息千分之六計算", 0.6],
    ["每逾一日按總價 1% 加計滯納金", 1],
  ])("%s → %d%%", (text, rate) => {
    const f = find(text, PENALTY);
    expect(f?.level).toBe("red");
    expect(f?.params).toEqual({ rate });
    expect(ids(text)).toEqual([PENALTY]);
  });

  it.each([
    "逾期一日以上者，應付違約金 10%",
    "逾期一日未付即解除契約，並付違約金 10%",
    "逾期一日罰總價1%，僅罰一次，不按日累計。",
    "逾期一日罰總價 1%，以一次為限",
    "逾期一日罰總價 1%，不得累計",
    "每日罰款 5,000 元",
    "逾期一日罰款 5,000 元，合計不超過總價 10%",
    "逾期按日息萬分之五計付違約金",
    "逾期一日罰總價 0.1%",
  ])("%s → 沒有提示", (text) => {
    expect(ids(text)).toEqual([]);
  });
});

describe("工時", () => {
  it.each([
    ["第三條 每日工作時間 9 時至 21 時，共 12 小時，月薪新臺幣 32,000 元。", 12],
    ["乙方每日工作時間為上午9時至下午9時，共12小時。", 12],
    ["每日工作時間自上午九時起至下午九時止，合計十二小時。", 12],
    ["工作時間：每日 09:00～21:00（共計 12 小時）", 12],
    ["每日工作時間 9 時至 21 時，共 12 小時（含休息 1 小時）", 11],
    ["每日工作時間 9 時至 21 時，共 12 小時。中午休息 1 小時。", 11],
    ["每日工作時間9時至19時，共10小時，午休1小時（休息時間60分鐘）。", 9],
    ["每日工作時間 9 時至 21 時，共 12 小時，午休 1 小時，晚間休息 1 小時", 10],
    ["每日工作時間 9 時至 21 時，共 12 小時，加班費另計", 12],
    ["每日工作時間 9 時至 21 時，每日共 12 小時", 12],
    ["每日工作時間 9 時至 21 時，共 12 小時。每週二日為休息日。", 12],
    ["每日工作時間9時至21時，共12小時。下班後應連續休息11小時。", 12],
    ["每日工作時間9時至21時，共12小時。每班之間連續休息11小時。", 12],
    ["每日工作時間 9 時至 21 時，共 12 小時，更換班次時應有 11 小時休息", 12],
    ["每日工作時間 9 時至 21 時，共 12 小時，中午休息 1 小時，下班後應休息 11 小時", 11],
  ])("%s → %d 小時", (text, hours) => {
    const f = find(text, HOURS);
    expect(f?.level).toBe("red");
    expect(f?.params).toEqual({ hours });
  });

  it.each([
    "每日工作時間 9 時至 18 時，共 9 小時（含休息 1 小時）",
    "每日工作時間 9 時至 18 時，中午休息 1 小時",
    "每日工作時間 9 時至 18 時",
    "每日工作時間 9 時至 18 時，共 9 小時，中午休息 1 小時",
    "每日工作時間 9 時至 18 時，共 9 小時。中午休息 1 小時。",
    "每日工作時間 9 時至 18 時，共 9 小時，扣除午休 1 小時",
    "每日工作時間 9 時至 18 時，共 9 小時，午休 12 時至 13 時",
    "每日工作時間 9 時至 18 時，共 8 小時（不含休息 1 小時）",
    "每日工作時間 9 時至 21 時，共 12 小時，含加班 4 小時",
    "每日工作時間9時至18時，共9小時（含連續休息1小時）。",
    "每日工作時間9時至21時，共12小時，其中正常工時8小時，加班4小時。",
    "每日工作時間 9 時至 21 時，共 12 小時（其中 4 小時為加班）",
    "每日營業時間 9 時至 21 時，共 12 小時",
  ])("%s → 沒有提示", (text) => {
    expect(ids(text)).toEqual([]);
  });
});

describe("薪資", () => {
  it.each([
    ["2026-12-31T23:59:00", 29500, 196],
    ["2027-01-01T00:00:00", 30900, 205],
  ])("台灣時間 %s：每月 %d、每小時 %d", (at, monthly, hourly) => {
    setTaipei(at);
    expect(find("月薪新臺幣 25,000 元", MONTHLY)?.params).toEqual({ salary: 25000, minWage: monthly });
    expect(find(`月薪新臺幣 ${monthly - 1} 元`, MONTHLY)?.level).toBe("red");
    expect(ids(`月薪新臺幣 ${monthly} 元`)).toEqual([]);
    const f = find(`時薪新臺幣 ${hourly - 1} 元`, HOURLY);
    expect(f?.level).toBe("red");
    expect(f?.title).toBe(`時薪 NT$${hourly - 1} 低於每小時最低工資 NT$${hourly}`);
    expect(ids(`時薪新臺幣 ${hourly} 元`)).toEqual([]);
  });

  it.each([
    ["第二條 甲方每月給付乙方薪資新臺幣 25,000 元。", 25000],
    ["每月薪資：NT$25,000", 25000],
    ["每月工資為新臺幣貳萬伍仟元整", 25000],
    ["月薪 2 萬 5 千元", 25000],
    ["甲方應於每月 5 日給付乙方薪資新臺幣 25,000 元", 25000],
    ["月薪 25,000 元至 32,000 元", 25000],
    ["月薪 2 至 3 萬元", 20000],
    ["月薪 25,000", 25000],
    ["月薪 25,000 元。乙方在職期間不得兼職。", 25000],
    ["月薪 25,000 元，另有年終獎金", 25000],
    ["月薪25000元，另有固定伙食津貼1000元。", 26000],
    ["月薪新臺幣 25,000 元整，外加伙食津貼每月新臺幣 2,000 元", 27000],
    ["月薪25000元，兼職須經甲方同意。", 25000],
    ["月薪 25,000 元。乙方如有兼職應事先告知甲方。", 25000],
    ["月薪28000元（底薪25000元及津貼3000元）。", 28000],
    ["月薪 25,000 元，調整工作地點須經雙方同意", 25000],
    ["月薪 25,000 元，提高職等另議", 25000],
    ["月薪 25,000 元，加班費另計。乙方負責津貼申請。", 25000],
  ])("%s → 月薪 %d 紅燈", (text, salary) => {
    const f = find(text, MONTHLY);
    expect(f?.level).toBe("red");
    expect(f?.params?.salary).toBe(salary);
  });

  it.each([
    ["時薪新臺幣 150 元。", 150],
    ["每小時工資 150 元", 150],
    ["時薪150元，調整工作地點須經雙方同意。", 150],
    ["試用期間時薪125元。試用期滿月薪30000元。", 125],
    ["試用期滿月薪 30,000 元，試用期間時薪 125 元", 125],
    ["部分工時人員，時薪 180 至 200 元", 180],
  ])("%s → 時薪 %d 紅燈", (text, hourly) => {
    expect(ids(text)).toEqual([HOURLY]);
    expect(find(text, HOURLY)?.params?.hourly).toBe(hourly);
  });

  it.each([
    "部分工時人員，每月薪資 15,000 元",
    "工讀生每月薪資 15,000 元",
    "乙方為兼職人員，月薪 15,000 元",
    "工作性質：兼職。月薪 15,000 元",
    "本職務為兼職，月薪 15,000 元",
    "月薪 25,000 元（底薪），另給職務加給 8,000 元",
    "月薪 25,000 元，調整後為 32,000 元",
    "底薪 25,000 元，另給全勤與職務加給共 8,000 元",
    "甲方每月給付乙方薪資 27,470 元，另有全勤獎金",
    "月薪 28,000 元，外加伙食津貼 3,000 元",
    "月薪 25,000 元，另有伙食津貼 1,000 元、職務加給依規定發給",
    "月薪：底薪 25,000 元，職務加給 8,000 元",
    "每月顧問費 20,000 元",
    "每月承攬報酬 20,000 元",
    "每月薪資扣款 500 元",
    "預支月薪 10,000 元",
    "月薪調升 3,000 元",
    "每月給付乙方薪資差額 5,000 元",
    "月薪由 25,000 元調整為 32,000 元",
    "原月薪 25,000 元，調整為 32,000 元",
    "違約金為月薪 2 個月",
    "月薪 30,000 元至 35,000 元",
    "月薪新臺幣　　　　元",
    "月薪 30,000 元，每小時工資 125 元",
    "平日每小時工資 125 元",
    "加班費按時薪 1.34 倍計算",
  ])("%s → 沒有提示", (text) => {
    expect(ids(text)).toEqual([]);
  });
});

describe("正常合約", () => {
  it("涵蓋 10 種範本", () => {
    expect(TEMPLATES).toHaveLength(10);
  });

  it.each(TEMPLATES.map((t) => [t.id, t] as const))("範本 %s 沒有誤報", (id, t) => {
    const amounts = Object.fromEntries(
      ["amount", "price", "fee", "salary", "rent", "deposit", "amount_owed"].map((k) => [k, "36000"]),
    );
    const doc = buildContractDocument(id, { ...t.defaults, ...amounts });
    const text = doc.clauses.map((c) => `第 ${c.n} 條 ${c.title}\n${c.body}`).join("\n");
    const found = runTextOnlyRiskCheck(text).map((f) => f.id);
    for (const bad of [RATE, "loan-rate-high", PENALTY, HOURS, MONTHLY, HOURLY]) {
      expect(found).not.toContain(bad);
    }
  });
});

describe("五萬字在 2 秒內跑完", () => {
  it.each([
    "借款每萬元日息 20 元，逾期一日罰總價 1%，每日工作時間 9 時至 21 時，共 12 小時，月薪 25,000 元，時薪 150 元。",
    "每萬元日息",
    "每一萬",
    "每日9時至",
    "每日工作時間9時至21時，",
    "每月利息",
    "利率每月支付本金",
    "逾期一日罰總價",
    "月薪新臺幣",
    "月薪（",
    "每月5日前應給付乙方",
    "不得兼職",
    "時薪150元",
    "日息1%",
    "休息1小時",
  ])("重複「%s」", (unit) => {
    const text = unit.repeat(Math.ceil(50_000 / unit.length)).slice(0, 50_000);
    const start = performance.now();
    runTextOnlyRiskCheck(text);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
