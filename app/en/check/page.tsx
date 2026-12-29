"use client";

import { useState } from "react";
import Link from "next/link";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { Icon } from "@/components/Icon";
import { LegalDisclaimer } from "@/components/LegalDisclaimer";
import { LawyerReferralCTA } from "@/components/LawyerReferralCTA";
import { RiskFindingCard, RISK_LEVEL_CLASS } from "@/components/RiskFindingCard";
import { UIState } from "@/components/UIState";
import { AiCheckOption, ensureAiIdentity } from "@/components/AiCheck";
import type { LlmResult } from "@/lib/llm-risk";
import { NO_HIT_NOTE, SOME_HIT_NOTE, TEXT_MAX_CHARS, checkFailureMessage, requestCheck, staleResultMessage, tooLongMessage } from "@/lib/check-messages";
import { t } from "@/lib/i18n/dict";
import { englishRiskFinding } from "@/lib/i18n/pages/contract-new";
import { TEMPLATE_CATALOG_EN } from "@/lib/i18n/template-catalog-en";
import type { RiskFinding, RiskLevel } from "@/lib/risk-rules";

const L = "en" as const;

type Result = {
  summary: { level: RiskLevel; reds: number; yellows: number; needsLawyer: boolean; oneliner: string };
  findings: RiskFinding[];
  llm?: LlmResult;
  chars: number;
  templateSuggestion?: { templateId: string; name: string } | null;
};

const LEVEL_LABEL: Record<RiskLevel, string> = {
  red: "Red flag",
  yellow: "Review recommended",
  "green-info": "No rule-based red flags",
};

const UNSUPPORTED_ABSENCE_RULES = new Set(["missing-jurisdiction", "missing-penalty", "missing-signature-clause"]);

function mostlyEnglish(text: string): boolean {
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  const han = (text.match(/[㐀-鿿]/gu) ?? []).length;
  return latin >= 200 && han / (latin + han) < 0.1;
}

function EnglishAiResults({ llm, chars }: { llm?: LlmResult; chars: number }) {
  if (!llm || llm.status === "off") return null;
  if (llm.status !== "ok") {
    const key = llm.status === "no_uid" ? "check.ai_no_uid"
      : llm.status === "quota_exceeded" ? "check.ai_quota_exceeded"
      : llm.status === "timeout" ? "check.ai_timeout" : "check.ai_failed";
    return <div className="dg-notice dg-notice--warning dg-risk-status" role="status"><Icon name="alert" size={14} /><span>{t(L, key)}</span></div>;
  }
  const truncated = llm.checkedChars !== undefined && llm.checkedChars < chars && (
    <div className="dg-notice dg-notice--warning dg-risk-status" role="status">
      <Icon name="alert" size={14} />
      <span>{t(L, "check.ai_truncated").replace("{n}", llm.checkedChars.toLocaleString("en"))}</span>
    </div>
  );
  if (llm.findings.length === 0) {
    return <><div className="dg-notice dg-notice--info dg-risk-status" role="status"><Icon name="sparkles" size={14} /><span>{t(L, "check.ai_none")}</span></div>{truncated}</>;
  }
  return (
    <section className="dg-stack" aria-labelledby="ai-findings-title">
      <h2 id="ai-findings-title" className="dg-eyebrow dg-check-ai-heading"><Icon name="sparkles" size={12} />{t(L, "check.ai_heading")}</h2>
      <p className="dg-helper">{t(L, "check.ai_verify")}</p>
      {truncated}
      <div className="dg-risk-findings">
        {llm.findings.map((finding) => <RiskFindingCard key={finding.id} finding={{ ...finding, ...englishRiskFinding(finding) }} source="ai" locale="en" />)}
      </div>
    </section>
  );
}

