"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { Icon } from "@/components/Icon";
import { UIState } from "@/components/UIState";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pathForLocale } from "@/lib/i18n/locale-shared";
import { CONTRACTS_CASES_COPY, formatListDate } from "@/lib/i18n/pages/contracts-cases";

type CaseRow = {
  id: string;
  title: string;
  clientName?: string | null;
  counterparty?: string | null;
  status: string;
  contracts: { id: string; signingStatus: string; expiryDate?: string | null }[];
  attachments: { id: string }[];
  updatedAt: string;
};

export default function CasesPage() {
  const locale: Locale = (usePathname() ?? "").match(/^\/en(\/|$)/) ? "en" : DEFAULT_LOCALE;
  const copy = CONTRACTS_CASES_COPY[locale].cases;
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newClient, setNewClient] = useState("");
  const [newCounterparty, setNewCounterparty] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/cases");
      if (r.status === 401) return setCases([]); // no identity yet: nothing to list
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      setCases(data.cases ?? []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function create() {
    if (!newTitle.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const r = await fetch("/api/cases", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          clientName: newClient || undefined,
          counterparty: newCounterparty || undefined,
        }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${r.status}`);
      }
      setNewTitle("");
      setNewClient("");
      setNewCounterparty("");
      await load();
    } catch (e) {
      setCreateError((e as Error).message);
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <TopNav />
      <main className="page paper-bg dg-cases-page">
        <header className="dg-page-shell dg-cases-header">
          <div className="dg-eyebrow dg-cases-eyebrow">
            <Icon name="folder" size={13} />
            {copy.eyebrow}
          </div>
          <div className="dg-page-header dg-cases-heading-row">
            <div className="dg-stack dg-cases-heading-copy">
              <h1 className="dg-page-title">{copy.title}</h1>
              <p className="dg-text-secondary">{copy.description}</p>
            </div>
            <Link href={pathForLocale(locale, "/contracts/new")} className="btn btn-soft">
              <Icon name="plus" size={13} />{copy.newContract}
            </Link>
          </div>
        </header>

        <section className="dg-page-shell dg-cases-create-section" aria-labelledby="create-case-title">
          <div className="card dg-card-body dg-cases-create-card">
            <h2 id="create-case-title" className="dg-section-title dg-cases-create-title"><Icon name="plus" size={16} />{copy.createTitle}</h2>
            <div className="dg-form-grid dg-cases-create-grid">
              <div className="field dg-field-span-2">
                <label className="field-label" htmlFor="new-case-title">{copy.nameLabel}</label>
                <input id="new-case-title" className="input" placeholder={copy.namePlaceholder} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} aria-describedby={createError ? "create-case-error" : undefined} aria-invalid={Boolean(createError) || undefined} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="new-case-client">{copy.clientLabel}</label>
                <input id="new-case-client" className="input" placeholder={copy.clientPlaceholder} value={newClient} onChange={(e) => setNewClient(e.target.value)} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="new-case-counterparty">{copy.counterpartyLabel}</label>
                <input id="new-case-counterparty" className="input" placeholder={copy.counterpartyPlaceholder} value={newCounterparty} onChange={(e) => setNewCounterparty(e.target.value)} />
              </div>
            </div>
            {createError && <div id="create-case-error" className="dg-notice dg-notice--error" role="alert">{copy.createErrorPrefix}{createError}</div>}
            <button className="btn btn-primary dg-cases-create-submit" onClick={create} disabled={creating || !newTitle.trim()} aria-busy={creating || undefined}>
              {creating ? copy.creating : copy.create}
            </button>
          </div>
        </section>

        <section className="dg-page-shell dg-cases-list-section" aria-busy={loading}>
          {loading && cases.length === 0 && <UIState status="loading" title={copy.loadingTitle} description={copy.loadingDescription} />}
          {error && cases.length === 0 && (
            <UIState status="error" title={copy.errorTitle} description={`${copy.errorPrefix}${error}`} actions={<button className="btn btn-primary" onClick={load}>{copy.reload}</button>} />
          )}
          {error && cases.length > 0 && (
            <div className="dg-notice dg-notice--error dg-contract-detail-notice" role="alert">
              <span>{copy.updateErrorPrefix}{error}{copy.updateErrorSuffix}</span>
              <button className="btn btn-ghost btn-sm" onClick={load}>{copy.retry}</button>
            </div>
          )}
          {!loading && !error && cases.length === 0 && (
            <UIState status="empty" title={copy.emptyTitle} description={copy.emptyDescription} />
          )}
          {cases.length > 0 && <div className="dg-cases-list-heading">
            <h2 className="dg-section-title">{copy.listTitle}</h2>
            <span className="chip chip-zinc">{cases.length}{copy.caseCount}</span>
          </div>}
          <div className="dg-cases-list">
            {cases.map((c) => (
              <Link
                key={c.id}
                href={pathForLocale(locale, `/cases/${c.id}`)}
                className="card card-hover dg-list-item dg-case-list-item"
              >
                <div className="dg-case-list-item__content">
                  <div className="dg-case-list-item__heading">
                    <h3 className="dg-subsection-title dg-case-list-item__title">{c.title}</h3>
                    <span className="chip chip-zinc">{(copy.status as Record<string, string>)[c.status] || c.status}</span>
                  </div>
                  <div className="dg-case-list-item__metadata">
                    <span>{c.clientName || "—"} ↔ {c.counterparty || "—"}</span>
                    <span>{copy.updated}<time dateTime={c.updatedAt}>{formatListDate(locale, c.updatedAt)}</time></span>
                  </div>
                </div>
                <div className="dg-case-list-item__counts">
                  <span><Icon name="fileText" size={12} /> {c.contracts.length}{copy.contractCount}</span>
                  <span><Icon name="paperclip" size={12} /> {c.attachments.length}{copy.attachmentCount}</span>
                  <Icon name="chevronRight" size={14} className="dg-case-list-item__chevron" />
                </div>
              </Link>
            ))}
          </div>
        </section>

        <Footer locale={locale} />
      </main>
    </>
  );
}
