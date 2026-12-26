"use client";
import { useCallback, useEffect, useState, use } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pathForLocale } from "@/lib/i18n/locale-shared";
import { contractDate, contractDetailStrings, localizeSignUrl } from "@/lib/i18n/pages/contract-detail";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { Icon } from "@/components/Icon";
import { MilestoneModal } from "@/components/MilestoneModal";
import { AttachToCaseModal } from "@/components/AttachToCaseModal";
import { RiskCheckPanel } from "@/components/RiskCheckPanel";
import { UIState } from "@/components/UIState";
import { byParty, creatorPartyOf } from "@/lib/contract-party";
import { contractTitle, getTemplate } from "@/lib/templates";
import { TEMPLATE_CATALOG_EN } from "@/lib/i18n/template-catalog-en";

type Milestone = {
  id: string;
  kind: string;
  title: string;
  amount: number | null;
  dueDate: string;
  status: string;
};
type Data = {
  contract: {
    id: string;
    templateId: string | null;
    values: Record<string, string>;
    signingStatus: string;
    senderName: string;
    recipientName: string | null;
    recipientEmail: string | null;
    senderSignedAt: string | null;
    recipientSignedAt: string | null;
    senderHashShort: string | null;
    recipientHashShort: string | null;
    createdAt: string;
  };
  milestones: Milestone[];
  case: { id: string; title: string; status: string } | null;
};
type InviteSuccess = {
  email: string;
  sentAt: string;
};