function EnglishCheckResults({
  result,
  checkedText,
  busy,
  problem,
}: {
  result: Result;
  checkedText: string;
  busy: boolean;
  problem: string | null;
}) {
  const limited = mostlyEnglish(checkedText);
  const findings = limited ? result.findings.filter((finding) => !UNSUPPORTED_ABSENCE_RULES.has(finding.id)) : result.findings;
  // Same basis as the API summary: rule findings plus AI findings.
  const counted = limited ? [...findings, ...(result.llm?.findings ?? [])] : [];
  const reds = limited ? counted.filter((finding) => finding.level === "red").length : result.summary.reds;
  const yellows = limited ? counted.filter((finding) => finding.level === "yellow").length : result.summary.yellows;
  const level: RiskLevel = limited ? (reds ? "red" : yellows ? "yellow" : "green-info") : result.summary.level;
  const style = RISK_LEVEL_CLASS[level];
  const needsLawyer = limited ? counted.some((finding) => finding.referLawyer) : result.summary.needsLawyer;
  const showSummary = !limited || counted.length > 0;

  return (
    <>
      {limited && (
        <div className="dg-notice dg-notice--warning dg-risk-status" role="status">
          <Icon name="alert" size={14} />
          <span>This rule-based check only understands Chinese clauses. English clauses were not checked by these rules.</span>
        </div>
      )}
      {busy && (
        <div className="dg-notice dg-notice--info dg-risk-status" role="status" aria-live="polite">
          <Icon name="loader" size={14} className="spin" />
          <span>Analyzing again; the previous result remains visible.</span>
        </div>
      )}
      {!busy && problem && (
        <div className="dg-notice dg-notice--warning dg-risk-status" role="status">
          <Icon name="alert" size={14} />
          <span>{staleResultMessage(L)}</span>
        </div>
      )}
      {showSummary && (
        <div className={`dg-notice dg-notice--${style.notice} dg-risk-summary`}>
          <div className="dg-risk-summary__header">
            <Icon name={style.icon} size={16} />
            <strong className="dg-risk-summary__title">{LEVEL_LABEL[level]}</strong>
            <span className="dg-risk-summary__counts">Red {reds} · Yellow {yellows}</span>
          </div>
          <p className="dg-risk-summary__oneliner">
            {reds > 0 ? `${reds} red-flag ${reds === 1 ? "finding" : "findings"} and ${yellows} yellow ${yellows === 1 ? "finding" : "findings"} detected; consider a lawyer review.`
              : yellows > 0 ? `${yellows} yellow ${yellows === 1 ? "finding" : "findings"} detected; review the clauses or consult a lawyer.`
              : "No rule-based red flags detected; consider a lawyer review before an important transaction."}
          </p>
        </div>
      )}
      {findings.length > 0 ? (
        <>
          <div className="dg-risk-findings">
            {findings.map((finding) => <RiskFindingCard key={finding.id} finding={{ ...finding, ...englishRiskFinding(finding) }} locale="en" />)}
          </div>
          <p className="dg-helper">{SOME_HIT_NOTE.en}</p>
        </>
      ) : !limited ? (
        <div className="dg-notice dg-notice--success dg-risk-status" role="status">
          <Icon name="checkCircle" size={14} />
          <span>{NO_HIT_NOTE.en}</span>
        </div>
      ) : null}
      <EnglishAiResults llm={result.llm} chars={result.chars} />
      {needsLawyer && (
        <LawyerReferralCTA
          variant="card"
          context="EN-pasted contract risk check (red findings)"
          locale={L}
        />
      )}
      {result.templateSuggestion && (
        <section className="dg-notice dg-notice--info dg-check-suggestion" aria-labelledby="template-suggestion-title-en">
          <h2 id="template-suggestion-title-en" className="dg-subsection-title dg-check-card-heading">
            <Icon name="sparkles" size={14} />Recommended template
          </h2>
          <p>
            The closest DocGen template is <strong>{TEMPLATE_CATALOG_EN[result.templateSuggestion.templateId]?.name ?? result.templateSuggestion.templateId}</strong>.
            Reissuing from a compliant template can address many common red flags in one pass.
          </p>
          <Link href={`/en/contracts/new?tpl=${result.templateSuggestion.templateId}`} className="btn btn-primary btn-sm">
            <Icon name="fileText" size={11} />Use template
          </Link>
        </section>
      )}
    </>
  );
}

