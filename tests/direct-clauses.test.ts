import { describe, expect, it } from "vitest";
import { englishRiskFinding } from "../lib/i18n/pages/contract-new";
import { runRiskCheck } from "../lib/risk-rules";
import { runTextOnlyRiskCheck } from "../lib/risk-rules-text";
import wording from "./fixtures/direct-wording.json";

const LABEL: Record<string, string> = {
  "labor-overtime-waiver": "ot", "labor-no-insurance": "ins", "labor-resignation-penalty": "res",
  "labor-late-deduction": "late", "labor-pregnancy-marriage": "preg",
  "lease-no-rent-subsidy": "subsidy", "lease-no-tax-deduction": "tax",
  "lease-no-household-registration": "household", "lease-landlord-enters-anytime": "entry",
};
const ours = (text: string) => runTextOnlyRiskCheck(text).filter((f) => /^(?:labor|lease)-/.test(f.id));
// 押金的答案是幾個月
const answer = (text: string) => ours(text).map((f) => LABEL[f.id] ?? String(f.params?.months)).join("+");
const labor = (text: string) => answer(`勞動契約書\n${text}`);
const lease = (text: string) => answer(`住宅租賃契約書\n${text}`);
const wrong = (check: (text: string) => string, cases: string[][]) =>
  cases.filter(([expected, text]) => check(text) !== expected).map(([expected, text]) => [expected, check(text), text]);

describe("直接的寫法要提醒", () => {
  it("勞動契約", () => {
    expect(wrong(labor, [
      ["ot", "乙方自願放棄加班費。"], ["ot", "第五條 乙方同意放棄請求任何加班費。"], ["ot", "甲方不另給付加班費。"], ["ot", "加班一律不給加班費。"],
      ["ot", "同仁簽約即同意放棄請求任何加班費。"], ["ot", "雙方約定，乙方放棄加班費，不得異議。"],
      ["ins", "甲方不為乙方投保勞保。"], ["ins", "試用期間不投保勞保。"], ["ins", "乙方自願不參加勞工保險。"], ["ins", "於前三個月試用期間內，本店暫不辦理勞工保險加保。"],
      ["res", "乙方未滿一年離職，應賠償甲方二萬元。"], ["res", "乙方若未滿六個月離職者，須給付甲方一個月薪資。"], ["res", "師傅任職未滿一年而提前離職時，須賠償本行新台幣一萬五千元作為人員調度損失。"],
      ["late", "遲到一次扣500元。"], ["late", "員工上班遲到者，每次罰款新臺幣五百元。"], ["late", "早班遲到超過五分鐘者，每次固定扣薪新台幣一千元。"],
      ["preg", "乙方懷孕應自動離職。"], ["preg", "員工結婚或懷孕時，視為自願離職。"], ["preg", "女性員工懷孕者，甲方得終止契約。"],
      ["ot+ins", "1. 乙方放棄加班費。\n2. 甲方不為乙方投保勞保。"],
      ["res", "乙方未滿一年離職者，應賠償甲方二萬元。依第六條約定辦理。"],
      ["ins", "甲方不為乙方投保勞保。乙方得申請特休。"],
      ["ins", "甲方為員工提供制服。甲方不為乙方投保勞保。"],
      ["ins", "僱用員工之大同公司以下簡稱甲方。甲方不為乙方投保勞保。"],
      ["ins", "勞工保險投保單位以下簡稱甲方。甲方不為乙方投保勞保。"],
      ["ins", "試用期間不投保勞保。試用期滿後，甲方應為乙方投保勞保。"],
      ["res", "乙方未滿一年離職者，應賠償甲方二萬元。雙方確認前項賠償不得停止執行。"],
      ["ins", "乙方為雇主保管鑰匙。甲方不為乙方投保勞保。"],
    ])).toEqual([]);
  });

  it("住宅租約", () => {
    expect(wrong(lease, [
      ["subsidy", "乙方不得申請租金補貼。"], ["subsidy", "租賃期間內，承租人不得以本租約申請政府任何形式之租金補貼，否則視為違約。"],
      ["tax", "乙方不得申報租金支出。"], ["tax", "乙方不得將租金支出列為所得稅扣除額。"], ["tax", "房客於租賃期間不得以本租約租金辦理報稅扣抵。"],
      ["household", "乙方不得將戶籍遷入本屋。"], ["household", "承租人不許遷入戶籍。"], ["household", "房客不得在本址設籍。"],
      ["subsidy+tax+household", "乙方不得申請租金補貼，不得申報租金支出，亦不得遷入戶籍，違者沒收押金。"], ["subsidy+household", "乙方不得申請租金補貼或遷入戶籍。"],
      ["entry", "甲方得隨時進入屋內。"], ["entry", "房東得隨時進入屋內查看，無須事先通知。"], ["entry", "出租人保有本屋備份鑰匙，得於租賃期間不經事先通知隨時進入屋內查驗使用情形。"],
      ["3", "押金三個月。"], ["4", "每月租金新臺幣15,000元，押金60,000元。"], ["4", "押金四個月租金共60,000元。"], ["2.5", "每月租金為新台幣20,000元，乙方須於簽約當日交付押金新台幣50,000元，於租期屆滿點交後無息返還。"],
      ["subsidy", "第六條乙方不得申請租金補貼。\n第七條依第六條約定辦理。"],
      ["subsidy", "乙方不得申請租金補貼。乙方得申報租金支出。"],
      ["tax", "乙方不得申報租金支出。乙方可申請租金補貼。"],
      ["household", "乙方不得遷入戶籍。乙方得申請租金補貼。"],
      ["household", "甲方應提供社區住戶規約。乙方不得遷入戶籍。"],
      ["household", "甲方為住戶提供垃圾袋。乙方不得遷入戶籍。"],
      ["subsidy", "乙方不得申請租金補貼。雙方確認前項限制不得停止執行。"],
      ["subsidy", "乙方不得申請租金補貼。雙方確認前項限制並非僅於租期內適用。"],
      ["subsidy", "乙方不得申請租金補貼。雙方確認前項限制僅於租約終止前適用。"],
      ["subsidy", "乙方不得申請租金補貼。雙方確認第八條以外之約定停止執行。"],
      ["subsidy", "乙方不得申請租金補貼。雙方確認前項限制於春節期間停止執行。"],
      ["subsidy", "乙方不得申請租金補貼。雙方確認前項限制不因租期屆滿而停止執行。"],
      ["subsidy", "乙方不得申請租金補貼。租期屆滿後，乙方得申請租金補貼。"],
      ["household", "乙方為屋主代收包裹。乙方不得遷入戶籍。"],
    ])).toEqual([]);
  });
});

