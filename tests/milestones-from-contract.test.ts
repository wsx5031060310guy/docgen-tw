import { describe, expect, it } from "vitest";
import { parseMilestonesFromValues } from "../lib/milestone-parser";
import { getTemplate } from "../lib/templates";

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const rows = (values: Record<string, string>) =>
  parseMilestonesFromValues(values).map((m) => [m.title, m.amount, ymd(m.dueDate)]);
const amounts = (values: Record<string, string>) => parseMilestonesFromValues(values).map((m) => m.amount);
const sum = (list: (number | undefined)[]) => list.reduce<number>((a, b) => a + (b ?? NaN), 0);

const SIGN = "2027/01/10";
const freelance = (extra: Record<string, string> = {}) => ({
  ...getTemplate("freelance")!.defaults,
  party_a_name: "好好有限公司", party_b_name: "陳設計", scope: "網站設計",
  amount: "120000", deadline: "2027/03/31", sign_date: SIGN, ...extra,
});
const loan = (extra: Record<string, string> = {}) => ({
  ...getTemplate("loan")!.defaults,
  party_a_name: "林出借", party_b_name: "王借用", amount: "120000", sign_date: SIGN, ...extra,
});
const NO_DATE_NOTE = "合約沒有寫付款日，先排在簽約後 30 天，請自行調整";

describe("承攬合約分期", () => {
  it("承攬範本預設分期、報酬 120000、期限 2027/03/31，得到三筆", () => {
    expect(rows(freelance())).toEqual([
      ["簽約款 30%", 36000, "2027-01-10"],
      ["完成款 40%", 48000, "2027-03-31"],
      ["尾款 30%", 36000, "2027-03-31"],
    ]);
  });

  it("payment_terms 優先於 milestones，空白時才看 milestones", () => {
    expect(amounts(freelance({ payment_terms: "簽約 50%，驗收 50%" }))).toEqual([60000, 60000]);
    expect(amounts(freelance({ payment_terms: "  " }))).toEqual([36000, 48000, 36000]);
  });

  it.each(["120,000", "１２００００", "120000", " 120 000 ", "１２０，０００", "119999.5"])("金額「%s」讀成 120000", (amount) => {
    expect(amounts(freelance({ amount }))).toEqual([36000, 48000, 36000]);
  });

  it.each(["", "   ", "面議", "12萬", "-5", "0", "99999999999"])("金額「%s」讀不出來就空白", (amount) => {
    expect(amounts(freelance({ amount }))).toEqual([undefined, undefined, undefined]);
  });

  it("加起來 100% 時各期加總等於總額", () => {
    const thirds = amounts(freelance({ amount: "100001", milestones: "簽約 33%、期中 33%、驗收 34%" }));
    expect(thirds).toHaveLength(3);
    expect(sum(thirds)).toBe(100001);
    const halves = amounts(freelance({ amount: "101", milestones: "簽約 50%、驗收 50%" }));
    expect(halves).toEqual([51, 50]);
    const decimals = amounts(freelance({ amount: "100001", milestones: "簽約 33.3%、期中 33.3%、驗收 33.4%" }));
    expect(decimals[0]).toBe(33300);
    expect(sum(decimals)).toBe(100001);
  });

  it("總額很小時不會出現負數，加總仍等於總額", () => {
    const milestones = "簽約25%、開工25%、期中25%、驗收25%";
    expect(amounts(freelance({ amount: "2", milestones }))).toEqual([1, 1, 0, 0]);
    for (let total = 1; total <= 50; total++) {
      for (const text of [milestones, "簽約 10%、開工 35%、期中 35%、完成 15%、驗收 5%"]) {
        const list = amounts(freelance({ amount: String(total), milestones: text }));
        expect(list.every((a) => a != null && a >= 0)).toBe(true);
        expect(sum(list)).toBe(total);
      }
    }
  });

  it("加起來 80% 時照百分比算，不多出一筆", () => {
    expect(amounts(freelance({ milestones: "簽約 30%、驗收 50%" }))).toEqual([36000, 60000]);
  });

  it("同一段有兩個以上百分比時各算一筆", () => {
    const expected = [["簽約款 30%", 36000, "2027-01-10"], ["尾款 70%", 84000, "2027-03-31"]];
    expect(rows(freelance({ milestones: "簽約付30%驗收付70%" }))).toEqual(expected);
    expect(rows(freelance({ milestones: "簽約付３０％驗收付７０％" }))).toEqual(expected);
    expect(rows(freelance({ milestones: "30%簽約70%驗收" }))).toEqual(expected);
  });

  it("沒有關鍵字的分期照既有順序命名", () => {
    expect(rows(freelance({ milestones: "20%、20%、20%、20%、20%" })).map((r) => r[0])).toEqual(
      ["簽約款 20%", "開工款 20%", "期中款 20%", "尾款 20%", "尾款 20%"],
    );
  });

  it("期限讀不到時，交付後的款項排在簽約後 30 天並註明", () => {
    const result = parseMilestonesFromValues(freelance({ deadline: "另行約定" }));
    expect(result.map((m) => ymd(m.dueDate))).toEqual(["2027-01-10", "2027-02-09", "2027-02-09"]);
    expect(result[0].note).toBe("簽約 30%");
    expect(result[2].note).toContain("請自行調整");
  });
});

