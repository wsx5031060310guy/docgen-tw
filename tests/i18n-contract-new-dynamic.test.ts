import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runRiskCheck, type RiskCheckInput, type RiskFinding } from "@/lib/risk-rules";
import { englishRiskFinding, englishSubmitError, riskFindingEnglish } from "@/lib/i18n/pages/contract-new";

const cjk = /[㐀-鿿぀-ヿ가-힯]/u;

// 基本工資依日期換新，固定在 2026 年
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-26T12:00:00+08:00")); });
afterAll(() => { vi.useRealTimers(); });

const find = (input: Partial<RiskCheckInput>, id: string): RiskFinding => {
  const findings = runRiskCheck({ templateId: "", values: {}, fullText: "", ...input });
  const f = findings.find((x) => x.id === id);
  if (!f) throw new Error(`rule ${id} did not fire`);
  return f;
};

// One triggering input per rule, with the Traditional Chinese title/detail exactly as before params were added.
const CASES: { id: string; input: Partial<RiskCheckInput>; title: string; detail: string; en?: string[] }[] = [
  {
    id: "loan-rate-over-16", input: { templateId: "loan", values: { rate: "18.5" } },
    title: "年利率 18.5% 超過民法 §205 上限",
    detail: "民法第 205 條規定，約定利率不得超過年息 16%。超過部分債權人對於超過部分之利息，無請求權。",
    en: ["18.5%"],
  },
  {
    id: "loan-rate-high", input: { templateId: "loan", values: { rate: "12" } },
    title: "年利率 12% 偏高（接近 §205 上限）",
    detail: "雖未逾 §205 上限，但年息超過 10% 已屬偏高，於訴訟中法官可能就「過高利息」進行酌減（§206 預扣利息禁止）。",
    en: ["12%"],
  },
  {
    id: "penalty-rate-high", input: { templateId: "freelance", values: { penalty_rate: "0.8" } },
    title: "逾期違約金 0.8%/日（年化逾 180%）",
    detail: "逾期違約金每日超過 0.5% 屬偏高，法院依民法 §252 得依職權酌減至相當之數。實務上常見上限為 0.1%–0.3%/日。",
    en: ["0.8%"],
  },
  {
    id: "nda-term-unlimited", input: { templateId: "nda", values: { term_years: "0" } },
    title: "保密期間 = 永久 / 過長",
    detail: "保密義務無限期或長達數十年，法院常認為違反比例原則而部分無效，且實務舉證困難。",
  },
  {
    id: "nda-term-long", input: { templateId: "nda", values: { term_years: "15" } },
    title: "保密期間 15 年偏長",
    detail: "超過 10 年之保密期限，於日後若進入訴訟，相對人可能主張違反比例原則。",
    en: ["15 years"],
  },
  {
    id: "high-value", input: { templateId: "freelance", values: { amount: "1,250,000" } },
    title: "契約金額 NT$1,250,000 屬重大金額",
    detail: "金額達百萬元以上者，建議由執業律師審閱違約、保證、智慧財產等條款，以降低訴訟風險。",
    en: ["NT$1,250,000"],
  },
  {
    id: "employ-below-min-wage", input: { templateId: "employ", values: { salary: "25000" } },
    title: "月薪 NT$25,000 低於基本工資",
    detail: "勞動部公告之基本工資為月薪 NT$29,500（請以最新公告為準）。低於基本工資之約定無效。",
    en: ["NT$25,000"],
  },
  {
    id: "employ-over-8h", input: { templateId: "employ", values: { work_hours: "10" } },
    title: "每日工時 10 小時逾勞基法上限",
    detail: "勞基法第 30 條規定每日正常工時不得超過 8 小時，每週不得超過 40 小時。超過部分為加班需給付加班費。",
    en: ["10 working hours"],
  },
  {
    id: "unilateral-termination", input: { fullText: "甲方得隨時以書面終止本契約。" },
    title: "單方隨時終止條款",
    detail: "「甲方得隨時終止」屬單方解除權，可能被視為定型化契約之顯失公平條款（消保法 §12）。",
  },
  {
    id: "waive-all-claims", input: { fullText: "乙方拋棄一切請求權。" },
    title: "全面拋棄請求權條款",
    detail: "全面拋棄所有請求權或追訴權，違反公序良俗或顯失公平者無效（民法 §72、§247-1）。",
  },
  {
    id: "perpetual-confidentiality", input: { fullText: "雙方之保密義務為永久有效。" },
    title: "永久保密條款",
    detail: "永久保密義務於非營業秘密類資訊可能被法院認為違反比例原則。",
  },
  {
    id: "non-compete-no-comp", input: { fullText: "乙方離職後二年內負競業禁止義務。" },
    title: "離職後競業禁止條款",
    detail: "依勞基法 §9-1，離職後競業禁止須符合：合理範圍、合理期間（不逾 2 年）、合理代償。",
  },
  {
    id: "foreign-jurisdiction", input: { fullText: "以新加坡法院為管轄法院。" },
    title: "外國管轄條款",
    detail: "約定外國法院為管轄法院，於跨境執行、訴訟成本上對台灣企業極不利。",
  },
];

