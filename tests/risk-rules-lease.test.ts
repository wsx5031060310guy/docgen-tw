import { describe, expect, it } from "vitest";
import { englishRiskFinding } from "../lib/i18n/pages/contract-new";
import { runRiskCheck, type RiskFinding } from "../lib/risk-rules";
import { runTextOnlyRiskCheck } from "../lib/risk-rules-text";
import { TEMPLATES, buildContractDocument } from "../lib/templates";

const OVER = "lease-deposit-over-2-months";
const OVER_IF_HOME = "lease-deposit-over-2-months-if-home";
const SUBSIDY = "lease-no-rent-subsidy";
const TAX = "lease-no-tax-deduction";
const HOUSEHOLD = "lease-no-household-registration";
const ENTRY = "lease-landlord-enters-anytime";

// 補上管轄與違約文字，避免「缺條款」提示干擾。
const TAIL = "\n違約者應負損害賠償責任。\n雙方同意以臺灣臺北地方法院為第一審管轄法院。";
const HOME = "房屋租賃契約，供居住使用。每月租金新臺幣 15,000 元。";
const check = (text: string) => runTextOnlyRiskCheck(text + TAIL);
const ids = (text: string) => check(text).map((f) => f.id);
const home = (text: string) => ids(HOME + text);

const REPORTED = [
  "租賃契約",
  "每月租金新臺幣 15,000 元，押金四個月共 60,000 元。",
  "乙方不得申請租金補貼，不得將租金支出列為所得稅扣除額，亦不得遷入戶籍，違者沒收押金。",
  "甲方得隨時進入屋內查看，無須事先通知。",
].join("\n");

const wizard = (values: Record<string, string>): RiskFinding[] => {
  const all = { ...TEMPLATES.find((t) => t.id === "lease")!.defaults, party_a_name: "王甲", party_b_name: "陳乙", ...values };
  const fullText = buildContractDocument("lease", all).clauses.map((c) => c.body).join("\n");
  return runRiskCheck({ templateId: "lease", values: all, fullText });
};

describe("現況那份租約", () => {
  it("押金、補貼、報稅、戶籍、隨時進屋五項都列出", () => {
    const found = ids(REPORTED);
    expect([...found].sort()).toEqual([OVER, SUBSIDY, TAX, HOUSEHOLD, ENTRY].sort());
    expect(check(REPORTED).find((f) => f.id === OVER)).toMatchObject({ level: "red", params: { months: 4 } });
  });
});

describe("建約頁押金", () => {
  it("月租 20000、押金 100000：看不出用途時黃燈並寫明「如果是租來住的」", () => {
    const f = wizard({ address: "臺北市中正區測試路 1 號 5 樓", rent: "20000", deposit: "100000" });
    expect(f.map((x) => [x.id, x.level])).toEqual([[OVER_IF_HOME, "yellow"]]);
    expect(f[0].detail).toContain("押金 NT$100,000、月租 NT$20,000，約等於 5 個月租金");
    expect(f[0].detail).toContain("如果是租來住的");
  });

  it("地址寫明是住宅時紅燈，寫明是店面時不提醒", () => {
    expect(wizard({ address: "測試路 1 號 5 樓套房", rent: "20,000", deposit: "100,000" })[0]).toMatchObject({ id: OVER, level: "red" });
    expect(wizard({ address: "測試路 1 號 1 樓店面", rent: "20000", deposit: "100000" })).toEqual([]);
  });

  it.each([
    ["20000", "40000"], ["15000", "30000"], ["20000", "0"], ["20000", ""], ["20000", "  "], ["", "100000"], ["0", "100000"],
    ["20000", "NaN"], ["20000", "-1"],
  ])("月租 %s、押金 %s → 不提醒", (rent, deposit) => {
    expect(wizard({ address: "測試路 1 號套房", rent, deposit })).toEqual([]);
  });

  it("略高於二個月也提醒，不會顯示成剛好 2 個月", () => {
    expect(wizard({ address: "套房", rent: "20000", deposit: "40001" })[0].params).toEqual({ months: 2.01 });
  });

  it("把範本產生的全文貼到快檢，條文裡的「不得超過二個月」不會蓋掉實際押金", () => {
    const text = buildContractDocument("lease", { party_a_name: "王甲", party_b_name: "陳乙", address: "套房", rent: "20000", deposit: "100000" })
      .clauses.map((c) => c.body).join("\n");
    expect(check(text).find((f) => f.id === OVER)?.params).toEqual({ months: 5 });
  });
});

