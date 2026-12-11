"use client";

import { useState } from "react";
import Link from "next/link";
import { AttachToCaseModal } from "./AttachToCaseModal";
import { ContractPreview } from "./ContractPreview";
import { Icon } from "./Icon";
import { LegalDisclaimer } from "./LegalDisclaimer";
import type { Template, Values } from "@/lib/templates";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pathForLocale } from "@/lib/i18n/locale-shared";
import { contractNewStrings } from "@/lib/i18n/pages/contract-new";

type CopyState = "idle" | "success" | "error";

export function ContractComplete({
  template,
  values,
  sigA,
  sigB,
  signedA,
  signedB,
  contractId,
  recipientUrl,
  signingToken,
  onHome,
  locale = DEFAULT_LOCALE,
}: {
  template: Template;
  values: Values;
  sigA: string;
  sigB: string;
  signedA: string;
  signedB: string;
  contractId: string | null;
  recipientUrl: string | null;
  signingToken: string | null;
  onHome: () => void;
  locale?: Locale;
}) {
  const t = contractNewStrings[locale];
  const [showAttach, setShowAttach] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const pdfUrl = contractId && signingToken
    ? `/api/contracts/${contractId}/pdf?token=${signingToken}`
    : null;

  async function copyRecipientUrl() {
    if (!recipientUrl) return;
    try {
      await navigator.clipboard.writeText(recipientUrl);
      setCopyState("success");
    } catch {
      setCopyState("error");
    }
  }

  return (
    <div className="dg-page-shell dg-complete-grid">
      <aside className="dg-complete-summary">
        <div className="dg-complete-icon" aria-hidden="true">
          <Icon name="checkCircle" size={26} />
        </div>
        <header className="dg-complete-header">
          <h1 className="dg-page-title">{t.completeTitle}</h1>
          <p className="dg-text-secondary">
            {contractId ? `${t.completeNumber}${contractId}${locale === "en" ? "." : "。"}` : t.completeRequest}
            {recipientUrl
              ? t.completeRecipient
              : t.completeNoRecipient}
          </p>
        </header>

        <section className="card dg-card-compact dg-complete-evidence" aria-labelledby="complete-evidence-title">
          <h2 className="dg-complete-card-title" id="complete-evidence-title">
            <Icon name="hash" size={12} />{t.completeEvidence}
          </h2>
          <p className="dg-helper">
            {t.completeEvidenceHelp}
          </p>
          <div className="dg-complete-evidence__values">
            <div>{t.completePartyA}{signedA || "—"}</div>
            <div>{t.completePartyB}{signedB || "—"}</div>
          </div>
        </section>

        {recipientUrl ? (
          <section className="card dg-card-compact dg-complete-share" aria-labelledby="complete-share-title">
            <h2 className="dg-complete-card-title" id="complete-share-title">{t.completeRecipientLink}</h2>
            <code>{recipientUrl}</code>
          </section>
        ) : (
          <div className="dg-notice dg-notice--warning" role="status">
            {t.completeNoLink}
          </div>
        )}

        <div className="dg-complete-actions" role="group" aria-label={t.completeActions}>
          {pdfUrl ? (
            <a className="btn btn-stamp btn-lg" href={pdfUrl} target="_blank" rel="noopener noreferrer">
              <Icon name="download" size={14} />{t.completeDownload}
            </a>
          ) : (
            <button className="btn btn-stamp btn-lg" type="button" disabled>
              <Icon name="download" size={14} />{t.completeDownload}
            </button>
          )}
          {!pdfUrl && <p className="field-help">{t.completeNoPdf}</p>}

          <button className="btn btn-ghost" type="button" onClick={copyRecipientUrl} disabled={!recipientUrl}>
            <Icon name="copy" size={14} />{t.completeCopy}
          </button>
          {copyState === "success" && (
            <p className="dg-notice dg-notice--success dg-complete-copy-state" role="status" aria-live="polite">
              {t.completeCopied}
            </p>
          )}
          {copyState === "error" && (
            <p className="dg-notice dg-notice--error dg-complete-copy-state" role="alert">
              {t.completeCopyError}
            </p>
          )}

          {contractId && (
            <Link href={pathForLocale(locale, `/contracts/${contractId}`)} className="btn btn-soft">
              <Icon name="folder" size={14} />{t.completeOpen}
            </Link>
          )}
          {contractId && (
            <button className="btn btn-soft" type="button" onClick={() => setShowAttach(true)}>
              <Icon name="folder" size={14} />{t.completeAttach}
            </button>
          )}
          <button className="btn btn-soft" type="button" onClick={onHome}>
            <Icon name="home" size={14} />{t.home}
          </button>
        </div>
        <LegalDisclaimer compact locale={locale} />
      </aside>

      {showAttach && contractId && (
        <AttachToCaseModal
          contractId={contractId}
          currentCaseId={null}
          onClose={() => setShowAttach(false)}
          onDone={() => setShowAttach(false)}
        />
      )}

      <section className="dg-complete-preview" aria-label={t.completePreview}>
        <ContractPreview
          locale={locale}
          template={template}
          values={values}
          sigA={sigA}
          sigB={sigB}
          scale={0.92}
        />
      </section>
    </div>
  );
}
