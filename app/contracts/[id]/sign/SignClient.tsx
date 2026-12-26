"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ContractPreview } from "@/components/ContractPreview";
import { Icon } from "@/components/Icon";
import { SignaturePad } from "@/components/SignaturePad";
import { SignTopBar } from "@/components/SignTopBar";
import { Stepper } from "@/components/Stepper";
import { isValidEmail } from "@/lib/email";
import type { SignFetchData } from "@/lib/sign-fetch";
import { byParty, creatorPartyOf } from "@/lib/contract-party";
import { contractTitle, getTemplate, TEMPLATES } from "@/lib/templates";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { contractSignStrings, englishSignError } from "@/lib/i18n/pages/contract-sign";
import { checkSignStatus, signNotice, submitSignature, type SignOutcome } from "@/lib/sign-submit";

type SignFetchError = { error: string; status: 404 | 400 };

type SignClientProps = {
  id: string;
  token: string;
  initial: SignFetchData | SignFetchError;
};

function SignPanelHeading({ mobile = false, locale = DEFAULT_LOCALE }: { mobile?: boolean; locale?: Locale }) {
  const t = contractSignStrings[locale];
  const description = mobile
    ? t.mobileDescription
    : t.desktopDescription;

  return (
    <div className="dg-sign-panel-heading">
      {mobile ? (
        <p className="dg-sign-panel-title">{t.heading}</p>
      ) : (
        <h1 className="dg-sign-panel-title">{t.heading}</h1>
      )}
      <p className="dg-sign-panel-description">{description}</p>
    </div>
  );
}

function SenderSummary({ sender, title, locale = DEFAULT_LOCALE }: { sender: string; title: string; locale?: Locale }) {
  const t = contractSignStrings[locale];
  return (
    <div className="dg-sign-summary">
      <div className="dg-sign-sender">
        <div className="dg-sign-avatar" aria-hidden="true">
          {sender.charAt(0)}
        </div>
        <div className="dg-sign-eyebrow">{locale === "en" ? `${t.senderBefore}${sender}${t.senderAfter}` : <>由 {sender} 寄送</>}</div>
        <span className="chip chip-warn dg-sign-status-chip">
          <Icon name="clock" size={12} />
          {t.pending}
        </span>
      </div>
      <div className="dg-sign-contract-title">{title}</div>
    </div>
  );
}

function LegalNotice({ locale = DEFAULT_LOCALE }: { locale?: Locale }) {
  const t = contractSignStrings[locale];
  return (
    <div className="dg-sign-legal-note">
      <Icon name="shield" size={15} />
      <span>
        {locale === "en" ? t.legalNotice : <>簽署即代表你已詳閱本合約全部條款並同意接受拘束。系統將自動留存你的 IP 位址、簽署時間戳記及簽名圖檔雜湊值，依《電子簽章法》第
        4、9 條，與紙本簽署具同等效力。</>}
      </span>
    </div>
  );
}

