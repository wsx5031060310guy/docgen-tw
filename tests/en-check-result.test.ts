import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import CheckEn from "@/app/en/check/page";
import { RiskFindingCard } from "@/components/RiskFindingCard";
import { englishRiskFinding, leaseRiskFindingEnglish, riskFindingEnglish, textCheckRiskFindingEnglish } from "@/lib/i18n/pages/contract-new";
import { laborFindingEnglish } from "@/lib/risk-rules-labor";
import { runTextOnlyRiskCheck, summarizeRisk } from "@/lib/risk-rules-text";

const han = /[㐀-鿿]/u;
const state = vi.hoisted(() => ({ values: [] as unknown[], index: 0 }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => state.index < state.values.length
      ? [state.values[state.index++], () => {}]
      : actual.useState(initial),
  };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/en/check",
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
}));
const resultFor = (text: string) => {
  const findings = runTextOnlyRiskCheck(text);
  return { findings, summary: summarizeRisk(findings), chars: text.length, llm: { status: "off" as const, findings: [] }, templateSuggestion: { templateId: "loan", name: "消費借貸契約" } };
};
const renderResult = (text: string, result: unknown = resultFor(text)) => {
  state.values = [text, result, text, false, null, false];
  state.index = 0;
  const html = renderToStaticMarkup(createElement(CheckEn));
  state.values = [];
  return html.slice(html.indexOf('class="dg-check-results"'), html.indexOf('class="dg-page-shell dg-check-shell dg-check-disclaimer"'));
};

describe("English quick-check rule coverage", () => {
  it("translates every rule code that can reach the pasted-text checker", () => {
    const files = ["lib/risk-rules.ts", "lib/risk-rules-labor.ts", "lib/risk-rules-lease.ts", "lib/risk-rules-text.ts"];
    const codes = new Set<string>();
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/\bid:\s*"([a-z]+(?:-[a-z0-9]+)+)"/g)) codes.add(match[1]);
      if (file.endsWith("risk-rules-labor.ts")) {
        const copy = source.split("const COPY:")[1].split("// 英文說明")[0];
        for (const match of copy.matchAll(/^\s*"(labor-[a-z-]+)":/gm)) codes.add(match[1]);
      }
    }
    const english = { ...riskFindingEnglish, ...leaseRiskFindingEnglish, ...laborFindingEnglish, ...textCheckRiskFindingEnglish };
    expect([...codes].sort()).toEqual(Object.keys(english).sort());
    for (const [code, copy] of Object.entries(english)) {
      for (const field of ["title", "detail", "suggestion"] as const) {
        expect(copy[field].trim(), `${code}.${field}`).not.toBe("");
        expect(copy[field], `${code}.${field}`).not.toMatch(han);
      }
    }
  });

  it("keeps the actual numeric values in the five added translations", () => {
    for (const [text, code, number] of [
      ["時薪 NT$120。", "employ-hourly-below-min-wage", "120"],
      ["契約總價 NT$1,250,000。", "high-value-text", "1,250,000"],
    ]) {
      const finding = runTextOnlyRiskCheck(text).find((row) => row.id === code);
      expect(finding, code).toBeDefined();
      const copy = englishRiskFinding(finding!);
      expect(copy.title).toContain(number);
      if (code === "employ-hourly-below-min-wage") expect(copy.detail).toMatch(/20\d\d-\d\d-\d\d/);
      for (const field of Object.values(copy)) expect(field).not.toMatch(han);
    }
  });
});

