import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractFormFields } from "../components/ContractFormFields";
import type { Locale } from "../lib/i18n/dict";
import { parseMilestonesFromValues } from "../lib/milestone-parser";
import { pastDateHint } from "../lib/past-date-hint";
import { TEMPLATES, getTemplate, type Values } from "../lib/templates";

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const SIGN = "中華民國 115 年 12 月 20 日";
const build = (id: string, extra: Values) =>
  parseMilestonesFromValues({
    ...getTemplate(id)!.defaults, party_a_name: "王小明", party_b_name: "陳大文", sign_date: SIGN, ...extra,
  }).map((m) => ({ title: m.title, amount: m.amount, due: ymd(m.dueDate), note: m.note }));
const rentDue = (term: string, sign_date = SIGN) => build("lease", { rent: "20000", term, sign_date })[0].due;
const consign = (term: string, extra: Values = {}) =>
  build("consign", { task: "代辦登記", fee: "120000", term, ...extra });

afterEach(() => {
  vi.useRealTimers();
});

describe("租賃第 1 期租金從起租日算", () => {
  it("簽約 115/12/20、期間 2027/02/01 - 2028/01/31，第 1 期租金是 2027-02-05", () => {
    expect(rentDue("2027/02/01 - 2028/01/31", "115/12/20")).toBe("2027-02-05");
    expect(rentDue("2027/02/01 - 2028/01/31", "115/12/3")).toBe("2027-02-05");
  });

  it.each([
    ["2027/01/01", "2027-01-05"], ["2027/01/05", "2027-01-05"], ["2027/01/06", "2027-02-05"], ["2027/12/20", "2028-01-05"],
  ])("起租日 %s，第 1 期租金是 %s", (start, due) => {
    expect(rentDue(`${start} - 2029/12/31`)).toBe(due);
    expect(rentDue(start)).toBe(due); // 只寫一個日期當作起日
  });

  it.each([
    "116/02/01 至 117/01/31", "自 116 年 2 月 1 日起至 117 年 1 月 31 日止", "民國116年2月1日起至民國117年1月31日止",
    "2027/02/01 ~ 2028/01/31", "2027/02/01～2028/01/31", "2027-02-01 - 2028-01-31", "2027-02-01-2028-01-31",
    "２０２７／０２／０１－２０２８／０１／３１", "自2027年2月1日起至2028年1月31日止",
  ])("讀得懂「%s」", (term) => {
    expect(rentDue(term)).toBe("2027-02-05");
  });

  it.each([
    "", "   ", "一年", "2028/01/31 - 2027/02/01", "2027/02/30 - 2028/01/31", "2027/02/01 - 2028/02/30",
    "2027/02/01、2027/08/01、2028/01/31", // 讀不懂
    "2026/12/20 - 2027/12/19", "2026/06/01 - 2027/05/31", // 起租日不晚於簽約日
  ])("期間「%s」照簽約日算", (term) => {
    expect(rentDue(term)).toBe("2027-01-05");
  });
});

describe("委任報酬排在期間最後一天", () => {
  it("期間 2027/01/01 - 2027/12/31，報酬款排在 2027-12-31", () => {
    expect(consign("2027/01/01 - 2027/12/31")).toEqual([
      { title: "報酬款", amount: 120000, due: "2027-12-31", note: "合約寫事務處理完畢後給付，先排在委任期間最後一天" },
    ]);
    expect(consign("2026/12/01 - 2026/12/20")[0].due).toBe("2026-12-20"); // 結束日就是簽約日
  });

  it("報酬留空時，附註不說合約寫了付款時間", () => {
    expect(consign("2027/01/01 - 2027/12/31", { fee: "" })).toEqual([
      { title: "報酬款", amount: undefined, due: "2027-12-31", note: "合約沒有寫付款日，先排在委任期間最後一天，請自行調整" },
    ]);
  });

  it.each(["", "  ", "另行約定", "2027/12/31 - 2027/01/01", "2027/01/01", "2026/01/01 - 2026/12/19"])(
    "期間「%s」照舊排在簽約後 30 天",
    (term) => {
      expect(consign(term)).toEqual([{
        title: "報酬款", amount: 120000, due: "2027-01-19", note: "合約沒有寫付款日，先排在簽約後 30 天，請自行調整",
      }]);
    },
  );
});

it("承攬的日期算法不改，期限打成過去也照排", () => {
  const list = build("freelance", {
    amount: "100000", milestones: "簽約 50%、驗收 50%", sign_date: "116/1/3", deadline: "2026/01/15",
  });
  expect(list.map((m) => [m.title, m.due])).toEqual([["尾款 50%", "2026-01-15"], ["簽約款 50%", "2027-01-03"]]);
});

const NOW = {
  yearEnd: "2026-12-31T23:50:00+08:00",
  newYear: "2027-01-01T00:10:00+08:00",
  morning: "2027-01-01T08:30:00+08:00",
  february: "2027-02-01T12:00:00+08:00",
};
const zh = (year: number) => `這個日期已經過了，是不是要填 ${year} 年？`;
const hint = (value: unknown, now: string, field = "deadline", locale: Locale = "zh-Hant") =>
  pastDateHint(field, value, locale, new Date(now));

