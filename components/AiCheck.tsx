import { Icon } from "./Icon";
import { RiskFindingCard } from "./RiskFindingCard";
import { t, type Locale } from "@/lib/i18n/dict";
import type { LlmResult } from "@/lib/llm-risk";

/** The AI check is counted per browser id; first-time visitors get theirs here. */
export async function ensureAiIdentity(): Promise<void> {
  try {
    await fetch("/api/billing/status", { cache: "no-store", signal: AbortSignal.timeout(5_000) });
  } catch {
    // The rule-based check still runs; the API answers "no_uid" for the AI part.
  }
}

export function AiCheckOption({ locale, id, checked, onChange }: {
  locale: Locale;
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="dg-checkbox-row" htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{t(locale, "check.opt_llm")}</span>
    </label>
  );
}

const FAILURE_KEYS: Record<string, string> = {
  no_uid: "check.ai_no_uid",
  quota_exceeded: "check.ai_quota_exceeded",
  timeout: "check.ai_timeout",
};

export function AiCheckResult({ locale, llm, chars }: { locale: Locale; llm?: LlmResult; chars: number }) {
  if (!llm || llm.status === "off") return null;
  if (llm.status !== "ok") {
    return (
      <div className="dg-notice dg-notice--warning dg-risk-status" role="status">
        <Icon name="alert" size={14} /><span>{t(locale, FAILURE_KEYS[llm.status] ?? "check.ai_failed")}</span>
      </div>
    );
  }
  const truncated = llm.checkedChars !== undefined && llm.checkedChars < chars && (
    <div className="dg-notice dg-notice--warning dg-risk-status" role="status">
      <Icon name="alert" size={14} />
      <span>{t(locale, "check.ai_truncated").replace("{n}", llm.checkedChars.toLocaleString("en"))}</span>
    </div>
  );
  if (llm.findings.length === 0) {
    return (
      <>
        <div className="dg-notice dg-notice--info dg-risk-status" role="status">
          <Icon name="sparkles" size={14} /><span>{t(locale, "check.ai_none")}</span>
        </div>
        {truncated}
      </>
    );
  }
  return (
    <section className="dg-stack" aria-labelledby="ai-findings-title">
      <h2 id="ai-findings-title" className="dg-eyebrow dg-check-ai-heading"><Icon name="sparkles" size={12} />{t(locale, "check.ai_heading")}</h2>
      <p className="dg-helper">{t(locale, "check.ai_verify")}</p>
      {truncated}
      <div className="dg-risk-findings" lang="zh-Hant">
        {llm.findings.map((finding) => <RiskFindingCard key={finding.id} finding={finding} source="ai" />)}
      </div>
    </section>
  );
}