export default function CheckEn() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [checkedText, setCheckedText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [useLlm, setUseLlm] = useState(false);

  async function run() {
    setErr(null);
    if (!text.trim()) return setErr("Please paste contract text");
    setBusy(true);
    if (useLlm) await ensureAiIdentity();
    const r = await requestCheck<Result>({ text, llm: useLlm });
    if (r.ok) {
      setResult(r.data);
      setCheckedText(text);
    }
    else setErr(checkFailureMessage(L, r.failure, { chars: text.length, usedAi: useLlm }));
    setBusy(false);
  }

  const tooLong = text.length > TEXT_MAX_CHARS;
  const problem = tooLong ? tooLongMessage(L, text.length) : err;

  return (
    <>
      <TopNav />
      <main className="page paper-bg dg-check-page">
        <header className="dg-page-shell dg-check-shell dg-check-hero">
          <div className="dg-eyebrow dg-check-eyebrow">
            <Icon name="shieldCheck" size={13} /> {t(L, "check.tag")}
          </div>
          <h1 className="dg-page-title dg-check-title">
            {t(L, "check.headline_pre")}
            <span className="dg-check-title-accent">{t(L, "check.headline_italic")}</span>
            {t(L, "check.headline_post")}
          </h1>
          <p className="dg-body dg-check-lead">
            DocGen TW runs <strong>keyword and heuristic rules</strong> for Taiwan law, including the Civil Code §205 interest cap,
            excessive penalties, unlimited confidentiality, unilateral termination, foreign jurisdiction, and missing venue clauses.
            <strong> Free, no signup, and contents are not stored.</strong>
          </p>
        </header>

        <section className="dg-page-shell dg-check-shell dg-check-workspace" aria-label="Contract risk analysis tool">
          <div className="dg-check-grid">
            <div className="card dg-card-compact dg-check-form-card">
              <div className="dg-check-field-heading">
                <label className="field-label dg-check-label" htmlFor="contract-text-en">Paste contract text</label>
              </div>
              <textarea
                id="contract-text-en"
                className="textarea dg-check-textarea"
                rows={14}
                placeholder={t(L, "check.placeholder")}
                value={text}
                onChange={(event) => setText(event.target.value)}
                aria-describedby={`contract-text-en-help${problem ? " contract-text-en-error" : ""}`}
                aria-invalid={Boolean(problem) || undefined}
              />
              <div id="contract-text-en-help" className="dg-check-text-meta">
                <span>{text.length.toLocaleString("en")} / 50,000 {t(L, "check.charcount")}</span>
                {(text || result) && (
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setText("");
                      setResult(null);
                      setErr(null);
                    }}
                  >
                    {t(L, "check.clear")}
                  </button>
                )}
              </div>
              <fieldset className="dg-check-options">
                <legend className="dg-visually-hidden">Analysis options</legend>
                <AiCheckOption locale={L} id="check-use-llm-en" checked={useLlm} onChange={setUseLlm} />
              </fieldset>
              {problem && (
                <div id="contract-text-en-error" className="field-error dg-check-error" role="alert">
                  <Icon name="alert" size={12} />{problem}
                </div>
              )}
              <button
                className="btn btn-primary btn-lg dg-check-submit"
                type="button"
                onClick={run}
                disabled={busy || tooLong || !text.trim()}
                aria-busy={busy || undefined}
              >
                {busy ? "Analyzing…" : t(L, "check.cta")}
                <Icon name={busy ? "loader" : "arrowRight"} size={14} className={busy ? "spin" : undefined} />
              </button>
            </div>

            <div className="dg-check-results" aria-busy={busy || undefined}>
              <h2 className="dg-visually-hidden">Risk-check results</h2>
              {!result && !busy && (
                <UIState status="empty" title="Waiting for a contract" description={t(L, "check.idle")} />
              )}
              {!result && busy && (
                <UIState status="loading" title="Analyzing the contract" description="Long contracts can take a moment. Keep this page open." />
              )}
              {result && <EnglishCheckResults result={result} checkedText={checkedText} busy={busy} problem={problem} />}
            </div>
          </div>
        </section>

        <section className="dg-page-shell dg-check-shell dg-check-disclaimer">
          <LegalDisclaimer locale={L} />
        </section>
      </main>
      <Footer locale={L} />
    </>
  );
}