describe("日期已過的提醒", () => {
  it("以台灣日期判斷是不是過去", () => {
    expect(hint("2026/12/31", NOW.yearEnd)).toBeUndefined();
    for (const now of [NOW.newYear, NOW.morning, NOW.february]) expect(hint("2026/12/31", now)).toBe(zh(2027));
    expect(hint("2027/01/01", NOW.newYear)).toBeUndefined();
    expect(hint("2027/01/01", NOW.february)).toBe(zh(2028));
  });

  it("建議同月同日落在今天以後最近的那一年", () => {
    expect(hint("2026/01/15", NOW.newYear)).toBe(zh(2027));
    expect(hint("115 年 1 月 15 日", NOW.newYear)).toBe(zh(2027));
    expect(hint("2026/01/15", NOW.february)).toBe(zh(2028));
    expect(hint("2026/01/01", NOW.newYear)).toBe(zh(2027)); // 今天也算
    expect(hint("2026/01/15", NOW.newYear, "deadline", "en")).toBe("This date has passed. Did you mean 2027?");
  });

  it("2 月 29 日只建議閏年", () => {
    expect(hint("2024/02/29", NOW.newYear)).toBe(zh(2028));
    expect(hint("2028/02/29", "2028-03-01T00:10:00+08:00")).toBe(zh(2032));
    expect(hint("2096/02/29", "2097-01-01T00:10:00+08:00")).toBe(zh(2104)); // 2100 不是閏年
  });

  it("期間看結束日，只有一個日期就看那一個", () => {
    expect(hint("2026/01/01 - 2026/12/31", NOW.newYear, "term")).toBe(zh(2027));
    expect(hint("2026/06/01 - 2027/05/31", NOW.newYear, "term")).toBeUndefined();
    expect(hint("2026/03/01", NOW.newYear, "term")).toBe(zh(2027));
  });

  it.each(["", "  ", "另行約定", "2026/02/30", "01/15/2026", "NaN", undefined, null])("看不懂的「%s」不提醒", (value) => {
    expect(hint(value, NOW.newYear)).toBeUndefined();
    expect(hint(value, NOW.newYear, "term")).toBeUndefined();
  });

  it("結束日早於起日當作看不懂，不提醒", () => {
    expect(hint("2026/12/31 - 2026/01/01", NOW.newYear, "term")).toBeUndefined();
  });

  it("只有承攬期限、委任與租賃期間會提醒", () => {
    const hinted = TEMPLATES.flatMap((tpl) =>
      tpl.fields.filter((f) => hint("2026/01/15", NOW.newYear, f.id)).map((f) => `${tpl.id}.${f.id}`));
    expect(hinted.sort()).toEqual(["consign.term", "freelance.deadline", "lease.term"]);
  });
});

describe("表單欄位", () => {
  const render = (id: string, values: Values, errors: Record<string, string> = {}, locale: Locale = "zh-Hant") => {
    vi.useFakeTimers({ now: new Date(NOW.newYear), toFake: ["Date"] });
    const template = getTemplate(id)!;
    return renderToStaticMarkup(createElement(ContractFormFields, {
      template, groups: { work: template.fields }, values, errors, locale, onChange: () => {},
    }));
  };
  const inputTag = (html: string, id: string) => html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))![0];

  it("提醒用 role=status，aria-describedby 同時指到錯誤與提醒", () => {
    const html = render("freelance", { deadline: "2026/01/15" }, { deadline: "測試錯誤" });
    expect(html).toMatch(new RegExp(`<span[^>]*id="contract-field-deadline-hint"[^>]*role="status"[^>]*>${zh(2027)}</span>`));
    expect(inputTag(html, "contract-field-deadline")).toContain(
      'aria-describedby="contract-field-deadline-error contract-field-deadline-hint"');
    expect(inputTag(render("freelance", { deadline: "2026/01/15" }), "contract-field-deadline")).toContain(
      'aria-describedby="contract-field-deadline-hint"');
    expect(render("lease", { term: "2026/01/01 - 2026/12/31" }, {}, "en")).toContain("This date has passed. Did you mean 2027?");
  });

  it("改成今天以後，提醒就消失", () => {
    const html = render("freelance", { deadline: "2027/01/15" });
    expect(html).not.toContain("這個日期已經過了");
    expect(inputTag(html, "contract-field-deadline")).not.toContain("aria-describedby");
  });

  it("到職日、催款通知、存證信函沒有提醒", () => {
    for (const id of ["employ", "dunning", "cert-mail"]) {
      const values = Object.fromEntries(getTemplate(id)!.fields.map((f) => [f.id, "2026/01/15"]));
      const html = render(id, values);
      expect(html).toContain("2026/01/15");
      expect(html).not.toContain("這個日期已經過了");
      expect(html).not.toContain('role="status"');
    }
  });
});

describe("範本", () => {
  it("灰字範例是 2027 年", () => {
    const placeholder = (id: string, field: string) => getTemplate(id)!.fields.find((f) => f.id === field)!.placeholder;
    expect(placeholder("freelance", "deadline")).toBe("2027/06/30");
    expect(placeholder("consign", "term")).toBe("2027/01/01 - 2027/12/31");
    expect(placeholder("lease", "term")).toBe("2027/01/01 - 2028/12/31");
  });

  it("十種範本的條文與預設值逐字不變", () => {
    expect(TEMPLATES).toHaveLength(10);
    const content = TEMPLATES.map(({ id, defaults, fields, clauses }) => {
      const fixed: Values = { ...defaults, sign_date: "" }; // 簽約日預設是當天
      const filled = { ...fixed, ...Object.fromEntries(fields.map((f) => [f.id, fixed[f.id] || "測試"])) };
      return [id, fixed, clauses({}), clauses(fixed), clauses(filled), clauses({ ...filled, repay_method: "once" })];
    });
    // 改動前（ab6b947）算出的雜湊；日後刻意改條文時才更新。
    expect(createHash("sha256").update(JSON.stringify(content)).digest("hex")).toBe(
      "47b4e7b3d216b1de01b288f83bbef49ea66d45c0ce1e85d3636d9d82de1a3273",
    );
  });
});