describe("看不懂就不出聲", () => {
  it("累積的 1,500 多句：可以沒抓到，不可以說錯", () => {
    const said = (check: (text: string) => string, cases: string[][]) => wrong(check, cases).filter(([, got]) => got !== "");
    expect(said(labor, wording.labor)).toEqual([]);
    expect(said(lease, wording.lease)).toEqual([]);
  });

  it("另外找人專挑會說錯的句子出題，一句都不可以提醒", () => {
    expect(wording.laborQuiet.filter((text) => labor(text) !== "")).toEqual([]);
    expect(wording.leaseQuiet.filter((text) => lease(text) !== "")).toEqual([]);
  });

  it("前後文讓意思反過來", () => {
    const quiet = (check: (text: string) => string, texts: string[]) => texts.filter((text) => check(text) !== "");
    expect(quiet(labor, [
      "甲方不得要求乙方放棄加班費。", "下列約定無效：\n1. 乙方放棄加班費。", "甲方不得有下列行為：\n1. 要求乙方放棄加班費。\n2. 不投保勞保。",
      "乙方放棄加班費。前述約定不生效力。", "乙方放棄加班費\n之約定不得列入契約。", "加班未滿三十分鐘者，不給加班費。", "甲方不得以任何理由，不為乙方投保勞保。",
      "乙方離職後，甲方不為乙方投保勞保。", "甲方出資培訓乙方。乙方未滿一年離職，應賠償甲方二萬元。", "乙方懷孕時享有產假，乙方竊取財物時甲方得解僱乙方。", "乙方懷孕時，應於離職時辦理交接。",
      "遲到每分鐘扣5元。", "全勤獎金二千元。遲到一次扣500元。", "雙方不具僱傭關係。乙方放棄加班費。",
    ])).toEqual([]);
    expect(quiet(lease, [
      "甲方不得拒絕乙方申請租金補貼。", "乙方不得偽造文件申請租金補貼。", "乙方不得申請租金補貼以外之補助。", "乙方得申請租金補貼，甲方不得異議。", "不得向申請租金補貼者收取額外費用。", "乙方不符合申請資格時，不得申請租金補貼。", "乙方不得將戶籍遷至別處。", "甲方於火災或修繕需要時，得隨時進入屋內。",
      "甲方得隨時進入屋內，但應事先通知乙方。", "甲方得隨時進入屋內。進入前應通知乙方。", "承租人（以下簡稱甲方）。甲方得隨時進入屋內。", "甲方得隨時進入屋內檢查緊急照明設備。",
      "押金三個月，已全數退還。", "每月租金15000元。押金為60000元，但免予收取。", "押金三個月分期繳清，雙方同意調降為二個月。", "押金□三個月□二個月。", "每月租金15000元，押金30000元。", "押金二個月。", "月租15000元，押金日幣60000元。",
    ])).toEqual([]);
    expect(answer("店面租賃契約書\n押金三個月。承租人不得遷入戶籍。")).toBe("");
    expect(answer("承攬契約書\n乙方放棄加班費。")).toBe("");
  });
});

it("建約頁用填的月租和押金算，超過二個月就提醒", () => {
  const check = (rent: string, deposit: string) =>
    runRiskCheck({ templateId: "lease", values: { rent, deposit, address: "臺北市中正區住宅一號" }, fullText: "" }).filter((f) => f.id.startsWith("lease-")).map((f) => f.params?.months);
  expect(check("15,000", "60000")).toEqual([4]);
  expect(check("15000", "30000")).toEqual([]);
  expect(check("", "30000")).toEqual([]);
});

it("每一種提醒都有英文", () => {
  const text = "住宅租賃契約書\n乙方不得申請租金補貼，不得申報租金支出，亦不得遷入戶籍。甲方得隨時進入屋內。押金三個月。";
  const work = "勞動契約書\n乙方放棄加班費。甲方不為乙方投保勞保。乙方未滿一年離職，應賠償甲方二萬元。遲到一次扣500元。乙方懷孕應自動離職。";
  const found = [...ours(text), ...ours(work)];
  expect(found).toHaveLength(10);
  expect(found.flatMap((f) => Object.values(englishRiskFinding(f))).filter((s) => /[\u4e00-\u9fff]/.test(s))).toEqual([]);
});

it("五萬字的奇怪輸入也很快", () => {
  const inputs = ["押金", "租金一", "乙方不得", "未滿一年", "遲到扣", " ", "\n", "一", "甲方得隨時", "加班,", "第一條"].map((s) => s.repeat(Math.ceil(50000 / s.length)));
  for (const s of inputs) {
    const start = performance.now();
    ours(`住宅租賃契約書\n${s}`); ours(`勞動契約書\n${s}`);
    expect(performance.now() - start, s.slice(0, 8)).toBeLessThan(3000);
  }
}, 60000);
