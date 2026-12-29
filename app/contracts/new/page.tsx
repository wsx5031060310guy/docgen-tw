"use client";
import { Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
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
import {
  applyPrefill, clearSavedForm, hasLink, newForm, openForm, readFormUrl, readSavedForm, saveForm, selectTemplate, withCurrentSignDate,
  type FormState,
} from "@/lib/contract-form-draft";
import { checkContractNumbers } from "@/lib/contract-number-check";
import { submissionContent } from "@/lib/contract-submission";
import { byParty, creatorPartyOf, withCreatorParty } from "@/lib/contract-party";
import { todayMinguo } from "@/lib/numberToChinese";
import { TEMPLATES, getTemplate, type Values } from "@/lib/templates";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pathForLocale } from "@/lib/i18n/locale-shared";
import { contractNewStrings, englishSubmitError, numberErrorText, signaturePartyLabel } from "@/lib/i18n/pages/contract-new";
import { TEMPLATE_CATALOG_EN } from "@/lib/i18n/template-catalog-en";
import { getEnglishTemplateField } from "@/lib/i18n/template-fields-en";

const subscribeNever = () => () => {};

// 頁面開著跨過台灣午夜時要換日期：每分鐘與頁面重新看得到時檢查，同一天回傳同一個物件就不會重畫。
let lastNow = new Date(0);
const readNow = () => {
  const now = new Date();
  if (todayMinguo(now) !== todayMinguo(lastNow)) lastNow = now;
  return lastNow;
};
const subscribeNow = (check: () => void) => {
  const timer = setInterval(check, 60_000);
  document.addEventListener("visibilitychange", check);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", check);
  };
};
// 伺服器先畫的日期可能是別天，所以留空格，瀏覽器接手後才填。
const BLANK_SIGN_DATE = "中華民國 　 年 　 月 　 日";
const SUBMISSION_KEY = "docgen:contract-submission";

function submissionIdFor(content: string): string {
  const saved = window.sessionStorage.getItem(SUBMISSION_KEY);
  if (saved) {
    try {
      const prior = JSON.parse(saved) as { content?: string; id?: string; createdAt?: number };
      if (prior.content === content && typeof prior.id === "string" && typeof prior.createdAt === "number" && Date.now() - prior.createdAt < 600_000 && Date.now() >= prior.createdAt) return prior.id;
    } catch { /* A damaged tab value gets a new id. */ }
  }
  const id = crypto.randomUUID();
  window.sessionStorage.setItem(SUBMISSION_KEY, JSON.stringify({ content, id, createdAt: Date.now() }));
  return id;
}

