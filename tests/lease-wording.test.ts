import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { englishRiskFinding } from "../lib/i18n/pages/contract-new";
import { runTextOnlyRiskCheck } from "../lib/risk-rules-text";

// 題庫每行是「代號 空格 句子」；「-」是不該有任何租約提醒，好幾個字母是好幾種提醒都要有。
const CODES: Record<string, string> = {
  "lease-deposit-over-2-months": "D",
  "lease-no-rent-subsidy": "S",
  "lease-no-tax-deduction": "T",
  "lease-no-household-registration": "H",
  "lease-landlord-enters-anytime": "E",
};
const sorted = (codes: string) => [...codes].sort().join("");
const lease = (text: string) => runTextOnlyRiskCheck(text).filter((f) => f.id.startsWith("lease-"));
const found = (text: string) => sorted(lease(`住宅租賃契約。${text}`).map((f) => CODES[f.id] ?? `(${f.id})`).join("")) || "-";
const load = (file: string) =>
  readFileSync(path.join(__dirname, "fixtures", file), "utf8").split("\n").filter(Boolean).map((line) => {
    const space = line.indexOf(" ");
    return { expected: sorted(line.slice(0, space)), text: line.slice(space + 1) };
  });

describe.each([
  ["題庫 260 句", "lease-wording-260.txt", 260],
  ["另寫的 40 句", "lease-wording-extra-40.txt", 40],
  ["開發時補的反例", "lease-wording-regression.txt", 230],
])("%s", (_, file, atLeast) => {
  const cases = load(file);
  it("題庫沒有少句子", () => expect(cases.length).toBeGreaterThanOrEqual(atLeast));
  it.each(cases)("$expected $text", ({ expected, text }) => expect(found(text)).toBe(expected));
});

it.each([
  "甲方不得因乙方申請租金補貼而終止租約",
  "乙方申請租金補貼時，甲方應配合提供文件",
  "乙方以不實資料申請租金補貼者，甲方得終止租約",
  "租約終止後乙方未遷出戶籍者，應賠償甲方",
  "乙方得遷入戶籍，租約屆滿應遷出，逾期甲方得請求賠償",
  "本屋不提供停車位，乙方得設籍",
  "辦公室租約。本址不提供公司登記及設籍",
  "甲方不得拒絕乙方申請",
  "甲方拒絕乙方申請補貼者，乙方得終止租約",
])("不可以誤報：%s", (text) => {
  for (const s of [text, `${text}。`, `住宅租賃契約。${text}。`]) expect(lease(s).map((f) => f.id), s).toEqual([]);
});

describe("變相限制不說成一定無效", () => {
  const only = (text: string) => {
    const all = lease(`住宅租賃契約。${text}`);
    expect(all, text).toHaveLength(1);
    return all[0];
  };
  it.each([
    "承租人如欲申辦租金補貼，須先取得出租人書面同意。",
    "承租人如申請租金補助，視同違約，甲方得終止租約。",
    "承租人須經出租人同意始得申報租賃費用支出。",
    "乙方如以本約列報房屋租金支出，即視為違約。",
    "房客要遷戶口，得先經房東同意。",
    "未得屋主書面許可，承租人不得入戶籍。",
    "房客若把戶籍遷入，押金全數沒收。",
  ])("%s", (text) => {
    const f = only(text);
    expect(f.title).toContain("變相限制");
    expect(f.detail).toContain("不是說這一條一定無效");
    expect(f.detail).not.toContain("違反的條款無效");
    expect(f.legalBasis.join()).not.toContain("§17");
    const en = englishRiskFinding(f);
    expect(en.title).toContain("Indirect limit");
    expect(en.detail).toContain("not a statement that the clause is void");
    expect(en.title + en.detail + en.suggestion).not.toMatch(/[㐀-鿿]/u);
  });
  it("直接禁止的照原本的說明；兩種都寫時用直接禁止的", () => {
    for (const text of ["本屋不接受租金補貼申請。", "申請租補須經房東同意。乙方不得申請租金補貼。"]) {
      const f = only(text);
      expect(f.title).toBe("禁止承租人申請租金補貼");
      expect(englishRiskFinding(f).title).toBe("Tenant may not apply for a rent subsidy");
    }
  });
});