const STATUS_CHIP: Record<string, string> = {
  PENDING: "chip-warn", DONE: "chip-good", OVERDUE: "chip-bad", CANCELLED: "chip-zinc",
};
export default function ContractViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const locale: Locale = (usePathname() ?? "").match(/^\/en(\/|$)/) ? "en" : DEFAULT_LOCALE;
  const copy = contractDetailStrings[locale];
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showMs, setShowMs] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [signUrl, setSignUrl] = useState("");
  const [signUrlLoading, setSignUrlLoading] = useState(true);
  const [signUrlError, setSignUrlError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<InviteSuccess | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/contracts/${id}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const nextData = await r.json() as Data;
      setData(nextData);
      setInviteEmail((current) => current || nextData.contract.recipientEmail || "");
      setActionError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id]);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const loadSignUrl = useCallback(async () => {
    setSignUrlLoading(true);
    setSignUrlError(null);
    try {
      const response = await fetch(`/api/contracts/${id}/invite`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dryRun: true }),
      });
      const payload = await response.json().catch(() => null) as {
        signUrl?: string;
        error?: string;
      } | null;
      if (!response.ok || typeof payload?.signUrl !== "string" || !payload.signUrl.trim()) {
        throw new Error(payload?.error || `HTTP ${response.status}`);
      }
      setSignUrl(payload.signUrl);
    } catch (inviteLinkError) {
      setSignUrlError(`${copy.signUrlFailed}${(inviteLinkError as Error).message}`);
    } finally {
      setSignUrlLoading(false);
    }
  }, [id, copy]);

  useEffect(() => {
    const timer = setTimeout(() => void loadSignUrl(), 0);
    return () => clearTimeout(timer);
  }, [loadSignUrl]);

  async function copySignUrl() {
    setCopyStatus(null);
    if (!signUrl) {
      setCopyStatus(copy.copyMissing);
      return;
    }
    try {
      await navigator.clipboard.writeText(displayedSignUrl);
      setCopyStatus(copy.copied);
    } catch {
      setCopyStatus(copy.copyFailed);
    }
  }

  async function sendInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviteBusy(true);
    setInviteError(null);
    setInviteSuccess(null);
    try {
      const response = await fetch(`/api/contracts/${id}/invite`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: inviteEmail }),
      });
      const payload = await response.json().catch(() => null) as {
        signUrl?: string;
        sentTo?: string;
        sentAt?: string;
        error?: string;
      } | null;
      if (!response.ok || !payload?.sentTo || !payload.sentAt) {
        throw new Error(payload?.error || `HTTP ${response.status}`);
      }
      if (typeof payload.signUrl === "string" && payload.signUrl.trim()) setSignUrl(payload.signUrl);
      setInviteSuccess({ email: payload.sentTo, sentAt: payload.sentAt });
      setData((current) => current
        ? {
            ...current,
            contract: {
              ...current.contract,
              recipientEmail: current.contract.recipientEmail || payload.sentTo || null,
            },
          }
        : current);
    } catch (sendError) {
      setInviteError((sendError as Error).message);
    } finally {
      setInviteBusy(false);
    }
  }

  async function setStatus(mid: string, status: string) {
    setBusy(true);
    setActionError(null);
    try {
      const response = await fetch(`/api/milestones/${mid}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await load();
    } catch (e) {
      setActionError(`${copy.milestoneUpdateFailed}${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const displayedSignUrl = localizeSignUrl(locale, signUrl, typeof window === "undefined" ? "" : window.location.origin);
  // The signing link carries the token the PDF route needs, already URL-encoded.
  const pdfToken = signUrl.split("?token=")[1] ?? "";
  const tpl = data?.contract.templateId ? getTemplate(data.contract.templateId) : null;
  const creator = creatorPartyOf(data?.contract.values);
  const partyNames = data && (creator === "b"
    ? { a: data.contract.values.party_a_name || data.contract.recipientName || "—", b: data.contract.values.party_b_name }
    : { a: data.contract.senderName, b: data.contract.recipientName });
  const signingStatus = data && ((creator === "b" && copy.signingStatusCreatorB[data.contract.signingStatus as keyof typeof copy.signingStatusCreatorB]) ||
    copy.signingStatus[data.contract.signingStatus as keyof typeof copy.signingStatus] || data.contract.signingStatus);
  const signatures = data && byParty(
    creator,
    { signedAt: data.contract.senderSignedAt, hash: data.contract.senderHashShort },
    { signedAt: data.contract.recipientSignedAt, hash: data.contract.recipientHashShort },
  );
  const originalTitle = data ? contractTitle(data.contract.templateId || "", data.contract.values) : copy.detailTitle;
  const title = data && locale === "en" && data.contract.templateId &&
    !(data.contract.templateId === "custom" && data.contract.values.title?.trim())
    ? TEMPLATE_CATALOG_EN[data.contract.templateId]?.name ?? originalTitle
    : originalTitle;

  return (
    <>
      <TopNav />
      <main className="page paper-bg dg-contract-detail-page">
        <header className="dg-page-shell dg-contract-detail-header">
          <Link href={pathForLocale(locale, "/cases")} className="dg-link dg-contract-detail-back">
            <Icon name="arrowLeft" size={12} /> {copy.backCases}
          </Link>
          <div className="dg-page-header dg-contract-detail-heading-row">
            <div className="dg-contract-detail-title-wrap">
              <h1 className="dg-page-title dg-contract-detail-title">{title}</h1>
              {data && <span className="chip chip-zinc">{signingStatus}</span>}
            </div>
            {data && <div className="dg-actions dg-contract-detail-actions">
              <button className="btn btn-soft" onClick={() => setShowMs(true)}>
                <Icon name="plus" size={13} />{copy.addMilestone}
              </button>
              <button className="btn btn-soft" onClick={() => setShowAttach(true)}>
                <Icon name="folder" size={13} />
                {data.case ? `${copy.casePrefix}${data.case.title}` : copy.assignCase}
              </button>
              <Link href={pathForLocale(locale, `/contracts/${data.contract.id}/versions`)} className="btn btn-soft">
                <Icon name="hash" size={13} />{copy.versions}
              </Link>
            </div>}
          </div>
          {data && <div className="dg-contract-detail-metadata">
            <span>{copy.partyA}{partyNames?.a}</span>
            <span>{copy.partyB}{partyNames?.b || "—"}</span>
            <span>{copy.created}<time dateTime={data.contract.createdAt}>{contractDate(data.contract.createdAt, locale)}</time></span>
            <span>{locale === "en" ? "ID: " : "ID："}{data.contract.id}</span>
          </div>}
        </header>

        {locale === "en" && <p className="dg-page-shell dg-text-secondary">{copy.governingLanguage}</p>}
        <div className="dg-page-shell dg-contract-detail-content" aria-busy={loading}>
          {loading && !data && <UIState status="loading" title={copy.loadingContract} description={copy.loadingContractHelp} />}
          {error && !data && (
            <UIState status="error" title={copy.contractError} description={`${copy.readFailed}${error}`} actions={<button className="btn btn-primary" onClick={load}>{copy.reload}</button>} />
          )}
          {error && data && (
            <div className="dg-notice dg-notice--error dg-contract-detail-notice" role="alert">
              <span>{copy.reloadFailed}{error}{copy.showingOld}</span>
              <button className="btn btn-ghost btn-sm" onClick={load}>{copy.reloadShort}</button>
            </div>
          )}

          {data && <>
        <section className="dg-contract-detail-section" aria-labelledby="signature-summary-title">
          <h2 id="signature-summary-title" className="dg-section-title">{copy.signatureSummary}</h2>
          <div className="dg-fields-2col dg-signature-summary-grid">
            <article className="card dg-card-body dg-signature-summary-card">
              <h3 className="dg-subsection-title dg-signature-summary-card__title">
                <Icon name="pen" size={14} />{copy.partyASignature}
              </h3>
              {signatures?.a.signedAt ? (
                <div className="dg-signature-summary-card__meta">
                  {contractDate(signatures.a.signedAt, locale, true)}
                  <span>{copy.signatureHash}{signatures.a.hash}</span>
                </div>
              ) : (
                <p className="dg-text-secondary">{copy.unsigned}</p>
              )}
            </article>
            <article className="card dg-card-body dg-signature-summary-card">
              <h3 className="dg-subsection-title dg-signature-summary-card__title">
                <Icon name="pen" size={14} />{copy.partyBSignature}
              </h3>
              {signatures?.b.signedAt ? (
                <div className="dg-signature-summary-card__meta">
                  {contractDate(signatures.b.signedAt, locale, true)}
                  <span>{copy.signatureHash}{signatures.b.hash}</span>
                </div>
              ) : (
                <p className="dg-text-secondary">{copy.unsigned}</p>
              )}
            </article>
          </div>
          {data.contract.signingStatus === "AWAITING_RECIPIENT" && tpl?.singleParty && (
            <>
              <p className="dg-text-secondary">{copy.singlePartyNote}</p>
              {signUrlError ? (
                <div className="dg-notice dg-notice--error dg-contract-detail-notice" role="alert">
                  <span>{copy.pdfUnavailable}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={loadSignUrl}>{copy.reloadShort}</button>
                </div>
              ) : (
                <div className="dg-actions">
                  {pdfToken ? (
                    <a className="btn btn-primary" href={`/api/contracts/${id}/pdf?token=${pdfToken}`} target="_blank" rel="noopener noreferrer">
                      <Icon name="download" size={14} />{copy.downloadPdf}
                    </a>
                  ) : (
                    <button type="button" className="btn btn-primary" disabled>
                      <Icon name="download" size={14} />{copy.loading}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {data.contract.signingStatus === "AWAITING_RECIPIENT" && !tpl?.singleParty && (
            <article className="card dg-card-body dg-invite-card" aria-labelledby="invite-signature-title">
              <div className="dg-invite-card__header">
                <h3 id="invite-signature-title" className="dg-subsection-title dg-invite-card__title">
                  <Icon name="mail" size={14} />{copy.inviteTitle}
                </h3>
                <p className="dg-text-secondary">{copy.inviteHelp}</p>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="recipient-sign-url">{copy.signLink}</label>
                <div className="dg-invite-field-row">
                  <input
                    id="recipient-sign-url"
                    className="input dg-invite-url"
                    value={signUrlLoading ? copy.loading : displayedSignUrl}
                    readOnly
                    aria-describedby={copyStatus ? "recipient-sign-url-status" : undefined}
                  />
                  <button
                    type="button"
                    className="btn btn-soft"
                    onClick={copySignUrl}
                    disabled={signUrlLoading || !signUrl}
                  >
                    {copy.copyLink}
                  </button>
                </div>
                {copyStatus && (
                  <p id="recipient-sign-url-status" className="field-help" role="status" aria-live="polite">
                    {copyStatus}
                  </p>
                )}
              </div>

              <form className="dg-invite-form" onSubmit={sendInvite}>
                <div className="field">
                  <label className="field-label" htmlFor="invite-recipient-email">Email</label>
                  <div className="dg-invite-field-row">
                    <input
                      id="invite-recipient-email"
                      className="input"
                      type="email"
                      value={inviteEmail}
                      onChange={(event) => setInviteEmail(event.target.value)}
                      placeholder="name@example.com"
                      required
                      disabled={inviteBusy}
                      aria-describedby="invite-recipient-email-help"
                    />
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={inviteBusy}
                      aria-busy={inviteBusy || undefined}
                    >
                      {inviteBusy ? copy.sending : copy.sendInvite}
                    </button>
                  </div>
                  <p id="invite-recipient-email-help" className="field-help">
                    {copy.inviteEmailHelp}
                  </p>
                </div>
              </form>

              {signUrlError && (
                <div className="dg-notice dg-notice--error" role="alert">
                  {signUrlError}
                </div>
              )}
              {inviteError && (
                <div className="dg-notice dg-notice--error" role="alert">
                  {inviteError}
                </div>
              )}
              {inviteSuccess && (
                <div className="dg-notice dg-notice--success" role="status" aria-live="polite">
                  {copy.sentTo}{inviteSuccess.email} · {contractDate(inviteSuccess.sentAt, locale, true)}
                </div>
              )}
            </article>
          )}
        </section>

        <section className="dg-contract-detail-section" aria-labelledby="milestones-title">
          <div className="dg-contract-detail-section__heading">
            <h2 id="milestones-title" className="dg-section-title">{copy.milestones}</h2>
            <span className="chip chip-zinc">{data.milestones.length}{data.milestones.length === 1 ? copy.itemSingular : copy.itemCount}</span>
          </div>
          {actionError && (
            <div className="dg-notice dg-notice--error dg-contract-detail-notice" role="alert">
              <span>{actionError}{copy.statusNotDone}</span>
              <button className="btn btn-ghost btn-sm" onClick={load}>{copy.reloadStatus}</button>
            </div>
          )}
          {data.milestones.length === 0 ? (
            <div className="card dg-card-body dg-text-secondary">
              {copy.noMilestones}
              {tpl?.id === "freelance" && copy.freelanceHint}
            </div>
          ) : (
            <div className="dg-milestone-list">
              {data.milestones.map((m) => {
                const due = new Date(m.dueDate);
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const diff = Math.round((due.getTime() - today.getTime()) / 86400000);
                return (
                  <article key={m.id} className="card dg-card-compact dg-milestone-card">
                    <div className="dg-milestone-card__content">
                      <div className="dg-milestone-card__title-row">
                        <span className="chip chip-zinc">{copy.milestoneKind[m.kind as keyof typeof copy.milestoneKind] || m.kind}</span>
                        <h3 className="dg-subsection-title dg-milestone-card__title">{m.title}</h3>
                      </div>
                      {m.amount != null && (
                        <span className="dg-text-secondary">NT$ {m.amount.toLocaleString()}</span>
                      )}
                    </div>
                    <div className="dg-milestone-card__actions">
                      <span className="dg-milestone-card__date">
                        <time dateTime={m.dueDate}>{contractDate(m.dueDate, locale)}</time>
                        <span className={diff < 0 && m.status !== "DONE" ? "dg-milestone-card__overdue" : ""}>
                          ({m.status === "DONE" ? copy.done : diff < 0 ? `${copy.overdueBefore}${-diff}${copy.days}` : `${copy.remainingBefore}${diff}${copy.days}`})
                        </span>
                      </span>
                      <span className={`chip ${STATUS_CHIP[m.status] || "chip-zinc"}`}>
                        {copy.milestoneStatus[m.status as keyof typeof copy.milestoneStatus] || m.status}
                      </span>
                      {(m.status === "OVERDUE" || diff < 0) && m.status !== "DONE" && m.kind === "PAYMENT" && (
                        <Link href={pathForLocale(locale, `/contracts/new?fromMilestone=${m.id}`)} className="btn btn-soft btn-sm" title={copy.reminderTitle}>
                          <Icon name="mail" size={11} />{copy.reminder}
                        </Link>
                      )}
                      {m.status !== "DONE" && (
                        <button className="btn btn-soft btn-sm" onClick={() => setStatus(m.id, "DONE")} disabled={busy} aria-busy={busy || undefined}>
                          <Icon name="check" size={11} />{busy ? copy.updating : copy.complete}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {tpl && (
          <section className="dg-contract-detail-section" aria-labelledby="risk-check-title">
            <h2 id="risk-check-title" className="dg-section-title">{copy.risk}</h2>
            <RiskCheckPanel
              locale={locale}
              templateId={tpl.id}
              values={data.contract.values}
              context={locale === "en" ? TEMPLATE_CATALOG_EN[tpl.id]?.name ?? tpl.name : contractTitle(tpl.id, data.contract.values)}
              headingLevel={3}
            />
          </section>
        )}

          </>}
        </div>

        <Footer locale={locale} />

        {showMs && data && (
          <MilestoneModal
            locale={locale}
            contractId={data.contract.id}
            onClose={() => setShowMs(false)}
            onDone={() => {
              setShowMs(false);
              load();
            }}
          />
        )}
        {showAttach && data && (
          <AttachToCaseModal
            locale={locale}
            contractId={data.contract.id}
            currentCaseId={data.case?.id ?? null}
            onClose={() => setShowAttach(false)}
            onDone={() => {
              setShowAttach(false);
              load();
            }}
          />
        )}
      </main>
    </>
  );
}
