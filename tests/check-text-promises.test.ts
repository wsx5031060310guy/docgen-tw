import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runTextOnlyRiskCheck } from "../lib/risk-rules-text";
import { TEMPLATES, buildContractDocument } from "../lib/templates";

// 補上管轄與違約文字，避免「缺條款」提示干擾。全部為虛構合約文字。
const TAIL = "\n違約者應負損害賠償責任。\n雙方同意以臺灣臺北地方法院為第一審管轄法院。";
const check = (text: string) => runTextOnlyRiskCheck(text + TAIL);
const find = (text: string, id: string) => check(text).find((f) => f.id === id);
const ids = (text: string) => check(text).map((f) => f.id);
const amountTitle = (text: string) => find(text, "high-value-text")?.title;

describe("快檢頁承諾的三項", () => {
  it.each([
    ["借款年利率 36%", "loan-rate-over-16"],
    ["每日按報酬 1% 計付違約金", "penalty-rate-high"],
    ["每日工作時間 10 小時", "employ-over-8h"],
  ])("%s → 只有 %s 紅燈", (text, id) => {
    expect(check(text).map((f) => [f.id, f.level])).toEqual([[id, "red"]]);
  });
});

describe("利率", () => {
  it.each([
    ["借款年利率 36%", 36],
    ["借款年利率３６％", 36],
    ["週年利率為百分之36", 36],
    ["年息百分之三十六", 36],
    ["年息百分之十六點五", 16.5],
    ["年利率 5%，逾期後改按年利率 20% 計息", 20],
    ["借款期限逾一年者年利率為 36%", 36],
    ["乙方不得逾期並按年利率 36% 計息", 36],
    ["本借款年利率為百分之 36（約定利率不得逾年息百分之十六）", 36],
    ["年利率（單利）36%", 36],
    ["年利率由雙方議定（36%）", 36],
    ["年利率按借款本金 36% 計算", 36],
    ["年利率於逾期償還時為 36%", 36],
    ["借款年利率應高於20%。", 20],
    ["借款年利率必須超過18%", 18],
  ])("%s → %d%%", (text, rate) => {
    expect(find(text, "loan-rate-over-16")?.params).toEqual({ rate });
  });

  it("月息換算成年息並註明", () => {
    const red = find("借款月息 2%", "loan-rate-over-16");
    expect(red?.title).toContain("24%");
    expect(red?.detail.endsWith("（由月息 2% 換算）")).toBe(true);
    const yellow = find("月利率 1%", "loan-rate-high");
    expect(yellow?.level).toBe("yellow");
    expect(yellow?.params).toEqual({ rate: 12 });
    expect(find("月息 1.1%", "loan-rate-high")?.params).toEqual({ rate: 13.2 });
    expect(find("借款利息每月 2%", "loan-rate-over-16")?.params).toEqual({ rate: 24 });
    expect(find("借款月息 2 分", "loan-rate-over-16")?.params).toEqual({ rate: 24 });
    expect(find("借款月息兩分", "loan-rate-over-16")?.params).toEqual({ rate: 24 });
    for (const text of ["借款月息為本金百分之二。", "借款月息為本金之2%。", "月息按未償還本金 2% 計算", "月息 借款金額之 2%"]) {
      expect(find(text, "loan-rate-over-16")?.params, text).toEqual({ rate: 24 });
    }
    expect(find("年利率 36%", "loan-rate-over-16")?.detail).not.toContain("換算");
  });

  it.each([
    "年利率 5%",
    "年息不得超過 20%",
    "借款月息 .2%",
    "借款月息．２％",
    "借款月息 .2 分",
    "年利率另議（首期應償還本金20%）",
    "年利率另議首期應償還本金 20%",
    "年利率另議且首期應償還本金之 20%",
    "年利率由雙方議定（頭期款為 20%）",
    "年息 5 分",
    "年息為本金 20 分之 1",
    "利息每月支付，年利率 5%",
    "約定利率不得逾年息百分之十六",
    "約定利率不得超過週年利率 16%",
    "年利率以 20% 為上限",
    "年利率上限為 20%",
    "年利率 5%，手續費為本金 30%",
    "訂金為總價 30%",
    "月息須於30分鐘內支付。",
    "月息須於三十分鐘內支付。",
    "月息應於30分內付清",
    "借款年利率不應高於20%。",
  ])("%s → 沒有提示", (text) => {
    expect(ids(text)).toEqual([]);
  });
});