it("口語金額、分次、百分比算出正確的月數", () => {
  const months = (text: string) => lease(`住宅租賃契約。${text}`)[0]?.params?.months;
  expect(months("每月房租一萬五，簽約要付四萬五押金。")).toBe(3);
  expect(months("月租八千五，押金三萬四。")).toBe(4);
  expect(months("月租一萬零五百元，押金四萬二。")).toBe(4);
  expect(months("每月租金18,000元，押金分兩次繳，每次27,000元。")).toBe(3);
  expect(months("押金按月租額之百分之二百五十計收。")).toBe(2.5);
  expect(months("押金：□一個月 ■四個月")).toBe(4);
});

describe("前半沒寫「如」，後半用「即」「視同」接後果，也是變相限制", () => {
  it.each([
    ["S", "乙方申請租金補貼，甲方即得終止租約。"],
    ["S", "乙方申請租金補貼，視同違約。"],
    ["S", "房客申請租補，租金即調漲兩千元。"],
    ["H", "乙方將戶籍遷入本屋，甲方得立即終止租約。"],
    ["H", "乙方設籍，押金即沒收。"],
    ["T", "乙方以租金報稅，即視為違約。"],
    ["-", "乙方申請租金補貼，甲方即應提供租約影本。"],
    ["-", "乙方申請租金補貼，甲方即不得終止租約。"],
    ["-", "乙方申請租金補貼，乙方即得終止租約。"],
    ["-", "乙方得申請租金補貼，違反其他約定者，甲方即得終止租約。"],
    ["-", "乙方設籍並積欠租金二個月，甲方即得終止租約。"],
    ["-", "乙方設籍後如擅自轉租，甲方即得終止租約。"],
    ["-", "乙方無須設籍，甲方即得終止租約。"],
    ["-", "甲方拒絕乙方申請租金補貼，乙方即得終止租約。"],
    ["-", "乙方以不實資料申請租金補貼，甲方即得終止租約。"],
  ])("%s %s", (expected, text) => {
    expect(found(text)).toBe(expected);
    if (expected !== "-") expect(lease(`住宅租賃契約。${text}`)[0].title).toContain("變相限制");
  });
});

it("分次繳押金：每次的上限、調整前的金額、免收的金額不拿來相乘", () => {
  const deposit = (text: string) => lease(`住宅租賃契約。月租15000元，押金分兩次繳，${text}`)[0]?.params?.months;
  for (const text of [
    "每次以30000元為上限，實收每次15000元。", "每次不超過30000元，實收每次15000元。", "每次最高30000元，實收每次15000元。", "每次以30000元為上限。",
    "每次以30000元為上限，實收共30000元。", "每次30000元調降為15000元。", "每次30000元，但免予收取。", "每次以30000元為上限，月租金15000元。", "每次15000元，共30000元。",
  ]) expect(deposit(text), text).toBeUndefined();
  for (const text of ["每次30000元。", "每次以40000元為上限，實收每次30000元。", "每次40000元調降為30000元。", "每次不得低於30000元。", "每次以40000元為上限，實收共60000元。"])
    expect(deposit(text), text).toBe(4);
});

it("另收的保證金寫在主押金前面也要加總；同一筆換名稱再講、寫的是總數就不加", () => {
  const deposit = (text: string) => lease(`住宅租賃契約。月租15000元，${text}`)[0]?.params?.months;
  for (const [text, months] of [
    ["另收履約保證金15000元，押金30000元。", 3], ["押金30000元，另收履約保證金15000元。", 3], ["另收履約保證金15000元。押金30000元。", 3],
    ["另收履約保證金一個月租金，押金二個月租金。", 3], ["另收履約保證金15000元，押金二個月。", 3], ["另收履約保證金30000元，押金30000元。", 4],
    ["另收履約保證金10000元，另收擔保金5000元，押金30000元。", 3], ["乙方另付押金45000元。", 3],
  ] as const) expect(deposit(text), text).toBe(months);
  for (const text of [
    "另收履約保證金5000元，押金15000元。", "另付押金30000元。保證金30000元於退租時返還。", "另付押金30000元。保證金為二個月租金。", "另付押金30000元。押金為二個月租金。",
    "另付押金30000元，即租賃保證金二個月租金。", "另收履約保證金15000元，連同押金共30000元。", "另收履約保證金15000元，押金（含履約保證金）共30000元。",
    "乙方另付押金30000元，租賃保證金30000元於退租時無息返還。",
    "另付履約保證金30000元。履約保證金30000元於退租時返還。",
  ]) expect(deposit(text), text).toBeUndefined();
});