describe("快檢押金寫法", () => {
  it.each([
    ["押金四個月。", 4],
    ["押金為新臺幣60,000元。", 4],
    ["押租金 60,000 元。", 4],
    ["押租金：陸萬元整。", 4],
    ["押金６０，０００元。", 4],
    ["押金新臺幣 6 萬元，乙方應於簽約時付清。", 4],
    ["保證金為三個月租金。", 3],
    ["保證金為３個月租金。", 3],
    ["擔保金參個月。", 3],
    ["乙方應交付押金，雙方約定為四個月租金。", 4],
    ["押金 60,000 元（相當於四個月租金）。", 4],
    ["押金兩個半月。", 2.5],
    ["押金為月租金之三倍。", 3],
    ["乙方應交付四個月租金作為押金。", 4],
    ["簽約時支付四個月押金。", 4],
    ["付款方式：押三付一。", 3],
    ["押金三個月，押金於退租後一個月內返還。", 3],
    ["押金不得超過二個月租金，雙方約定為三個月。", 3],
  ])("%s → %d 個月", (text, months) => {
    expect(check(HOME + text).find((f) => f.id === OVER)).toMatchObject({ level: "red", params: { months } });
  });

  it.each([
    "租金每月 15,000 元，押金 60,000 元。",
    "租金新臺幣壹萬伍仟元整，乙方應於每月 5 日前給付。押金陸萬元整。",
    "乙方應於每月 5 日前給付租金 15,000 元。押金 60,000 元。",
    "月租 15000 元，押金 60000 元。",
    "租金 15,000 元/月，押金 60,000 元。",
  ])("月租寫法：%s", (text) => {
    expect(check(`住宅租賃契約。${text}`).find((f) => f.id === OVER)?.params).toEqual({ months: 4 });
  });

  it.each([
    "押金兩個月。",
    "押金二個月租金，共 30,000 元。",
    "押金 30,000 元。",
    "押金 0 元。",
    "押金＿＿元。",
    "免收押金。",
    "押金不得超過二個月租金。",
    "押金不得超過三個月租金。",
    "押金於退租後一個月內返還。",
    "押金於點交後三個月返還。",
    "押金二個月，租期屆滿四個月前通知。",
    "租期屆滿四個月前通知。",
    "租期四個月，押金一個月。",
    "押金 30,000 元，租期十二個月。",
    "押金由甲方收取，租金每三個月繳一次。",
    "乙方積欠租金達四個月，押金得抵充之。",
    "退租後三個月押金無息返還。",
    "付款方式：押二付一。",
    "押金 30,000 元，違約金 60,000 元。",
  ])("%s → 不提醒押金", (text) => {
    const found = home(text);
    expect(found).not.toContain(OVER);
    expect(found).not.toContain(OVER_IF_HOME);
  });

  it("只有押金金額、讀不到月租時不判斷", () => {
    expect(ids("住宅租賃契約。押金 60,000 元。")).toEqual([]);
    expect(ids("住宅租賃契約。每年租金 180,000 元，押金 60,000 元。")).toEqual([]);
  });

  it.each([
    "店面租賃契約，每月租金 15,000 元，押金三個月。",
    "房屋租賃契約，租賃房屋供營業使用。押金三個月。",
    "辦公室租賃契約，押金三個月。",
    "廠房租賃契約，押金三個月。",
    "土地租賃契約，押金三個月。",
    "停車位租賃契約，押金三個月。",
    "設備租賃契約，保證金為三個月租金。",
  ])("不是住宅，不可以是紅燈：%s", (text) => {
    expect(check(text).filter((f) => f.level === "red")).toEqual([]);
    expect(ids(text)).not.toContain(OVER);
  });

  it.each(["租賃契約。押金三個月。", "租賃契約。一樓店面、二樓住家。押金三個月。"])("看不出用途時黃燈：%s", (text) => {
    const f = check(text).find((x) => x.id === OVER_IF_HOME);
    expect(f?.level).toBe("yellow");
    expect(f?.detail).toContain("如果是租來住的");
  });

  it.each([
    "住宅租賃契約，不得供營業使用。押金三個月。",
    "房屋租賃契約，附車位。押金三個月，匯入測試商業銀行帳戶。",
    "房屋租賃契約，承租人應愛惜設備。押金三個月。",
  ])("順帶提到營業、車位、設備時仍是住宅：%s", (text) => {
    expect(ids(text)).toContain(OVER);
  });
});