describe("違約金", () => {
  it.each([
    ["每日按報酬 1% 計付違約金", 1],
    ["每日按報酬１％計付違約金", 1],
    ["每逾一日按報酬百分之2計付違約金", 2],
    ["每逾一日，應按報酬百分之三計付違約金", 3],
    ["按日依報酬千分之六計付違約金", 0.6],
    ["罰款按報酬 1% 按日計算", 1],
    ["每日按 1,000,000 元之 1% 計付違約金", 1],
    ["每逾一日按報酬 1% 計付違約金，但違約金總額以報酬之 20% 為上限", 1],
    ["違約金按日計算，每日為報酬 1%", 1],
    ["違約金：每日 1%", 1],
    ["每逾一日按總價百分之一計罰", 1],
    ["每日按報酬 .6% 計付違約金", 0.6],
    ["違約金為報酬之1%，按日計付。", 1],
    ["違約金為報酬百分之二，並逐日計算", 2],
    ["每日按報酬 1% 計付，作為違約金", 1],
    ["乙方逾期交付，每日按報酬 1% 扣款，違約金總額以報酬之 20% 為上限", 1],
    ["每日報酬為總價 2%，逾期者每日按總價 1% 計付違約金", 1],
  ])("%s → %d%%", (text, rate) => {
    expect(find(text, "penalty-rate-high")?.params).toEqual({ rate });
  });

  it.each([
    "違約金總額以報酬之 20% 為上限",
    "每逾一日按報酬千分之五計付違約金",
    "每逾一日按報酬 0.1% 計付違約金，但違約金總額以報酬之 20% 為上限",
    "每逾一日計付違約金，總額不超過報酬 20%",
    "每日按報酬 .1% 計付違約金",
    "逾期每日按總價千分之五計罰",
    "乙方應每日回報進度，未回報者應給付報酬 10% 之違約金",
    "每日回報進度。違約金為報酬 10%",
    "每日報酬為總價 1%，違約金為總價 10%",
    "違約金為總價 10%，每日報酬為總價 1%",
    "每日報酬為總價 1% 且違約金為總價 10%",
    "違約金為總價 10% 且每日報酬為總價 1%",
    "每日報酬為總價 1%、違約金為總價 10%",
    "違約金另計，每日報酬為總價 1%",
    "報酬按日以總價 1% 計付，逾期違約金為總價 10%",
    "每日工作 8 小時且違約金為總價 10%",
  ])("%s → 沒有提示", (text) => {
    expect(ids(text)).toEqual([]);
  });
});

describe("工時", () => {
  it.each([
    ["每日工作時間 10 小時", 10],
    ["每天工作十小時", 10],
    ["工作時間為每日１２小時", 12],
    ["每日工作 9.5 個小時，每週 40 小時", 9.5],
    ["每日工作 10 小時且不含加班", 10],
    ["每日工作 10 小時，不包括加班時數", 10],
    ["每日工作時間（不含加班）為 10 小時", 10],
    ["每日工作不含加班 10 小時", 10],
    ["每日工作 10 小時加班費另計", 10],
    ["每日工作 10 小時且加班須經同意", 10],
    ["每日工作 10 小時加班 2 小時", 10],
    ["每日工作 10 小時、休息 1 小時", 10],
    ["每日工作時間扣除休息時間為 10 小時", 10],
    ["每日工作 10 小時（含休息 1 小時）", 9],
    ["每日工作 12 小時（含午休 1 小時、晚餐休息 1 小時及休息 30 分鐘）", 9.5],
    ["每日工作 8 小時至 10 小時", 10],
    ["每日工作時間應超過10小時。", 10],
    ["每日工作12小時，其中休息1小時", 11],
  ])("%s → %d 小時", (text, hours) => {
    expect(find(text, "employ-over-8h")?.params).toEqual({ hours });
  });

  it.each([
    "每週 40 小時",
    "每日工作 8 小時",
    "每日工作八小時，每週工作四十小時",
    "每週工作 40 小時",
    "機器每日運轉 20 小時",
    "每日工作時間連同加班不得超過 12 小時",
    "每日工作含加班共 12 小時",
    "每日工作 12 小時且已包含加班",
    "每日工作時間得延長至 12 小時",
    "每日工作 8 小時加班 9 小時",
    "每日工作 8 小時、休息時間 12 小時",
    "每日工作 8 小時且每日應有 11 小時之連續休息",
    "每日工作結束後至少間隔 11 小時",
    "每日工作後應有 11 小時休息",
    "每日工作 8 小時及待命 10 小時",
    "每日工作 9 小時（含休息 1 小時）",
    "每日工作時間共10小時（含午休1小時及休息1小時）。",
    "每日工作 9 小時，含 30 分鐘午休及 30 分鐘休息",
    "每日工作時間共10小時（含午休1小時及加班1小時）。",
    "每日上班前12小時應通知員工排班。",
    "應於每日工作開始 24 小時前通知",
    "乙方每日工作後 10 小時內回覆",
    "每日工作時間外 10 小時不得聯絡",
    "每日工作 8.5 小時，包含休息 30 分鐘",
    "每日工作時間共10小時（其中休息2小時）。",
    "每日工作時間共10小時，其中有休息2小時",
    "每日工作10小時，其中加班2小時",
    "每日工作時間不應超過10小時",
  ])("%s → 沒有提示", (text) => {
    expect(ids(text)).toEqual([]);
  });
});