describe("risk findings keep Traditional Chinese copy unchanged", () => {
  it("covers all 13 rules", () => {
    expect(CASES.map((c) => c.id).sort()).toEqual(Object.keys(riskFindingEnglish).sort());
    expect(CASES).toHaveLength(13);
  });

  for (const c of CASES) {
    it(`${c.id}: title and detail match the original wording`, () => {
      const f = find(c.input, c.id);
      expect(f.title).toBe(c.title);
      expect(f.detail).toBe(c.detail);
    });
  }

  it("keeps the minimum wage suggestion text", () => {
    const f = find({ templateId: "employ", values: { salary: "25000" } }, "employ-below-min-wage");
    expect(f.suggestion).toBe("調至 NT$29,500 以上；部分工時應換算最低時薪。");
  });
});

describe("English risk findings include the triggering values", () => {
  for (const c of CASES) {
    it(`${c.id}: English copy is free of CJK text`, () => {
      const en = englishRiskFinding(find(c.input, c.id));
      for (const text of [en.title, en.detail, en.suggestion]) expect(text).not.toMatch(cjk);
      for (const value of c.en ?? []) expect(en.title).toContain(value);
    });
  }

  it("uses English thousands separators for money", () => {
    const en = englishRiskFinding(find({ templateId: "employ", values: { salary: "25000" } }, "employ-below-min-wage"));
    expect(en.title).toBe("Monthly salary of NT$25,000 is below the minimum wage");
    expect(en.detail).toContain("NT$29,500");
    expect(en.suggestion).toContain("NT$29,500");
    const big = englishRiskFinding(find({ templateId: "loan", values: { amount: "45000000" } }, "high-value"));
    expect(big.title).toBe("Contract amount of NT$45,000,000 is a significant sum");
  });

  it("formats each dynamic title exactly", () => {
    expect(englishRiskFinding(find({ templateId: "loan", values: { rate: "18.5" } }, "loan-rate-over-16")).title)
      .toBe("Annual interest rate of 18.5% exceeds the Civil Code §205 limit");
    expect(englishRiskFinding(find({ templateId: "freelance", values: { penalty_rate: "0.8" } }, "penalty-rate-high")).title)
      .toBe("Late-delivery penalty of 0.8% per day (over 180% a year)");
    expect(englishRiskFinding(find({ templateId: "employ", values: { work_hours: "10" } }, "employ-over-8h")).title)
      .toBe("10 working hours a day exceeds the legal limit");
  });

  it("falls back to Traditional Chinese when params are missing or the id is unknown", () => {
    const f = find({ templateId: "nda", values: { term_years: "15" } }, "nda-term-long");
    const withoutParams = englishRiskFinding({ ...f, params: undefined });
    expect(withoutParams.title).toBe(f.title);
    expect(withoutParams.detail).not.toMatch(cjk);
    const unknown = englishRiskFinding({ id: "llm-x", title: "中文標題", detail: "中文說明", suggestion: "中文建議" });
    expect(unknown).toEqual({ title: "中文標題", detail: "中文說明", suggestion: "中文建議" });
  });
});

describe("English submit error mapping", () => {
  const known: [string, number][] = [
    ["unauthorised", 401],
    ["Invalid JSON", 400],
    ["草稿編號與授權 token 必須一起提供", 400],
    ["缺少必要欄位（範本/欄位/甲方簽名）", 400],
    ["草稿連結無效、已過期或已使用", 409],
    ["本月免費額度已用完", 402],
    ["Unknown template: foo", 400],
  ];

  for (const [message, status] of known) {
    it(`maps "${message}" to English`, () => {
      const text = englishSubmitError(message, status);
      expect(text).not.toMatch(cjk);
      expect(text).not.toBe(message);
      expect(text).not.toContain("HTTP");
    });
  }

  it("passes unknown English messages through", () => {
    expect(englishSubmitError("Database timeout", 500)).toBe("Database timeout");
  });

  it("uses a generic message with the status for unknown Chinese messages", () => {
    expect(englishSubmitError("伺服器忙碌中", 503)).toBe("Submission failed (HTTP 503). Please try again.");
    expect(englishSubmitError(undefined, 500)).toBe("Submission failed (HTTP 500). Please try again.");
    expect(englishSubmitError("   ", 500)).toBe("Submission failed (HTTP 500). Please try again.");
  });

  it("leaves the Traditional Chinese path unchanged", async () => {
    const { contractNewStrings } = await import("@/lib/i18n/pages/contract-new");
    const t = contractNewStrings["zh-Hant"];
    const zhMessage = (error: string | undefined) => error || t.submitFailed;
    expect(zhMessage("草稿連結無效、已過期或已使用")).toBe("草稿連結無效、已過期或已使用");
    expect(zhMessage("伺服器忙碌中")).toBe("伺服器忙碌中");
    expect(zhMessage(undefined)).toBe("送出失敗");
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("app/contracts/new/page.tsx", "utf8");
    expect(page).toContain('locale === "en" ? englishSubmitError(json.error, res.status) : json.error || t.submitFailed');
  });
});