describe("禁止補貼、報稅、遷戶籍", () => {
  it.each([
    ["乙方不可向政府申請任何租金補貼。", [SUBSIDY]],
    ["承租人不能申請租補。", [SUBSIDY]],
    ["租金補貼乙方不得申請。", [SUBSIDY]],
    ["乙方同意不申請租金補貼。", [SUBSIDY]],
    ["乙方不得申報租金支出。", [TAX]],
    ["承租人不得持本契約報稅。", [TAX]],
    ["禁止將戶籍遷入。", [HOUSEHOLD]],
    ["甲方不同意乙方設立戶籍。", [HOUSEHOLD]],
    ["乙方不得設籍。", [HOUSEHOLD]],
    ["乙方不得遷入戶籍、申請租金補貼或申報租金支出。", [HOUSEHOLD, SUBSIDY, TAX]],
  ])("%s", (text, expected) => {
    expect(home(text).sort()).toEqual([...expected].sort());
  });

  it.each([
    "乙方得申請租金補貼。",
    "乙方得遷入戶籍。",
    "出租人不得禁止承租人申報租金支出。",
    "出租人不得任意禁止承租人遷入戶籍。",
    "甲方不得拒絕乙方申請租金補貼。",
    "出租人不得約定承租人不得遷入戶籍。",
    "乙方不得轉租，但得遷入戶籍。",
    "乙方不得將租金所得申報為甲方所得。",
    "乙方不得將租金自行扣抵修繕費用。",
    "租約終止後乙方應遷出戶籍，不得拖延。",
    "乙方不得以未能申請租金補貼為由拒付租金。",
  ])("%s → 不提醒", (text) => {
    expect(home(text)).toEqual([]);
  });

  it("寫明適用條件；店面租約不提醒", () => {
    for (const f of check(REPORTED).filter((x) => [SUBSIDY, TAX, HOUSEHOLD].includes(x.id))) {
      expect(f.detail).toContain("租來住的房子，而且這一條是房東事先擬好的制式契約條款");
      expect(f.detail).toContain("店面、辦公室等不是租來住的租約，不適用");
    }
    expect(ids("店面租賃契約。乙方不得申請租金補貼，不得申報租金支出，亦不得遷入戶籍。")).toEqual([]);
  });
});

describe("房東隨時進屋", () => {
  it.each([
    "甲方得隨時進入屋內。",
    "出租人得不經通知進入租賃物。",
    "房東可隨時入內檢查。",
    "甲方得進入屋內，不另行通知。",
    "乙方同意甲方得隨時進入屋內。",
    "乙方不得拒絕甲方隨時進入屋內查看。",
    "甲方得未經乙方同意進入屋內。",
  ])("%s → 黃燈", (text) => {
    expect(check(HOME + text).map((f) => [f.id, f.level])).toEqual([[ENTRY, "yellow"]]);
  });

  it.each([
    "甲方進入屋內應於三日前通知乙方。",
    "緊急修繕時得進入。",
    "緊急修繕時，甲方得隨時進入屋內，無須事先通知。",
    "甲方進入屋內應於三日前通知乙方，但緊急情況無須通知。",
    "甲方不得隨時進入屋內。",
    "甲方未經通知不得進入屋內。",
    "乙方得隨時進入屋內。",
    "經乙方同意，甲方得隨時進入屋內。",
  ])("%s → 不提醒", (text) => {
    expect(home(text)).toEqual([]);
  });

  it("不把公告沒有的句子說成有", () => {
    const f = check(REPORTED).find((x) => x.id === ENTRY)!;
    expect(f.detail + f.suggestion).not.toMatch(/未經(?:承租人)?同意不得進入/);
    expect(f.detail).toContain("不是說這一條一定無效");
  });
});