describe("金額", () => {
  it.each([
    "聯絡電話 0912345678",
    "電話：02-23456789，傳真 0223456780",
    "統一編號 12345678",
    "甲方（統編：87654321）",
    "匯款帳號 1234567890123",
    "報酬匯款帳號（元大銀行）：1234567890123",
    "報酬匯入帳號：００１２３４５６７８９０",
    "帳號 1234567890123 元大銀行",
    "簽約日期 20260630",
    "報酬 20260630 前付清",
    "報酬應於 2026/06/30 前付清，民國 115 年 6 月 30 日生效",
    "報酬新臺幣 999,999 元",
    "總價新臺幣　　萬元整",
  ])("%s → 沒有金額提示", (text) => {
    expect(ids(text)).toEqual([]);
  });

  it.each([
    ["訂金 100,000 元，總價 5,000,000 元", "5,000,000"],
    ["總價新臺幣伍佰萬元整", "5,000,000"],
    ["總價 500 萬元", "5,000,000"],
    ["總價５，０００，０００元", "5,000,000"],
    ["契約金額為 5000000", "5,000,000"],
    ["NT$ 1,000,000", "1,000,000"],
    ["價金壹億貳仟萬元", "120,000,000"],
    ["價金 1.5 億元", "150,000,000"],
    ["價金 .5 億元", "50,000,000"],
    ["電話 0912345678，總價 2,000,000 元", "2,000,000"],
    ["契約總價NT$20,260,630。", "20,260,630"],
    ["報酬新臺幣 20260630", "20,260,630"],
    ["契約總價（含稅）：5,000,000。", "5,000,000"],
    ["契約總價（未稅）5,000,000。", "5,000,000"],
    ["契約總價（含 5% 稅）5,000,000。", "5,000,000"],
    ["報酬（詳附件 1）為 5,000,000", "5,000,000"],
    ["契約總價（新臺幣）為 5,000,000", "5,000,000"],
  ])("%s → NT$%s", (text, amount) => {
    expect(amountTitle(text)).toBe(`偵測到 NT$${amount} 之金額`);
  });
});

describe("外國管轄", () => {
  const foreign = (text: string) =>
    runTextOnlyRiskCheck(text).some((f) => f.id === "foreign-jurisdiction" && f.level === "red");

  it.each([
    "甲方為日本東京商社，雙方同意以臺灣臺北地方法院為管轄法院",
    "香港客戶同意由台北地方法院管轄",
    "甲方為美國公司。本約由被告所在地法院管轄",
    "甲方為美國公司\n本約由被告所在地法院管轄",
  ])("%s → 不亮", (text) => {
    expect(foreign(text)).toBe(false);
  });

  it.each([
    "由美國加州法院管轄",
    "以新加坡法院為專屬管轄",
    "香港客戶同意由台北地方法院管轄。另以新加坡法院為專屬管轄",
    "由美國加州法院管轄。香港客戶同意由台北地方法院管轄",
    "美國公司之臺灣分公司同意由美國加州法院管轄",
  ])("%s → 亮", (text) => {
    expect(foreign(text)).toBe(true);
  });
});

describe("正常合約與範例", () => {
  it("涵蓋 10 種範本", () => expect(TEMPLATES).toHaveLength(10));

  it.each(TEMPLATES.map((t) => [t.id, t] as const))("範本 %s 沒有誤報", (id, t) => {
    const amounts = Object.fromEntries(
      ["amount", "price", "fee", "salary", "rent", "deposit", "amount_owed"].map((k) => [k, "120000"]),
    );
    const doc = buildContractDocument(id, { ...t.defaults, ...amounts });
    const text = doc.clauses.map((c) => `第 ${c.n} 條 ${c.title}\n${c.body}`).join("\n");
    const found = runTextOnlyRiskCheck(text).map((f) => f.id);
    for (const bad of [
      "loan-rate-over-16", "loan-rate-high", "loan-rate-unclear", "penalty-rate-high", "penalty-rate-unclear", "employ-over-8h",
      "foreign-jurisdiction", "high-value-text",
    ]) {
      expect(found).not.toContain(bad);
    }
  });

  it("頁面範例文字查得出違約金與外國管轄", () => {
    const page = readFileSync(path.join(__dirname, "../app/check/page.tsx"), "utf8");
    const sample = page.match(/const SAMPLE = `([^`]+)`/)?.[1] ?? "";
    const found = runTextOnlyRiskCheck(sample).map((f) => f.id);
    expect(found).toContain("penalty-rate-high");
    expect(found).toContain("foreign-jurisdiction");
  });
});

describe("五萬字在 1 秒內跑完", () => {
  it.each([
    ["一般合約", "甲方每日按報酬 1% 計付違約金，年利率 5%，總價 5,000,000 元。"],
    ["沒有標點", "每日違約金年利率百分之三十六日本報酬"],
    ["全是數字", "9"],
    ["千分位", "1,111"],
    ["國字數字", "一百萬"],
    ["空白", " "],
    ["百分比", "1%"],
    ["國名", "日本"],
  ])("%s", (_name, unit) => {
    const text = unit.repeat(Math.ceil(50_000 / unit.length)).slice(0, 50_000);
    const start = performance.now();
    runTextOnlyRiskCheck(text);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
