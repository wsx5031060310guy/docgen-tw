"use client";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { LawyerReferralCTA } from "./LawyerReferralCTA";
import type { RiskFinding, RiskLevel } from "@/lib/risk-rules";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { contractNewStrings, riskFindingEnglish } from "@/lib/i18n/pages/contract-new";

type HeadingLevel = 2 | 3 | 4;

type CheckResult = {
  summary: {
    level: RiskLevel;
    reds: number;
    yellows: number;
    needsLawyer: boolean;
    oneliner: string;
  };
  findings: RiskFinding[];
};

const LEVEL_STYLE: Record<RiskLevel, { notice: string; chip: string; icon: string }> = {
  red: { notice: "error", chip: "chip-bad", icon: "alertOctagon" },
  yellow: { notice: "warning", chip: "chip-warn", icon: "alert" },
  "green-info": { notice: "success", chip: "chip-good", icon: "checkCircle" },
};

export function RiskCheckPanel({
  templateId,
  values,
  context,
  headingLevel,
  locale = DEFAULT_LOCALE,
}: {
  templateId: string;
  values: Record<string, string>;
  context?: string;
  headingLevel?: HeadingLevel;
  locale?: Locale;
}) {
  const t = contractNewStrings[locale];
  const levelLabel: Record<RiskLevel, string> = { red: t.riskRed, yellow: t.riskYellow, "green-info": t.riskGreen };
  const [result, setResult] = useState<CheckResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestBody = JSON.stringify({ templateId, values });

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      if (!templateId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/risk-check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: requestBody,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as CheckResult;
        if (!cancelled) setResult(data);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 400); // debounce 400ms
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [templateId, requestBody]);

  if (loading && !result) {
    return (
      <div className="dg-notice dg-notice--info dg-risk-status" role="status" aria-live="polite" aria-busy="true">
        <Icon name="loader" size={14} className="spin" />
        <span>{t.riskLoading}</span>
      </div>
    );
  }
  if (error && !result) {
    return (
      <div className="dg-notice dg-notice--error dg-risk-status" role="alert">
        <Icon name="alertOctagon" size={14} />
        <span>{t.riskUnavailable}{error}</span>
      </div>
    );
  }
  if (!result) return null;

  const s = LEVEL_STYLE[result.summary.level];
  const HeadingTag = headingLevel ? (`h${headingLevel}` as "h2" | "h3" | "h4") : "p";

  return (
    <div className="dg-risk-panel" aria-busy={loading || undefined}>
      {loading && (
        <div className="dg-notice dg-notice--info dg-risk-status" role="status" aria-live="polite">
          <Icon name="loader" size={14} className="spin" />
          <span>{t.riskReloading}</span>
        </div>
      )}
      {error && (
        <div className="dg-notice dg-notice--error dg-risk-status" role="alert">
          <Icon name="alertOctagon" size={14} />
          <span>{t.riskReloadFailed}{error}{t.riskReloadFailedEnd}</span>
        </div>
      )}
      <div
        className={`dg-notice dg-notice--${s.notice} dg-risk-summary`}
      >
        <div className="dg-risk-summary__header">
          <Icon name={s.icon} size={16} />
          <HeadingTag className="dg-risk-summary__title">
            {t.riskTitle}{levelLabel[result.summary.level]}
          </HeadingTag>
          <span className="dg-risk-summary__counts">
            {t.riskCountRed}{result.summary.reds}{t.riskCountYellow}{result.summary.yellows}
          </span>
        </div>
        <p className="dg-risk-summary__oneliner">{locale === "en"
          ? result.summary.level === "red"
            ? `${t.riskSummaryRedBefore}${result.summary.reds}${t.riskSummaryRedAfter}`
            : result.summary.level === "yellow"
              ? `${t.riskSummaryYellowBefore}${result.summary.yellows}${t.riskSummaryYellowAfter}`
              : t.riskSummaryGreen
          : result.summary.oneliner}</p>
        <p className="dg-risk-summary__helper">
          {t.riskDisclaimer}
        </p>
      </div>

      {result.findings.length > 0 ? (
        <div className="dg-risk-findings">
          {result.findings.map((f) => {
            const fs = LEVEL_STYLE[f.level];
            return (
              <div key={f.id} className="card dg-risk-finding">
                <div className="dg-risk-finding__header">
                  <span className={`chip ${fs.chip} dg-risk-finding__level`}>
                    <Icon name={fs.icon} size={10} />
                    {levelLabel[f.level]}
                  </span>
                  <strong className="dg-risk-finding__title">{locale === "en" ? riskFindingEnglish[f.id]?.title ?? f.title : f.title}</strong>
                </div>
                <p className="dg-risk-finding__detail">
                  {locale === "en" ? riskFindingEnglish[f.id]?.detail ?? f.detail : f.detail}
                </p>
                <p className="dg-risk-finding__suggestion">
                  <b>{t.riskSuggestion}</b>{locale === "en" ? riskFindingEnglish[f.id]?.suggestion ?? f.suggestion : f.suggestion}
                </p>
                {f.legalBasis.length > 0 && (
                  <div className="dg-risk-finding__legal">
                    {f.legalBasis.map((b) => (
                      <span key={b} className="chip chip-mono dg-risk-finding__basis">
                        {b}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="dg-notice dg-notice--success dg-risk-status" role="status">
          <Icon name="checkCircle" size={14} />
          <span>{t.riskNone}</span>
        </div>
      )}

      {result.summary.needsLawyer && (
        <LawyerReferralCTA variant="card" context={context ?? templateId} headingLevel={headingLevel} locale={locale} />
      )}
    </div>
  );
}