describe("說明與英文", () => {
  it("每一項都有說明、法源、建議與不含中文的英文", () => {
    const all = [...check(REPORTED), ...check("租賃契約。押金三個月。")];
    expect(new Set(all.map((f) => f.id)).size).toBe(6);
    for (const f of all) {
      expect(f.legalBasis.length).toBeGreaterThan(0);
      const en = englishRiskFinding(f);
      for (const key of ["title", "detail", "suggestion"] as const) {
        expect(f[key].trim()).not.toBe("");
        expect(en[key]).not.toMatch(/[㐀-鿿]/u);
      }
    }
    expect(englishRiskFinding(all[0]).title).toBe("Deposit of 4 months' rent is above the two-month limit");
  });
});

describe("其他範本", () => {
  it.each(["loan", "freelance", "employ", "nda"])("%s 沒有任何租賃提醒", (id) => {
    const t = TEMPLATES.find((x) => x.id === id)!;
    const values = { ...t.defaults, rent: "20000", deposit: "100000", amount: "36000", salary: "36000" };
    const fullText = buildContractDocument(id, values).clauses.map((c) => c.body).join("\n");
    const found = [...runRiskCheck({ templateId: id, values, fullText }), ...runTextOnlyRiskCheck(fullText)];
    expect(found.filter((f) => f.id.startsWith("lease-"))).toEqual([]);
  });
});