function NewInner({ locale, onRestart }: { locale: Locale; onRestart: () => void }) {
  const t = contractNewStrings[locale];
  const router = useRouter();
  const params = useSearchParams();
  const url = readFormUrl(params);
  const tplFallback = url.templateId ?? TEMPLATES[0].id;
  const fromMilestone = params.get("fromMilestone");
  const draftParam = params.get("draft");
  const draftTokenParam = params.get("t");
  const incompleteDraftLink = Boolean(draftParam) !== Boolean(draftTokenParam);

  const [tplId, setTplId] = useState<string>(tplFallback);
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
  const [alreadyCreated, setAlreadyCreated] = useState(false);
  // 建立完成頁要顯示送出的那一份，之後跨日也不變。
  const [submittedValues, setSubmittedValues] = useState<Values | null>(null);
  const [submittedSignature, setSubmittedSignature] = useState<string | null>(null);
  const [recipientUrl, setRecipientUrl] = useState<string | null>(null);
  const [signingToken, setSigningToken] = useState<string | null>(null);
  const [sourceDraft, setSourceDraft] = useState<{ id: string; token: string } | null>(null);
  const submitInFlight = useRef(false);

  // 目前範本以外的暫存資料；跟 tplId、values 合起來就是 FormState。
  const [stash, setStash] = useState<Omit<FormState, "templateId" | "values">>({ carried: false, link: "", entries: {} });
  const [source, setSource] = useState("");
  const [restored, setRestored] = useState(false);
  const [remembers, setRemembers] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [needsPrefill, setNeedsPrefill] = useState(false);
  const created = useRef(false);
  const prefillPending = useRef(false);
  // 等連結內容回來時使用者已經打的字，晚到的回應不可以蓋掉。
  const typedWhilePending = useRef<Record<string, Values>>({});

  const showForm = useCallback(({ templateId, values: nextValues, ...rest }: FormState) => {
    setTplId(templateId);
    setValues(nextValues);
    setStash(rest);
    setErrors({});
  }, [setTplId, setValues, setStash, setErrors]);

  // 伺服器沒有分頁儲存，所以瀏覽器接手後的第一次繪製才讀，兩邊的畫面才會一致。
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  if (inBrowser && !loaded) {
    const opened = openForm(readSavedForm(), url);
    setLoaded(true);
    showForm(opened.state);
    setStep(opened.step);
    setSource(opened.source);
    setRestored(opened.restored);
    setNeedsPrefill(opened.needsPrefill);
    // 還原的內容來自這個草稿連結：馬上附上識別碼，確認還沒回來就送出也算在草稿擁有者名下。
    if (draftParam && draftTokenParam && !opened.needsPrefill && hasLink(opened.state, url.link)) {
      setSourceDraft({ id: draftParam, token: draftTokenParam });
    }
  }

  // 只給預覽與風險檢查用；values 維持原樣，暫存才不會多存一個過期的簽約日。
  const now = useSyncExternalStore(subscribeNow, readNow, () => null);
  const shownValues = useMemo<Values>(
    () => (now ? withCurrentSignDate(tpl, values, now) : { ...values, sign_date: BLANK_SIGN_DATE }),
    [tpl, values, now],
  );

  const form = useMemo<FormState>(() => ({ templateId: tpl.id, values, ...stash }), [tpl.id, values, stash]);
  const latestForm = useRef(form);
  useEffect(() => {
    latestForm.current = form;
  }, [form]);

  useEffect(() => {
    if (!loaded || created.current) return;
    // 能不能記住要實際寫了才知道。
    setRemembers(saveForm({ state: form, step, source }));
  }, [loaded, form, step, source]);

  // 使用者動過之後，同一個網址重新整理就照存檔，不再重新帶入連結內容。
  const markEdited = (templateId: string, typed: Values) => {
    // 填了任何一項（含「我是乙方」）就不再只是帶過來的資料，換範本時要留著。
    if (Object.keys(typed).length > 0) {
      setStash((current) => (current.carried ? { ...current, carried: false } : current));
    }
    if (prefillPending.current) {
      typedWhilePending.current[templateId] = { ...typedWhilePending.current[templateId], ...typed };
    } else {
      setSource(url.source);
    }
  };

  const applyLinkPrefill = useCallback((templateId: string, linkValues: Values) => {
    const target = getTemplate(templateId) || TEMPLATES[0];
    showForm(applyPrefill(latestForm.current, target.id, linkValues, url.link, typedWhilePending.current[target.id]));
    prefillPending.current = false;
    setSource(url.source);
    setRestored(false);
    setPrefillFailed(false);
    setStep(2);
  }, [showForm, setSource, setRestored, setPrefillFailed, setStep, url.link, url.source]);

  const failLinkPrefill = useCallback((message: string) => {
    prefillPending.current = false;
    if (Object.keys(typedWhilePending.current).length > 0) setSource(url.source);
    setPrefillFailed(true);
    setPrefillBanner(message);
  }, [setSource, setPrefillFailed, setPrefillBanner, url.source]);

  // Prefill from a milestone (e.g., overdue → 催款通知書)
  useEffect(() => {
    if (!loaded || !fromMilestone || !needsPrefill) return;
    let cancelled = false;
    prefillPending.current = true;
    (async () => {
      try {
        const r = await fetch(`/api/milestones/${fromMilestone}/dunning-prefill`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        if (cancelled) return;
        if (created.current || submitInFlight.current) return;
        applyLinkPrefill(j.templateId || tplFallback, j.values || {});
        setPrefillBanner(t.milestonePrefill);
      } catch {
        if (cancelled) return;
        failLinkPrefill(t.milestoneError);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyLinkPrefill, failLinkPrefill, fromMilestone, loaded, needsPrefill, tplFallback, t.milestoneError, t.milestonePrefill]);

  useEffect(() => {
    if (!loaded || !draftParam || !draftTokenParam) return;
    let cancelled = false;
    prefillPending.current = needsPrefill;
    (async () => {
      try {
        const response = await fetch(
          `/api/contract-drafts/${encodeURIComponent(draftParam)}?t=${encodeURIComponent(draftTokenParam)}`,
        );
        if (cancelled) return;
        if (response.status === 410 || response.status === 404) {
          // 送出中或已建立時，「已使用」可能就是這次送出造成的，以送出的結果為準。
          if (created.current || submitInFlight.current) return;
          setSourceDraft(null);
          failLinkPrefill(response.status === 410 ? t.draftUsed : t.draftInvalid);
          return;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json() as { templateId: string; values: Values };
        if (cancelled || created.current || submitInFlight.current) return;
        // 重新整理：內容照存檔，草稿也確認仍可用。
        if (!needsPrefill) return;
        applyLinkPrefill(data.templateId, data.values || {});
        setSourceDraft({ id: draftParam, token: draftTokenParam });
        setPrefillBanner(t.draftPrefill);
      } catch {
        if (cancelled) return;
        // 連線失敗不代表草稿失效：還原的內容照舊附上識別碼，送出時由伺服器判斷。
        if (!needsPrefill && hasLink(latestForm.current, url.link)) return;
        failLinkPrefill(t.draftInvalid);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyLinkPrefill, draftParam, draftTokenParam, failLinkPrefill, loaded, needsPrefill, url.link, t.draftInvalid, t.draftPrefill, t.draftUsed]);

  // 建立完成後再按導覽列的「建立合約」是同一個網址，頁面不會重來，要自己換一份空白的。
  useEffect(() => {
    if (step !== 4) return;
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank" || link.getAttribute("href")?.startsWith("#")) return;
      const { origin, pathname, search } = window.location;
      if (link.origin === origin && link.pathname === pathname && link.search === search) onRestart();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [step, onRestart]);

  const chooseTemplate = (templateId: string) => {
    if (templateId === tpl.id) return;
    showForm(selectTemplate(form, templateId));
    markEdited(templateId, {});
  };

  const clearForm = () => {
    if (!window.confirm(t.clearConfirm)) return;
    clearSavedForm();
    window.sessionStorage.removeItem(SUBMISSION_KEY);
    typedWhilePending.current = {};
    showForm(newForm(tpl.id));
    // 清掉後連結內容也不在了，重新整理同一個連結可以再帶入一次。
    if (url.link) setSource("");
    setSourceDraft(null);
    setCreatorSignature("");
    setPrefillBanner(null);
    setPrefillFailed(false);
    setRestored(false);
    requestAnimationFrame(() => document.getElementById("contract-field-party_a_name")?.focus());
  };

  const setVal = (k: string, v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    markEdited(tpl.id, { [k]: v });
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
    const numberErrors = checkContractNumbers(tpl.id, values);
    // 依欄位順序放，焦點才會移到畫面上第一個有錯的欄位。
    tpl.fields.forEach((f) => {
      if (f.required && !String(values[f.id] || "").trim()) e[f.id] = t.fieldRequired;
      else if (numberErrors[f.id]) e[f.id] = numberErrorText(numberErrors[f.id], locale);
      else if (tpl.id === "loan" && f.id === "rate" && parseFloat(values.rate || "0") > 16) e.rate = t.rateLimit;
    });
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
    const sentValues = withCurrentSignDate(tpl, values, new Date());
    try {
      const submissionId = submissionIdFor(submissionContent({ templateId: tpl.id, values: sentValues, recipientName }));
      // Establish the signed anonymous-owner cookie before the first create request.
      const owner = await fetch("/api/billing/status", { signal: AbortSignal.timeout(10_000) });
      if (!owner.ok) throw new Error(t.submitFailed);
      const res = await fetch("/api/contracts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          templateId: tpl.id,
          values: sentValues,
          partyASignature: creatorSignature,
          recipientName,
          submissionId,
          ...(sourceDraft ? { draftId: sourceDraft.id, draftToken: sourceDraft.token } : {}),
        }),
      });
      const json = await res.json();
      if (res.status === 402 && json.quotaExceeded) {
        throw new Error(t.quotaExceeded);
      }
      if (!res.ok) throw new Error(locale === "en" ? englishSubmitError(json.error, res.status) : json.error || t.submitFailed);
      created.current = true;
      clearSavedForm();
      setSubmittedValues(json.alreadyCreated && json.values ? json.values : sentValues);
      setSubmittedSignature(json.senderSignatureUrl || creatorSignature);
      setContractId(json.id);
      setAlreadyCreated(json.alreadyCreated === true);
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
      setStep(4);
      return;
    }
    setStep((s) => Math.min(3, s + 1));
  };

  // 連結內容還在路上時先不給清空：清完它才到，看起來像沒清掉。
  const restoredNotice = restored && (!needsPrefill || prefillFailed) && (
    <div className="dg-notice dg-notice--info" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      <span role="status" style={{ flex: "1 1 220px", minWidth: 0 }}>{t.restored}</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={clearForm}>{t.clearForm}</button>
    </div>
  );

  const stepNames = [t.stepTemplate, t.stepDetails, t.stepSign, t.stepDone];

  return (
    <main className="page dg-newcontract-page" id="main-content">
      {step < 4 && (
        <header className="dg-newcontract-progress">
          <div className="dg-page-shell dg-newcontract-progress__inner">
            <h1 className="dg-page-title">{t.title}</h1>
            <Stepper steps={stepNames} current={step - 1} locale={locale} />
            <div className="dg-newcontract-draft-status" role="status">
              <Icon name="save" size={13} /> {remembers ? t.draftStatusTab : t.draftStatus}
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
                {restoredNotice}
                <BillingBanner locale={locale} />
                <AiContractBox
                  locale={locale}
                  onDraft={(draft) => {
                    if (!draft.templateId) return;
                    const draftTemplate = getTemplate(draft.templateId);
                    // 等 AI 回應時表單可能已經清空或改過，要用現在的內容，不是按下按鈕當時的。
                    showForm(applyPrefill(latestForm.current, draft.templateId, draft.values));
                    markEdited(draft.templateId, draft.values);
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
                  onSelect={chooseTemplate}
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
                {restoredNotice}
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
                <RiskCheckPanel templateId={tpl.id} values={shownValues} context={locale === "en" ? TEMPLATE_CATALOG_EN[tpl.id]?.name ?? tpl.name : tpl.name} headingLevel={3} locale={locale} />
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
                            onChange={() => {
                              setValues((current) => withCreatorParty(current, party));
                              markEdited(tpl.id, { creator_party: party });
                            }}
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
                disabled={submitting}
                onClick={() => (step === 1 ? router.push(pathForLocale(locale, "/")) : setStep((s) => s - 1))}
              >
                <Icon name="arrowLeft" size={14} />
                {step === 1 ? t.home : t.previous}
              </button>
              <div className="dg-newcontract-cta__primary">
                {step === 2 && Object.keys(errors).length > 0 && (
                  <span className="field-error">
                    <Icon name="alert" size={12} />
                    {Object.values(errors).every((error) => error === t.fieldRequired) ? t.requiredFields : t.fixFields}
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
                  {tpl.clauses(shownValues).length}{t.clauseCount}
                </span>
                <span className="chip chip-zinc">
                  <Icon name="scale" size={11} />
                  {[...new Set(tpl.clauses(shownValues).flatMap((c) => c.ref))].length}{t.lawCount}
                </span>
              </div>
            </div>
            <ContractPreview template={tpl} values={shownValues} sigA={signature.a} sigB={signature.b} locale={locale} />
          </div>
        </div>
      ) : (
        <ContractComplete
          locale={locale}
          template={tpl}
          values={submittedValues ?? shownValues}
          sigA={submittedSignature ?? creatorSignature}
          contractId={contractId}
          alreadyCreated={alreadyCreated}
          recipientUrl={recipientUrl}
          signingToken={signingToken}
          onHome={() => router.push(pathForLocale(locale, "/"))}
          onCreateAnother={() => { window.sessionStorage.removeItem(SUBMISSION_KEY); onRestart(); }}
        />
      )}
    </main>
  );
}

function NewContractSession({ locale }: { locale: Locale }) {
  const [round, restart] = useReducer((n: number) => n + 1, 0);
  // 網址參數一變就是另一份表單，重新照網址與暫存決定內容。
  return <NewInner key={`${round}?${useSearchParams()}`} locale={locale} onRestart={restart} />;
}

export default function NewContractPage() {
  const locale: Locale = (usePathname() ?? "").match(/^\/en(\/|$)/) ? "en" : DEFAULT_LOCALE;
  return (
    <>
      <TopNav />
      <Suspense fallback={<div style={{ padding: 40 }}>{contractNewStrings[locale].loading}</div>}>
        <NewContractSession locale={locale} />
      </Suspense>
    </>
  );
}