it("押金寫在金額後面：付款期限不影響，退還、上限、租期屆滿仍不算", () => {
  const deposit = (text: string) => lease(`住宅租賃契約。月租15000元，${text}`)[0]?.params?.months;
  for (const text of [
    "乙方應於簽約前支付60000元作為押金。", "乙方應於入住前支付60000元作為押金。", "乙方應提前支付60000元作為押金。", "乙方應於1月5日前支付60000元作為押金。",
    "乙方應於簽約後支付60000元作為押金。", "乙方應於交屋日前給付四個月租金作為押金。", "乙方應於租約生效前支付60000元之押金。",
  ]) expect(deposit(text), text).toBe(4);
  for (const text of [
    "乙方應於簽約前支付30000元作為押金。", "甲方應於租期屆滿前返還60000元押金。", "甲方應於租期屆滿三十日前給付60000元押金。", "甲方於簽約前不得收取60000元作為押金。",
    "調整前60000元作為押金。", "甲方應於點交後給付60000元之押金。",
  ]) expect(deposit(text), text).toBeUndefined();
});

describe("房東的處罰和對承租人的保護要分開；緊急要是進屋的條件", () => {
  it.each([
    ["S", "乙方如申請租金補貼，甲方不予續租。"],
    ["S", "乙方如申請租金補貼，甲方不續約。"],
    ["S", "乙方如申請租金補貼，甲方須終止租約。"],
    ["S", "乙方如申請租金補貼，甲方應將租金調漲兩千元。"],
    ["H", "乙方如將戶籍遷入，甲方應沒收押金。"],
    ["H", "乙方如將戶籍遷入，甲方應不予續租。"],
    ["T", "乙方如報稅，房東應立即終止租約。"],
    ["-", "乙方如申請租金補貼，甲方不得不續租。"],
    ["-", "乙方如申請租金補貼，甲方不得沒收押金。"],
    ["-", "乙方如申請租金補貼，甲方不因此調漲租金。"],
    ["-", "乙方如申請租金補貼，甲方應返還溢收之違約金。"],
    ["-", "乙方如將戶籍遷入，甲方應負擔因此產生之罰款。"],
    ["-", "乙方如申請租金補貼，甲方應停止調漲租金。"],
    ["-", "乙方如將戶籍遷入，甲方應配合提供文件。"],
    ["E", "甲方得隨時進入屋內且應投保火災保險。"],
    ["E", "甲方得隨時進入屋內並投保火災及地震保險。"],
    ["E", "甲方應投保火災保險並得隨時進入屋內。"],
    ["E", "甲方得隨時進入屋內且應於火災時協助疏散。"],
    ["E", "甲方得隨時進入屋內並應於緊急時通知乙方。"],
    ["-", "甲方得隨時進入屋內且應以緊急情況為限。"],
    ["-", "發生火災且須搶救時甲方得隨時進入屋內。"],
    ["-", "火災警報器響起時甲方得隨時進入屋內。"],
    ["-", "甲方得逕行進入屋內搶修漏水。"],
    ["-", "甲方得隨時進入屋內且應於三日前通知乙方。"],
  ])("%s %s", (expected, text) => expect(found(text)).toBe(expected));
});

describe("同一個詞塞滿 5,000 字，1 秒內跑完", () => {
  it.each([
    "設籍", "遷戶籍", "報稅", "租報稅", "申請租補", "申請租補,", "如申請租補,", "租補及報稅", "須經房東同意", "須事先", "未經", "不", "不用先", "本屋無法", "答應不", "同意",
    "□", "☑", "□可☑不可", "一萬五", "四萬五押金", "押金分兩次繳,每次", "押金分兩次繳,每次以3萬元為上限,", "乙方設籍,甲方即", "押金百分之", "押金原收", "每月繳納", "租金與押金共", ";應", "無須;", "事後", "進房", "直接", "想進屋", "先跟房客", "沒收押金", "租金漲",
    "另收履約保證金15000元,押金30000元,", "簽約前支付60000元作為押金,", "甲方應", "如申請租補,甲方應", "火災及", "進屋且應火災",
  ])("%s", (word) => {
    for (const head of ["", "住宅租賃契約。"]) {
      const text = head + word.repeat(Math.ceil(5000 / word.length)).slice(0, 5000);
      const started = performance.now();
      runTextOnlyRiskCheck(text);
      expect(performance.now() - started).toBeLessThan(1000);
    }
  });
  it("五萬字也不會平方級變慢", () => {
    const started = performance.now();
    for (const word of ["遷戶籍", "租報稅", "申請租補,"]) runTextOnlyRiskCheck(word.repeat(Math.floor(50_000 / word.length)));
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