describe("English quick-check result", () => {
  it("renders the reported Chinese loan example in English, apart from formal statute names", () => {
    const html = renderResult("借款年利率 36%。每逾一日按本金 2% 計付違約金。");
    expect(html).toContain("Annual interest rate of 36%");
    expect(html).toContain("2% per day");
    expect(html).toContain("Loan Agreement");
    expect(html).toContain("Red 2 · Yellow 1");
    expect(html.replace(/<span[^>]*lang="zh-Hant"[^>]*>[^<]*<\/span>/g, "")).not.toMatch(han);
  });

  it("warns for mostly English text and omits unsupported absence findings", () => {
    const text = "This loan agreement states an annual interest rate of 36% and a daily late payment penalty of 2%. Disputes go to Taiwan Taipei District Court. Damages are payable after breach. Signed by both parties. ".repeat(2);
    const html = renderResult(text);
    expect(html).toContain("English clauses were not checked");
    expect(html).not.toContain("No known risky wording was found");
    expect(html).not.toContain("No rule-based red flags");
    for (const code of ["missing-jurisdiction", "missing-penalty", "missing-signature-clause"]) {
      const finding = resultFor(text).findings.find((row) => row.id === code);
      expect(finding, code).toBeDefined();
      expect(html).not.toContain(englishRiskFinding(finding!).title);
    }
  });

  it("checks bilingual and Chinese contracts with English names normally", () => {
    const bilingual = (`借款年利率 36%。每逾一日按本金 2% 計付違約金。`.repeat(8) + " This agreement is between two parties and includes the English translation of the Chinese clauses. ").repeat(3);
    const company = "本契約由甲方與乙方簽署。借款年利率 36%。".repeat(10) + " Acme International Holdings Limited, Taiwan Taipei District Court";
    for (const text of [bilingual, company]) {
      const html = renderResult(text);
      expect(html).not.toContain("English clauses were not checked");
      expect(html).toContain("Annual interest rate of 36%");
    }
  });

  it("counts AI findings in the summary when the text is mostly English", () => {
    const ai = { id: "llm-0", level: "red", title: "Unlimited liability", detail: "d", suggestion: "s", legalBasis: [], referLawyer: true };
    const english = "This services agreement is entered into by the client and the contractor for software work. ".repeat(6);
    for (const [text, counts] of [[english + "Total NT$1,250,000.", "Red 1 · Yellow 1"], [english, "Red 1 · Yellow 0"]]) {
      const html = renderResult(text, { ...resultFor(text), llm: { status: "ok", findings: [ai] } });
      expect(html).toContain(counts);
      expect(html).toContain("Red flag");
      expect(html).toContain("Unlimited liability");
      expect(html).toContain("dg-referral-card");
    }
    const quiet = renderResult(english);
    expect(quiet).not.toContain("dg-referral-card");
  });

  it("shows an unknown AI finding with English labels and Chinese fallback text marked", () => {
    const text = "借款年利率 36%。";
    const result = { ...resultFor(text), llm: { status: "ok", findings: [{
      id: "llm-0", level: "yellow", title: "中文標題", detail: "中文說明",
      suggestion: "中文建議", legalBasis: ["民法 §205"], referLawyer: false,
    }] } };
    const html = renderResult(text, result);
    expect(html).toContain("Yellow · AI");
    expect(html).toContain('lang="zh-Hant">中文標題');
    expect(html).toContain('lang="zh-Hant">中文說明');
    expect(html).toContain('lang="zh-Hant">中文建議');
  });
});

describe("Chinese quick-check and shared-card markup", () => {
  const finding = { id: "missing-jurisdiction", level: "yellow" as const, title: "未約定管轄法院", detail: "合約未指明發生爭議時之第一審管轄法院。", suggestion: "加入管轄法院條款。", legalBasis: ["民事訴訟法 §1"] };
  const before = '<article class="card dg-risk-finding"><div class="dg-risk-finding__header"><span class="chip chip-warn dg-risk-finding__level"><span class="ic " style="width:10px;height:10px" aria-hidden="true"><svg viewBox="0 0 24 24" stroke-width="1.75" focusable="false" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path></svg></span>黃燈</span><h3 class="dg-risk-finding__title">未約定管轄法院</h3></div><p class="dg-risk-finding__detail">合約未指明發生爭議時之第一審管轄法院。</p><p class="dg-risk-finding__suggestion"><strong>建議：</strong>加入管轄法院條款。</p><div class="dg-risk-finding__legal" aria-label="相關法條"><span class="chip chip-mono dg-risk-finding__basis">民事訴訟法 §1</span></div></article>';
  it("keeps both Chinese consumers' default card byte-for-byte", () => {
    expect(renderToStaticMarkup(createElement(RiskFindingCard, { finding }))).toBe(before);
    expect(renderToStaticMarkup(createElement(RiskFindingCard, { finding, source: "ai" }))).toBe(before.replace('class="card dg-risk-finding"', 'class="card dg-risk-finding dg-risk-finding--ai"').replace("黃燈</span>", "黃燈 · AI</span>"));
  });
  it("marks a future untranslated finding as Traditional Chinese on the English page", () => {
    const html = renderToStaticMarkup(createElement(RiskFindingCard, { finding: { ...finding, id: "future-rule" }, locale: "en" }));
    expect(html).toContain('lang="zh-Hant">未約定管轄法院');
    expect(html).toContain('lang="zh-Hant">合約未指明');
    expect(html).toContain('lang="zh-Hant">加入管轄法院條款');
    expect(html).toContain("Suggestion:");
    expect(html).toContain('aria-label="Related statutes"');
  });
});