function SignInner({
  id,
  token,
  initial,
  readProgress,
  onReadProgress,
  locale,
}: {
  id: string;
  token: string;
  initial: SignFetchData | SignFetchError;
  readProgress: number;
  onReadProgress: (progress: number) => void;
  locale: Locale;
}) {
  const t = contractSignStrings[locale];
  const signSteps = [t.stepRead, t.stepDetails, t.stepSign];
  const router = useRouter();
  const signatureRef = useRef<HTMLDivElement>(null);
  const documentRef = useRef<HTMLElement>(null);
  const documentBodyRef = useRef<HTMLDivElement>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

  const [data] = useState<SignFetchData | SignFetchError>(initial);
  const initialData = "error" in initial ? null : initial;
  // 建立者是乙方時，來簽署的人是甲方。
  const creator = creatorPartyOf(initialData?.values);
  const [signerSignature, setSignerSignature] = useState("");
  const [name, setName] = useState(
    creator === "b"
      ? initialData?.recipientName || initialData?.values.party_a_name || ""
      : initialData?.recipientName ?? "",
  );
  const [email, setEmail] = useState(initialData?.recipientEmail ?? "");
  const [busy, setBusy] = useState<"submit" | "recheck" | null>(null);
  const [signed, setSigned] = useState(initialData?.fullySigned === true);
  const [signedAt, setSignedAt] = useState<string | null>(initialData?.recipientSignedAt ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [canRecheck, setCanRecheck] = useState(false);
  const [documentExpanded, setDocumentExpanded] = useState(false);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [pdfDownloadError, setPdfDownloadError] = useState<string | null>(null);

  // 剛從簽署切到完成畫面時，把焦點帶到標題；一打開就是完成狀態時不搶焦點。
  const openedSigned = initialData?.fullySigned === true;
  useEffect(() => {
    const heading = successHeadingRef.current;
    if (!signed || openedSigned || !heading) return;
    heading.tabIndex = -1;
    heading.focus();
  }, [signed, openedSigned]);

  // 手機的送出按鈕固定在畫面底部，說明可能在畫面外，出現時捲到看得到的位置。
  useEffect(() => {
    const notice = noticeRef.current;
    if (!err || err === t.signMissing || !notice) return;
    notice.scrollIntoView({ block: "center" });
    // 按下的按鈕在等待時不能按，焦點會掉；接回說明，鍵盤才能從這裡繼續。
    if (document.activeElement === document.body) notice.focus({ preventScroll: true });
  }, [err, t.signMissing]);

  useEffect(() => {
    if (signed) {
      onReadProgress(1);
      return;
    }

    const documentElement = documentRef.current;
    const documentBody = documentBodyRef.current;
    if ("error" in data || !documentElement || !documentBody) return;

    const mobileQuery = window.matchMedia("(max-width: 959px)");
    let animationFrame = 0;
    let lastProgress = -1;

    const updateProgress = () => {
      animationFrame = 0;
      const useInternalScroll = mobileQuery.matches && !documentExpanded;
      const documentBottom = documentElement.getBoundingClientRect().bottom + window.scrollY;
      const scrollRange = useInternalScroll
        ? documentBody.scrollHeight - documentBody.clientHeight
        : documentBottom - window.innerHeight;
      const scrollPosition = useInternalScroll ? documentBody.scrollTop : window.scrollY;
      const nextProgress = scrollRange <= 0
        ? 1
        : Math.min(1, Math.max(0, scrollPosition / scrollRange));

      if (Math.abs(nextProgress - lastProgress) >= 0.001) {
        lastProgress = nextProgress;
        onReadProgress(nextProgress);
      }
    };

    const scheduleUpdate = () => {
      if (!animationFrame) animationFrame = window.requestAnimationFrame(updateProgress);
    };

    updateProgress();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    documentBody.addEventListener("scroll", scheduleUpdate, { passive: true });

    return () => {
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      documentBody.removeEventListener("scroll", scheduleUpdate);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [data, documentExpanded, onReadProgress, signed]);

  if ("error" in data) {
    if (data.status === 400 && data.error === "missing token") {
      return (
        <main className="dg-sign-state-page" lang={locale === "en" ? "en" : undefined}>
          <div className="card dg-sign-message dg-sign-message-error" role="alert">
            <h1>{t.errorHeading}</h1>
            {t.missingToken}
          </div>
        </main>
      );
    }

    return (
      <main className="dg-sign-state-page" lang={locale === "en" ? "en" : undefined}>
        <div className="card dg-sign-message dg-sign-message-error" role="alert">
          <h1>{t.errorHeading}</h1>
          {t.loadFailed}{data.error === "invalid token or contract" ? t.invalidLink : locale === "en" ? englishSignError(data.error, data.status) : data.error}
          <span>{t.checkLink}</span>
        </div>
      </main>
    );
  }

  const tpl = getTemplate(data.templateId) || TEMPLATES[0];
  const signature = byParty(creator, data.senderSignatureUrl || "", signerSignature);
  const senderDisplayName = creator === "b"
    ? data.values?.party_b_name || "—"
    : data.senderName || data.values?.party_a_name || "—";
  const title = contractTitle(data.templateId, data.values);
  const clauseCount = tpl.clauses(data.values).length;
  const lawCount = new Set(tpl.clauses(data.values).flatMap((c) => c.ref)).size;
  const hasRecipientEmail = Boolean(data.recipientEmail);
  const nameInvalid = Boolean(err && (err.includes("姓名") || err.includes("公司")));
  const emailInvalid = Boolean(err && /電子郵件|email address/i.test(err));
  const formStep = signerSignature
    ? 2
    : name.trim() && (hasRecipientEmail || isValidEmail(email))
      ? 1
      : 0;
  const readDone = readProgress >= 0.9;
  const currentStep = readDone ? Math.max(formStep, 1) : formStep;

  async function submit() {
    if (!signerSignature) {
      setErr(t.signMissing);
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      signatureRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
      return;
    }

    const recipientEmail = email.trim();
    if ((!hasRecipientEmail || recipientEmail) && !isValidEmail(recipientEmail)) {
      setErr(t.emailInvalid);
      return;
    }

    await settle("submit", () => submitSignature({
      id,
      token,
      signature: signerSignature,
      recipientName: name || undefined,
      recipientEmail: recipientEmail || undefined,
    }), recipientEmail);
  }

  function recheck() {
    return settle("recheck", () => checkSignStatus({ id, token }), email.trim());
  }

  // 送出與重新確認共用：同一時間只跑一個，結束後不是切到完成畫面，就是留下說明。
  async function settle(action: "submit" | "recheck", run: () => Promise<SignOutcome>, usedEmail: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(action);
    setErr(null);
    try {
      const outcome = await run();
      const notice = signNotice(outcome, locale);
      if (outcome.kind === "signed") {
        setSignedAt(outcome.signedAt);
        setEmail(outcome.recipientEmail === undefined ? usedEmail : outcome.recipientEmail ?? "");
        setSigned(true);
      }
      setErr(notice?.text ?? null);
      setCanRecheck(notice?.canRecheck ?? false);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  async function downloadPdf() {
    setPdfDownloading(true);
    setPdfDownloadError(null);
    try {
      const response = await fetch(`/api/contracts/${id}/pdf?token=${encodeURIComponent(token)}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `docgen-${id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    } catch {
      setPdfDownloadError(t.pdfFailed);
    } finally {
      setPdfDownloading(false);
    }
  }

  if (signed) {
    const signedAtDisplay = signedAt
      ? new Date(signedAt)
          .toLocaleString(locale === "en" ? "en-US" : "zh-TW", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
          .replaceAll("/", "-")
      : "—";
    const deliveryEmail = email.trim() || data.recipientEmail;

    return (
      <main className="dg-sign-success-page" lang={locale === "en" ? "en" : undefined}>
        <div className="card fade-in dg-sign-success-card">
          <div className="dg-sign-success-icon" aria-hidden="true">
            <span>{t.successStampFirst}<br />{t.successStampSecond}</span>
          </div>
          <h1 ref={successHeadingRef}>{t.successHeading}</h1>
          <p className="dg-sign-success-copy">
            {t.successCopy}
          </p>
          {deliveryEmail && <p className="dg-sign-success-email">{t.sentTo}{deliveryEmail}</p>}
          <div className="dg-sign-success-actions">
            <div>
              <button
                type="button"
                className="btn btn-stamp btn-lg"
                disabled={pdfDownloading}
                onClick={downloadPdf}
              >
                <Icon name="download" size={14} />
                {pdfDownloading ? t.generatingPdf : t.downloadPdf}
              </button>
              <div className="dg-sign-success-hint">{t.pdfHint}</div>
            </div>
            <a
              className="btn btn-ghost"
              href={`/api/contracts/${id}/pdf?token=${encodeURIComponent(token)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t.openBrowser}
            </a>
            <button className="btn btn-ghost" onClick={() => router.push("/")}>{t.home}</button>
          </div>
          {pdfDownloadError && (
            <p className="field-error dg-sign-success-download-error" role="alert">
              {pdfDownloadError}
            </p>
          )}
          <div className="dg-sign-success-meta">
            <div>{t.contractNumber}{id}</div>
            <div>{t.signedAt}{signedAtDisplay}</div>
          </div>
        </div>
      </main>
    );
  }

  const signatureButtonLabel = busy === "submit" ? t.signing : t.signNow;
  const signatureSubmitNote = signerSignature
    ? t.irrevocable
    : t.signFirst;
  const documentLabel = tpl.id === "custom"
    ? `${t.fullContract}${Math.max(1, Math.round((data.values.body?.length ?? 0) / 400))}${t.readingMinutes}`
    : `${t.preview}${clauseCount}${t.clauseCount}${lawCount}${t.lawCount}`;

  return (
    <div className="page dg-sign-page" lang={locale === "en" ? "en" : undefined}>
      <main className="dg-sign-main">
        <section className="card dg-sign-mobile-sender-card">
          <SignPanelHeading mobile locale={locale} />
          <SenderSummary sender={senderDisplayName} title={title} locale={locale} />
          <div className="dg-sign-mobile-stepper">
            <Stepper steps={signSteps} current={currentStep} locale={locale} />
          </div>
        </section>

        <div className="dg-sign-layout">
          <section ref={documentRef} className="card dg-sign-document-card" aria-label={t.previewAria}>
            <header className="dg-sign-document-header">
              <div className="dg-sign-document-label">
                <Icon name="fileText" size={13} />
                {documentLabel}
              </div>
              <div className="dg-sign-document-actions">
                <a
                  className="btn btn-ghost btn-sm"
                  href={`/api/contracts/${id}/pdf?token=${encodeURIComponent(token)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon name="download" size={13} />{t.draftPdf}
                </a>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm dg-sign-document-toggle"
                  aria-expanded={documentExpanded}
                  onClick={() => setDocumentExpanded((value) => !value)}
                >
                  {documentExpanded ? t.collapse : t.expand}
                </button>
              </div>
            </header>
            <div ref={documentBodyRef} className={`dg-sign-document-body ${documentExpanded ? "dg-sign-document-body-expanded" : ""}`} lang={locale === "en" ? "zh-Hant" : undefined}>
              <ContractPreview
                template={tpl}
                values={data.values}
                sigA={signature.a}
                sigB={signature.b}
                draft={!signed}
                stamp={false}
                scale={1}
              />
            </div>
          </section>

          <aside className="dg-sign-action-column">
            <section className="card dg-sign-action-card" aria-label={t.detailsAria}>
              <div className="dg-sign-desktop-summary">
                <SignPanelHeading locale={locale} />
                <SenderSummary sender={senderDisplayName} title={title} locale={locale} />
              </div>
              <div className="dg-sign-desktop-stepper">
                <Stepper steps={signSteps} current={currentStep} locale={locale} />
              </div>

              <div className="dg-sign-form-fields">
                <div className="field">
                  <label className="field-label" htmlFor="recipient-name">{t.nameLabel}</label>
                  <input
                    id="recipient-name"
                    className={`input ${nameInvalid ? "error" : ""}`}
                    autoComplete="name"
                    aria-invalid={nameInvalid}
                    placeholder={data.recipientName || t.namePlaceholder}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                  <div className="field-help">{creator === "b" ? t.nameHintPartyA : t.nameHint}</div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="recipient-email">
                    {t.emailLabel}
                    {!hasRecipientEmail && <span className="field-required">*</span>}
                  </label>
                  <input
                    id="recipient-email"
                    type="email"
                    className={`input ${emailInvalid ? "error" : ""}`}
                    autoComplete="email"
                    inputMode="email"
                    aria-invalid={emailInvalid}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                  <div className="field-help">{t.emailHint}</div>
                </div>
              </div>

              <div ref={signatureRef} className="dg-sign-signature-target">
                <SignaturePad
                  label={t.signatureLabel}
                  locale={locale}
                  value={signerSignature}
                  onChange={(value) => {
                    setSignerSignature(value);
                    if (value && err === t.signMissing) setErr(null);
                  }}
                  height={104}
                />
              </div>

              <LegalNotice locale={locale} />

              {err && (
                <div ref={noticeRef} tabIndex={-1} className="field-error dg-sign-error" role="alert">
                  <Icon name="alert" size={13} />
                  <span>{err}</span>
                </div>
              )}

              {canRecheck && (
                <button
                  type="button"
                  className="btn btn-ghost btn-lg"
                  style={{ width: "100%", marginTop: 12 }}
                  disabled={busy !== null}
                  onClick={recheck}
                >
                  {busy === "recheck" ? t.rechecking : t.recheck}
                </button>
              )}

              <div className="dg-sign-cta-section dg-sign-desktop-submit">
                <button
                  type="button"
                  className="btn btn-stamp btn-lg dg-sign-submit"
                  disabled={!signerSignature || busy !== null}
                  aria-disabled={!signerSignature || busy !== null}
                  onClick={submit}
                >
                  <Icon name="fileSig" size={15} />
                  {signatureButtonLabel}
                </button>
                <p className="dg-sign-after-note">
                  {signatureSubmitNote}
                </p>
              </div>
            </section>
          </aside>
        </div>
      </main>

      <div className="dg-sign-mobile-submit-bar">
        <div className="dg-sign-mobile-submit-inner">
          <p className={`dg-sign-mobile-status ${signerSignature ? "is-signed" : "is-pending"}`}>
            {signatureSubmitNote}
          </p>
          <button
            type="button"
            className="btn btn-stamp btn-lg dg-sign-submit"
            disabled={!signerSignature || busy !== null}
            aria-disabled={!signerSignature || busy !== null}
            onClick={submit}
          >
            <Icon name="fileSig" size={15} />
            {signatureButtonLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function EnglishSignTopBar({ progress }: { progress: number }) {
  const t = contractSignStrings.en;
  const normalizedProgress = Math.min(1, Math.max(0, progress));
  return (
    <nav className="nav dg-sign-topbar" aria-label={t.topbarTitle} lang="en">
      <div className="dg-sign-topbar-brand">
        <Link href="/" className="nav-logo" aria-label={t.topbarHome}>
          <span className="nav-logo-mark">契</span>
          <span>DocGen<span className="dg-sign-logo-suffix">TW</span></span>
        </Link>
        <span className="dg-sign-topbar-label">{t.topbarTitle}</span>
      </div>
      <span className="chip dg-sign-trust-chip"><Icon name="shield" size={12} />{t.topbarTrust}</span>
      <div className="dg-sign-reading-progress" role="progressbar" aria-label={t.readingProgress}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(normalizedProgress * 100)}>
        <span style={{ width: `${normalizedProgress * 100}%` }} />
      </div>
    </nav>
  );
}

export default function SignClient({ id, token, initial }: SignClientProps) {
  const locale: Locale = (usePathname() ?? "").match(/^\/en(\/|$)/) ? "en" : DEFAULT_LOCALE;
  const [readProgress, setReadProgress] = useState(0);
  const languageHref = `${locale === "en" ? "" : "/en"}/contracts/${encodeURIComponent(id)}/sign?token=${encodeURIComponent(token)}`;
  return (
    <>
      <>
      {locale === "en" ? <EnglishSignTopBar progress={readProgress} /> : <SignTopBar progress={readProgress} />}
      <aside data-sign-language-switch aria-label={locale === "en" ? "Language" : "語言"}>
        <a className="dg-sign-language-switch" style={{ display: "block", textAlign: "right", padding: "8px 24px" }} href={languageHref} lang={locale === "en" ? "zh-Hant" : "en"}>
          {locale === "en" ? "繁體中文" : "English"}
        </a>
        {locale === "en" && <p lang="en" style={{ margin: 0, padding: "0 24px 8px", fontSize: 12 }}>{contractSignStrings.en.governingLanguage}</p>}
      </aside>
      </>
      <SignInner
        id={id}
        token={token}
        initial={initial}
        readProgress={readProgress}
        onReadProgress={setReadProgress}
        locale={locale}
      />
    </>
  );
}
