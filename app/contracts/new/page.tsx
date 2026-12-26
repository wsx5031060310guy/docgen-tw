"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Stepper } from "@/components/Stepper";
import { Icon } from "@/components/Icon";
import { ContractPreview } from "@/components/ContractPreview";
import { SignaturePad } from "@/components/SignaturePad";
import { RiskCheckPanel } from "@/components/RiskCheckPanel";
import { BillingBanner } from "@/components/BillingBanner";
import { ContractTemplatePicker } from "@/components/ContractTemplatePicker";
import { ContractFormFields, type ContractFieldGroups } from "@/components/ContractFormFields";
import { ContractComplete } from "@/components/ContractComplete";
import { AiContractBox } from "@/components/AiContractBox";
import { byParty, creatorPartyOf, withCreatorParty } from "@/lib/contract-party";
import { TEMPLATES, getTemplate, type Values } from "@/lib/templates";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pathForLocale } from "@/lib/i18n/locale-shared";
import { contractNewStrings, englishSubmitError, signaturePartyLabel } from "@/lib/i18n/pages/contract-new";
import { TEMPLATE_CATALOG_EN } from "@/lib/i18n/template-catalog-en";
import { getEnglishTemplateField } from "@/lib/i18n/template-fields-en";

function NewInner({ locale }: { locale: Locale }) {
  const t = contractNewStrings[locale];
  const router = useRouter();
  const params = useSearchParams();
  const tplParam = params.get("tpl") || TEMPLATES[0].id;
  const fromMilestone = params.get("fromMilestone");
  const draftParam = params.get("draft");
  const draftTokenParam = params.get("t");
  const incompleteDraftLink = Boolean(draftParam) !== Boolean(draftTokenParam);

  const [tplId, setTplId] = useState<string>(tplParam);
  const tpl = getTemplate(tplId) || TEMPLATES[0];
  const [step, setStep] = useState(1);
  const [values, setValues] = useState<Values>({ ...tpl.defaults });
  const [prefillBanner, setPrefillBanner] = useState<string | null>(
    incompleteDraftLink ? t.draftInvalid : null,
  );
  const [prefillFailed, setPrefillFailed] = useState(incompleteDraftLink);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showLegal, setShowLegal] = useState(false);
  const [creatorSignature, setCreatorSignature] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [contractId, setContractId] = useState<string | null>(null);
  const [recipientUrl, setRecipientUrl] = useState<string | null>(null);
  const [signingToken, setSigningToken] = useState<string | null>(null);
  const [sourceDraft, setSourceDraft] = useState<{ id: string; token: string } | null>(null);
  const pendingPrefill = useRef<{ templateId: string; values: Values } | null>(null);
  const activeTemplateId = useRef(tplId);
  const submitInFlight = useRef(false);

  useEffect(() => {
    activeTemplateId.current = tplId;
  }, [tplId]);

  const applyPrefill = useCallback((templateId: string, nextValues: Values) => {
    const targetTemplate = getTemplate(templateId) || TEMPLATES[0];
    pendingPrefill.current = { templateId: targetTemplate.id, values: nextValues };
    if (targetTemplate.id === activeTemplateId.current) {
      setValues({ ...targetTemplate.defaults, ...nextValues });
      pendingPrefill.current = null;
      setErrors({});
    } else {
      setTplId(targetTemplate.id);
    }
  }, []);

  useEffect(() => {
    const prefill = pendingPrefill.current;
    setValues(
      prefill?.templateId === tpl.id
        ? { ...tpl.defaults, ...prefill.values }
        : { ...tpl.defaults },
    );
    if (prefill?.templateId === tpl.id) pendingPrefill.current = null;
    setErrors({});
  }, [tpl, tplId]);

  // Prefill from a milestone (e.g., overdue → 催款通知書)
  useEffect(() => {
    if (!fromMilestone) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/milestones/${fromMilestone}/dunning-prefill`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        if (cancelled) return;
        const targetTemplate = getTemplate(j.templateId || tplParam) || TEMPLATES[0];
        applyPrefill(targetTemplate.id, j.values || {});
        setPrefillFailed(false);
        setPrefillBanner(t.milestonePrefill);
        setStep(2);
      } catch {
        if (cancelled) return;
        setPrefillFailed(true);
        setPrefillBanner(t.milestoneError);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyPrefill, fromMilestone, tplParam, t.milestoneError, t.milestonePrefill]);

  useEffect(() => {
    if (!draftParam && !draftTokenParam) return;
    if (!draftParam || !draftTokenParam) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(
          `/api/contract-drafts/${encodeURIComponent(draftParam)}?t=${encodeURIComponent(draftTokenParam)}`,
        );
        if (cancelled) return;
        if (response.status === 410) {
          setPrefillFailed(true);
          setPrefillBanner(t.draftUsed);
          return;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json() as { templateId: string; values: Values };
        if (cancelled) return;
        applyPrefill(data.templateId, data.values || {});
        setSourceDraft({ id: draftParam, token: draftTokenParam });
        setPrefillFailed(false);
        setPrefillBanner(t.draftPrefill);
        setStep(2);
      } catch {
        if (cancelled) return;
        setPrefillFailed(true);
        setPrefillBanner(t.draftInvalid);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyPrefill, draftParam, draftTokenParam, t.draftInvalid, t.draftPrefill, t.draftUsed]);

  const setVal = (k: string, v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    if (errors[k]) {
      setErrors((e) => {
        const n = { ...e };
        delete n[k];
        return n;
      });
    }
  };

  const validate = () => {
    const e: Record<string, string> = {};
    tpl.fields.forEach((f) => {
      if (f.required && !String(values[f.id] || "").trim()) e[f.id] = t.fieldRequired;
    });
    if (tpl.id === "loan" && parseFloat(values.rate || "0") > 16) e.rate = t.rateLimit;
    setErrors(e);
    const firstError = Object.keys(e)[0];
    if (firstError) {
      requestAnimationFrame(() => document.getElementById(`contract-field-${firstError}`)?.focus());
    }
    return Object.keys(e).length === 0;
  };

  const groupedFields = useMemo(() => {
    const g: ContractFieldGroups = {};
    tpl.fields.forEach((f) => {
      const k = f.group || "main";
      if (!g[k]) g[k] = [];
      g[k].push(f);
    });
    return g;
  }, [tpl]);

  // 「我是哪一方」跟其他欄位一起放在 values，草稿存在哪裡它就跟到哪裡。
  const creator = creatorPartyOf(values, tpl.singleParty);
  const creatorName = creator === "b" ? values.party_b_name : values.party_a_name;
  const recipientName = creator === "b" ? values.party_a_name : values.party_b_name;
  const signature = byParty(creator, creatorSignature, "");

  async function submitToAPI() {
    setSubmitting(true);
    setSubmitErr(null);
    try {
      const res = await fetch("/api/contracts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          templateId: tpl.id,
          values,
          partyASignature: creatorSignature,
          recipientName,
          ...(sourceDraft ? { draftId: sourceDraft.id, draftToken: sourceDraft.token } : {}),
        }),
      });
      const json = await res.json();
      if (res.status === 402 && json.quotaExceeded) {
        throw new Error(t.quotaExceeded);
      }
      if (!res.ok) throw new Error(locale === "en" ? englishSubmitError(json.error, res.status) : json.error || t.submitFailed);
      setContractId(json.id);
      setRecipientUrl(json.recipientSignUrl || null);
      setSigningToken(json.signingToken || null);
    } catch (e) {
      setSubmitErr((e as Error).message);
      throw e;
    } finally {
      setSubmitting(false);
    }
  }

  const proceed = async () => {
    if (step === 2 && !validate()) return;
    if (step === 3 && !creatorSignature) return;
    if (step === 3) {
      if (submitInFlight.current) return;
      submitInFlight.current = true;
      try {
        await submitToAPI();
      } catch {
        return;
      } finally {
        submitInFlight.current = false;
      }
    }
    setStep((s) => Math.min(4, s + 1));
  };

  const stepNames = [t.stepTemplate, t.stepDetails, t.stepSign, t.stepDone];

  return (
    <main className="page dg-newcontract-page" id="main-content">
      {step < 4 && (
        <header className="dg-newcontract-progress">
          <div className="dg-page-shell dg-newcontract-progress__inner">
            <h1 className="dg-page-title">{t.title}</h1>
            <Stepper steps={stepNames} current={step - 1} locale={locale} />
            <div className="dg-newcontract-draft-status" role="status">
              <Icon name="save" size={13} /> {t.draftStatus}
            </div>
          </div>
        </header>
      )}

      {step < 4 ? (
        <div className="dg-page-shell dg-newcontract-grid">
          <div className="dg-newcontract-form">
            {step === 1 && (
              <div className="dg-stack">
                {prefillBanner && prefillFailed && (
                  <div className="dg-notice dg-notice--warning dg-newcontract-prefill" role="status">
                    <Icon name="info" size={13} />{prefillBanner}
                  </div>
                )}
                <BillingBanner locale={locale} />
                <AiContractBox
                  locale={locale}
                  onDraft={(draft) => {
                    if (!draft.templateId) return;
                    const draftTemplate = getTemplate(draft.templateId);
                    applyPrefill(draft.templateId, draft.values);
                    setPrefillFailed(false);
                    setPrefillBanner(
                      `${t.aiPrefillBefore}${Object.keys(draft.values).length}${t.aiPrefillAfter}` +
                        (draft.missing.length ? `${t.aiMissing}${draft.missing.map((label) => {
                          if (locale !== "en") return label;
                          const field = draftTemplate?.fields.find((item) => item.label === label);
                          return field && draftTemplate ? getEnglishTemplateField(draftTemplate.id, field.id, "label", label) : label;
                        }).join(locale === "en" ? ", " : "、")}${t.aiMissingEnd}` : ""),
                    );
                    setStep(2);
                  }}
                />
                <div className="dg-newcontract-step-heading">
                  <h2 className="dg-section-title">{t.step1Title}</h2>
                  <p className="dg-text-secondary">
                    {t.step1Help}
                  </p>
                </div>
                <ContractTemplatePicker
                  locale={locale}
                  templates={TEMPLATES}
                  selectedTemplate={tpl}
                  showLegal={showLegal}
                  onSelect={setTplId}
                  onToggleLegal={() => setShowLegal((visible) => !visible)}
                />
              </div>
            )}

            {step === 2 && (
              <div className="dg-stack">
                <div className="dg-newcontract-step-heading">
                  <h2 className="dg-section-title">{t.step2Title}</h2>
                  <p className="dg-text-secondary">
                    {t.step2HelpBefore}<b>{t.step2HelpBold}</b>{t.step2HelpAfter}
                  </p>
                </div>
                {prefillBanner && (
                  <div
                    className={`dg-notice ${prefillFailed ? "dg-notice--warning" : "dg-notice--info"} dg-newcontract-prefill`}
                    role="status"
                  >
                    <Icon name="info" size={13} /> {prefillBanner}
                  </div>
                )}
                <ContractFormFields
                  locale={locale}
                  template={tpl}
                  groups={groupedFields}
                  values={values}
                  errors={errors}
                  onChange={setVal}
                />
              </div>
            )}

            {step === 2 && (
              <section className="dg-newcontract-risk" aria-labelledby="contract-risk-heading">
                <h2 className="dg-eyebrow" id="contract-risk-heading">
                  {t.riskHeading}
                </h2>
                <RiskCheckPanel templateId={tpl.id} values={values} context={locale === "en" ? TEMPLATE_CATALOG_EN[tpl.id]?.name ?? tpl.name : tpl.name} headingLevel={3} locale={locale} />
              </section>
            )}

            {step === 3 && (
              <div className="dg-stack">
                <div className="dg-newcontract-step-heading">
                  <h2 className="dg-section-title">{t.step3Title}</h2>
                  <p className="dg-text-secondary">
                    {tpl.singleParty ? t.step3HelpSingle : t.step3Help}
                  </p>
                </div>
                {!tpl.singleParty && (
                  <fieldset className="dg-newcontract-fieldset" disabled={submitting}>
                    <legend className="field-label" style={{ marginBottom: 8 }}>{t.iAm}</legend>
                    <div style={{ display: "grid", gap: 8 }}>
                      {(["a", "b"] as const).map((party) => (
                        <label
                          key={party}
                          style={{
                            display: "flex", alignItems: "center", gap: 8, minHeight: 44, padding: "8px 16px",
                            border: `1px solid var(${creator === party ? "--primary" : "--line"})`, borderRadius: 8,
                            background: creator === party ? "var(--primary-soft)" : "var(--bg-elev)", cursor: "pointer",
                          }}
                        >
                          <input
                            type="radio"
                            name="creator-party"
                            value={party}
                            checked={creator === party}
                            onChange={() => setValues((current) => withCreatorParty(current, party))}
                            style={{ width: 20, height: 20, flex: "0 0 auto", accentColor: "var(--primary)" }}
                          />
                          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                            {signaturePartyLabel(tpl, party, locale)}{locale === "en" ? ": " : ""}
                            {(party === "b" ? values.party_b_name : values.party_a_name) || t.nameMissing}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
                <fieldset className="dg-newcontract-fieldset">
                  <legend className="dg-visually-hidden">{t.signatureLegend}</legend>
                  <SignaturePad
                    locale={locale}
                    label={`${signaturePartyLabel(tpl, creator, locale)}${locale === "en" ? ": " : "　"}${creatorName || t.nameMissing}`}
                    value={creatorSignature}
                    onChange={setCreatorSignature}
                  />
                </fieldset>
                <p className="dg-newcontract-signature-status" role="status" aria-live="polite">
                  {creatorSignature ? t.signatureDone : t.signaturePending}
                </p>
                {submitErr && (
                  <div className="dg-notice dg-notice--error dg-newcontract-submit-error" id="contract-submit-error" role="alert">
                    <Icon name="alert" size={12} />{submitErr}
                  </div>
                )}
              </div>
            )}

            <div className="dg-newcontract-cta" role="group" aria-label={t.actions}>
              <button
                className="btn btn-soft"
                onClick={() => (step === 1 ? router.push(pathForLocale(locale, "/")) : setStep((s) => s - 1))}
              >
                <Icon name="arrowLeft" size={14} />
                {step === 1 ? t.home : t.previous}
              </button>
              <div className="dg-newcontract-cta__primary">
                {step === 2 && Object.keys(errors).length > 0 && (
                  <span className="field-error">
                    <Icon name="alert" size={12} />{t.requiredFields}
                  </span>
                )}
                <button
                  className="btn btn-primary btn-lg"
                  onClick={proceed}
                  disabled={(step === 3 && !creatorSignature) || submitting}
                  aria-busy={submitting || undefined}
                  aria-describedby={step === 3 && submitErr ? "contract-submit-error" : undefined}
                >
                  {submitting
                    ? t.submitting
                    : step === 1
                    ? t.nextDetails
                    : step === 2
                    ? t.nextSign
                    : t.submit}
                  <Icon name="arrowRight" size={14} />
                </button>
              </div>
            </div>
          </div>

          <div className="dg-newcontract-preview">
            <div className="dg-newcontract-preview__toolbar">
              <div className="dg-newcontract-preview__label">
                <Icon name="eye" size={13} />{t.preview}
              </div>
              <div className="dg-newcontract-preview__meta">
                <span className="chip chip-zinc">
                  <Icon name="fileText" size={11} />
                  {tpl.clauses(values).length}{t.clauseCount}
                </span>
                <span className="chip chip-zinc">
                  <Icon name="scale" size={11} />
                  {[...new Set(tpl.clauses(values).flatMap((c) => c.ref))].length}{t.lawCount}
                </span>
              </div>
            </div>
            <ContractPreview template={tpl} values={values} sigA={signature.a} sigB={signature.b} locale={locale} />
          </div>
        </div>
      ) : (
        <ContractComplete
          locale={locale}
          template={tpl}
          values={values}
          sigA={creatorSignature}
          contractId={contractId}
          recipientUrl={recipientUrl}
          signingToken={signingToken}
          onHome={() => router.push(pathForLocale(locale, "/"))}
        />
      )}
    </main>
  );
}

export default function NewContractPage() {
  const locale: Locale = (usePathname() ?? "").match(/^\/en(\/|$)/) ? "en" : DEFAULT_LOCALE;
  return (
    <>
      <TopNav />
      <Suspense fallback={<div style={{ padding: 40 }}>{contractNewStrings[locale].loading}</div>}>
        <NewInner locale={locale} />
      </Suspense>
    </>
  );
}