describe("日期寫法", () => {
  it.each([
    "2027/03/31", "2027-03-31", "116/03/31", "2027年3月31日", "民國116年3月31日", "中華民國 116 年 3 月 31 日",
  ])("讀得到「%s」", (deadline) => {
    expect(rows(freelance({ deadline, milestones: "" }))).toEqual([["報酬款", 120000, "2027-03-31"]]);
    expect(rows(freelance({ sign_date: deadline, deadline: "", milestones: "簽約 100%" }))[0][2]).toBe("2027-03-31");
  });

  it.each([
    ["99/01/10", "99/03/31"], ["99-01-10", "99-03-31"], ["民國99年1月10日", "民國 99 年 3 月 31 日"],
  ])("兩位數民國年「%s」「%s」讀得到", (sign_date, deadline) => {
    expect(rows(freelance({ sign_date, deadline, milestones: "簽約 50%、驗收 50%" }))).toEqual([
      ["簽約款 50%", 60000, "2010-01-10"], ["尾款 50%", 60000, "2010-03-31"],
    ]);
  });

  it.each(["99/02/30", "2 月 30 日", "2027/02/30", "2027年2月30日", "2027/13/01", "5", "", "31/3/27", "03/31/2027"])(
    "「%s」當作沒有日期",
    (deadline) => {
      const [only, ...rest] = parseMilestonesFromValues(freelance({ deadline, milestones: "" }));
      expect(rest).toEqual([]);
      expect(ymd(only.dueDate)).toBe("2027-02-09");
      expect(only.note).toBe(NO_DATE_NOTE);
    },
  );
});

describe("借款", () => {
  it.each([
    ["5", "2027/01/10", "2027-02-05"],
    ["15", "2027/01/10", "2027-02-15"],
    ["31", "2027/01/31", "2027-02-28"],
    ["31", "2028/01/31", "2028-02-29"],
    ["31", "2027/12/10", "2028-01-31"],
  ])("每月 %s 日還款、%s 簽約，第 1 期是 %s", (repay_day, sign_date, due) => {
    const result = parseMilestonesFromValues(loan({ repay_day, sign_date }));
    expect(result.map((m) => [m.title, m.amount, ymd(m.dueDate)])).toEqual([["第 1 期還款", undefined, due]]);
    expect(result[0].note).toBe(`每月 ${repay_day} 日還款，共 12 期，金額請自行填寫`);
  });

  it.each(["", " ", "0", "32", "5.5", "-5", "每月五號"])("還款日「%s」排在簽約後 30 天，不早於今天", (repay_day) => {
    const [due] = parseMilestonesFromValues(loan({ repay_day }));
    expect(ymd(due.dueDate)).toBe("2027-02-09");
    expect(due.amount).toBeUndefined();
    expect(due.note).toBe(NO_DATE_NOTE);

    const now = new Date();
    const today = `${now.getFullYear()}/${now.getMonth() + 1}/${now.getDate()}`;
    const [fromToday] = parseMilestonesFromValues(loan({ repay_day, sign_date: today }));
    expect(fromToday.dueDate.getTime()).toBeGreaterThan(now.getTime());
  });
});

describe("薪資與租金", () => {
  it("薪資是到職日次月 5 日，讀不到到職日就用簽約日", () => {
    const base = { salary: "45,000", sign_date: SIGN };
    expect(rows({ ...base, start_date: "2027/12/20" })).toEqual([["第 1 個月薪資", 45000, "2028-01-05"]]);
    expect(rows({ ...base, start_date: "待通知" })).toEqual([["第 1 個月薪資", 45000, "2027-02-05"]]);
  });

  it.each([
    ["2027/01/04", "2027-01-05"], ["2027/01/05", "2027-01-05"], ["2027/01/06", "2027-02-05"], ["2027/12/06", "2028-01-05"],
  ])("%s 簽約，第 1 期租金是 %s", (sign_date, due) => {
    expect(rows({ rent: "20000", deposit: "40000", sign_date })).toEqual([["第 1 期租金", 20000, due]]);
  });
});

describe("六種自動排提醒的範本", () => {
  const samples: Record<string, string> = {
    party_a_name: "好好有限公司", party_b_name: "陳設計", deadline: "2027/03/31", start_date: "2027/01/15",
    amount: "120000", fee: "30000", salary: "45000", rent: "20000", price: "80000",
  };
  const expected: Record<string, unknown[]> = {
    freelance: [["簽約款 30%", 36000, "2027-01-10"], ["完成款 40%", 48000, "2027-03-31"], ["尾款 30%", 36000, "2027-03-31"]],
    consign: [["報酬款", undefined, "2027-02-09"]], // 報酬不是必填
    loan: [["第 1 期還款", undefined, "2027-02-05"]],
    sale: [["報酬款", 80000, "2027-02-09"]],
    employ: [["第 1 個月薪資", 45000, "2027-02-05"]],
    lease: [["第 1 期租金", 20000, "2027-02-05"]],
  };

  it.each(Object.keys(expected))("%s：預設值加必填欄位", (id) => {
    const tpl = getTemplate(id)!;
    const values: Record<string, string> = { ...tpl.defaults, sign_date: "中華民國 116 年 1 月 10 日" };
    for (const f of tpl.fields) if (f.required && !values[f.id]) values[f.id] = samples[f.id] ?? "測試內容";
    const result = parseMilestonesFromValues(values);
    expect(result.map((m) => [m.title, m.amount, ymd(m.dueDate)])).toEqual(expected[id]);
    for (const m of result) {
      expect(m.dueDate.getTime()).toBeGreaterThanOrEqual(new Date(2027, 0, 10).getTime());
      expect(`${m.title}${m.note ?? ""}`).not.toMatch(/[A-Za-z]/);
    }
    if (id === "consign" || id === "sale") expect(result[0].note).toBe(NO_DATE_NOTE);
  });
});