describe("審查補的反例", () => {
  const L = "住宅租賃契約。每月租金15000元。";
  it.each([
    ["分期繳清的月數不是押金月數", L + "押金分三個月繳清，總額30000元。", []],
    ["分期繳清，但總額超過二個月", L + "押金共60000元，分三個月繳清。", [OVER]],
    ["檢查漏水不是緊急狀況", L + "甲方得隨時進入屋內檢查漏水情形，無須事先通知乙方。", [ENTRY]],
    ["防止火災是平常巡查", L + "甲方為防止火災，得隨時進入屋內。", [ENTRY]],
    ["真的漏水或火災", L + "屋內發生漏水、火災等緊急情況時，甲方得逕行進入處理，無須事先通知。", []],
    ["承租人向甲方繳租，不是把甲方定義成承租人", L + "承租人應向甲方繳納租金。乙方不得申請租金補貼。甲方得隨時進入屋內，無須事先通知。", [SUBSIDY, ENTRY]],
    ["承租人寫明是甲方", "住宅租賃契約。承租人：王甲（以下簡稱甲方）。出租人：陳乙（以下簡稱乙方）。乙方得隨時進入屋內，無須事先通知。", [ENTRY]],
    ["承租人寫明是甲方，甲方自己進出", "住宅租賃契約。承租人王甲（甲方）、出租人陳乙（乙方）。甲方得隨時進出屋內。", []],
    ["附近有便利商店還是住宅", "房屋租賃契約。每月租金15000元，押金三個月。乙方不得申請租金補貼。附近有便利商店。", [OVER, SUBSIDY]],
    ["房屋位於商店街還是住宅", "房屋租賃契約。房屋位於商店街旁。每月租金15000元，押金三個月。", [OVER]],
    ["房屋供店面使用", "房屋租賃契約。房屋供乙方作為店面使用。每月租金15000元，押金三個月。", []],
    ["租賃標的是辦公室", "房屋租賃契約。租賃標的為三樓辦公室。每月租金15000元，押金六個月。", []],
    ["後面才寫上限，實收二個月", L + "押金以三個月租金為上限，本次收取30000元。", []],
    ["後面才寫上限，實收四個月", L + "押金以三個月租金為上限，本次收取60000元。", [OVER]],
    ["三個月租金以下", L + "押金為三個月租金以下，實收30000元。", []],
    ["押金就是三個月", L + "押金為三個月租金。", [OVER]],
    ["不得要求事先通知＝不必通知", L + "甲方得隨時進入屋內，乙方不得要求事先通知。", [ENTRY]],
    ["要先通知就不提醒", L + "甲方進入屋內，應事先通知乙方。", []],
    ["限制的是別人的戶籍", L + "乙方得遷入戶籍，但不得將未實際居住者之戶籍遷入本址。", []],
    ["不得讓非承租人設籍", L + "乙方不得讓非承租人設籍。", []],
    ["不得以他人名義申請補貼", L + "乙方不得以他人名義申請租金補貼。", []],
    ["自己和別人都不行", L + "乙方不得將本人或他人戶籍遷入本址。", [HOUSEHOLD]],
    ["轉租和遷戶籍一起禁止", L + "乙方不得轉租他人或遷入戶籍。", [HOUSEHOLD]],
    ["月租後面接匯款帳號", "住宅租賃契約。每月租金NT$15000（匯款帳號1234567890）。押金60000元。", [OVER]],
    ["月租後面接電話", "住宅租賃契約。每月租金15000，聯絡電話0912345678。押金60000元。", [OVER]],
    ["押金後面接匯款帳號", L + "押金30000元，匯入帳號1234567890。", []],
    ["趁承租人外出進屋", L + "甲方得於乙方外出期間隨時進入屋內，無須事先通知。", [ENTRY]],
    ["承租人不在時進屋，沒有得字", L + "甲方於乙方不在時逕行進入屋內。", [ENTRY]],
    ["承租人同意房東隨時進屋", L + "乙方同意甲方得隨時進入屋內。", [ENTRY]],
    ["承租人自己進出", L + "經甲方交付鑰匙後，乙方得隨時進出屋內。", []],
    ["還屋以後才進屋", L + "租賃契約終止且乙方完成返還房屋後，甲方得隨時進入屋內。", []],
    ["租期屆滿後才進屋", L + "租期屆滿後甲方得隨時進入屋內。", []],
    ["租期屆滿前帶看，仍在租期內", L + "租期屆滿前一個月，甲方得隨時進入屋內帶看，無須通知。", [ENTRY]],
    ["只進公共區域", L + "甲方得隨時進入公共區域巡視。", []],
    ["不得持偽造收據報稅", L + "乙方得依法申報租金支出，但不得持偽造收據報稅。", []],
    ["不得重複申請補貼", L + "乙方得依法申請租金補貼，但不得重複申請租金補貼。", []],
    ["不得以本租約為由申請補貼", L + "乙方不得以本租約為由申請租金補貼。", [SUBSIDY]],
    ["不得以本租約為由報稅", L + "乙方不得以本租約為由申報租金支出。", [TAX]],
    ["不得以申請補貼為由漲租", L + "甲方不得以乙方申請租金補貼為由調漲租金。", []],
    ["不得因申請補貼，漲租", L + "不得因承租人申請租金補貼，調漲租金或終止租約。", []],
    ["通知寫在更後面", L + "甲方得隨時進入屋內查看，乙方應配合，但甲方應於三日前通知乙方。", []],
    ["後面是承租人通知房東", L + "甲方得隨時進入屋內查看，乙方應配合，乙方如需修繕應通知甲方。", [ENTRY]],
    ["押金調降，用新的", L + "雙方同意押金由60000元調降為30000元。", []],
    ["押金原為，現改為", L + "押金原為60000元，現改為30000元。", []],
    ["押金調高，用新的", L + "雙方同意押金由30000元調高為60000元。", [OVER]],
    ["押金月數調降", L + "押金由四個月租金調降為二個月租金。", []],
    ["未經同意不得進入", L + "甲方得隨時進入屋內，但未經乙方同意不得進入。", []],
    ["未經同意，不得進入（中間有逗號）", L + "甲方因修繕得隨時進入屋內，惟未經乙方同意，甲方不得進入。", []],
    ["未事先通知不得為之", L + "甲方得隨時進入屋內查看，但未事先通知乙方者不得為之。", []],
    ["未通知乙方不得進入", L + "甲方得隨時進入屋內，惟未通知乙方不得進入。", []],
    ["沒通知就可以拒絕", L + "甲方進入屋內前，如未通知乙方，乙方得拒絕其進入。", []],
    ["承租人未通知，房東得終止", L + "甲方得隨時進入屋內，乙方未通知甲方者，甲方得終止契約。", [ENTRY]],
    ["承租人未經房東同意不得帶人進入", L + "甲方得隨時進入屋內，乙方未經甲方同意不得帶人進入。", [ENTRY]],
    ["未經同意亦得進入", L + "甲方未經乙方同意亦得進入屋內。", [ENTRY]],
    ["房屋買賣的戶籍", "房屋買賣契約。買方於交屋前不得遷入戶籍。", []],
    ["買賣契約提到現有租客", "房屋買賣契約。本屋目前出租中，買方於點交前不得遷入戶籍。", []],
    ["只貼一條戶籍", "乙方不得將戶籍遷入。", [HOUSEHOLD]],
    ["後面的通知是講調租金", L + "甲方得隨時進入屋內，乙方應配合，租金調整應於三十日前通知乙方。", [ENTRY]],
    ["緊接著的通知是講調租金", L + "甲方得隨時進入屋內，租金調整應於三十日前通知乙方。", [ENTRY]],
    ["通知用書面或通訊軟體", L + "甲方得隨時進入屋內查看，但應於三日前以書面或通訊軟體通知乙方。", []],
    ["房東不得允許承租人遷戶籍", L + "甲方不得允許乙方遷入戶籍。", [HOUSEHOLD]],
    ["房東不得同意承租人申請補貼", L + "甲方不得同意乙方申請租金補貼。", [SUBSIDY]],
    ["房東不得拒絕承租人遷戶籍", L + "甲方不得拒絕乙方遷入戶籍。", []],
    ["大樓內之租賃房屋", L + "甲方得隨時進入大樓內之租賃房屋，無須事先通知。", [ENTRY]],
    ["社區內承租人住處", L + "甲方得隨時進入社區內乙方住處。", [ENTRY]],
    ["大樓公共區域", L + "甲方得隨時進入大樓之公共區域、機房及樓梯間。", []],
    ["並未放棄申請補貼", L + "乙方並未放棄申請租金補貼之權利。", []],
    ["並未放棄報稅", L + "乙方並未放棄申報租金支出之權利。", []],
    ["並未放棄遷戶籍", L + "乙方並未放棄遷入戶籍之權利。", []],
    ["無權申請補貼", L + "乙方無權申請租金補貼。", [SUBSIDY]],
    ["房東無權拒絕", L + "甲方無權拒絕乙方申請租金補貼。", []],
    ["放棄申請補貼", L + "乙方放棄申請租金補貼之權利。", [SUBSIDY]],
    ["不得虛設戶籍", L + "乙方不得虛設戶籍。", []],
    ["不得因申請補貼漲租", L + "不得因承租人申請租金補貼而調漲租金。", []],
    ["不得以本租約報稅", L + "乙方不得以本租約報稅。", [TAX]],
    ["免收押金", L + "雙方同意免收押金60000元。", []],
    ["不另收押金", L + "甲方不另收取押金60000元。", []],
    ["免收管理費，押金照收", L + "免收管理費，押金60000元。", [OVER]],
    ["月租寫成範圍，用高的算", "住宅租賃契約。每月租金15000至20000元。押金40000元。", []],
  ])("%s", (_, text, expected) => {
    expect(ids(text).filter((id) => id.startsWith("lease-")).sort()).toEqual([...expected].sort());
  });
});

describe("五萬字在 2 秒內跑完", () => {
  it.each([REPORTED, "甲方於乙方外", "免收免繳", "租期屆滿", "乙方不得將未實際居住者", "不得要求", "押金以三個月租金為上", "每月租金15000至", "押金，" + "共計".repeat(16) + "甲1元。", "押金，" + "給付".repeat(18) + "甲1元。", "押金，" + "NT$".repeat(12) + "甲1元。", "承租人", "房屋供", "店面", "檢查漏水", "分三個月", "押金", "押金1元", "不得", "禁止承租人", "甲方得隨時進入", "每月租金1元", "不得申請"])("重複「%s」", (unit) => {
    const text = unit.repeat(Math.ceil(50_000 / unit.length)).slice(0, 50_000);
    const start = performance.now();
    runTextOnlyRiskCheck(text);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

it("同一句寫很多次進入屋內，不會越算越慢", () => {
  const started = performance.now();
  runTextOnlyRiskCheck("住宅租賃契約。" + "進入屋內，".repeat(9998));
  runTextOnlyRiskCheck("住宅租賃契約。" + "未經乙方同意，".repeat(7000));
  expect(performance.now() - started).toBeLessThan(2000);
});
