"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { Icon } from "@/components/Icon";
import { UIState } from "@/components/UIState";
import { contractTitle, TEMPLATES, getTemplate } from "@/lib/templates";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pathForLocale } from "@/lib/i18n/locale-shared";
import { CONTRACTS_CASES_COPY, formatListDate } from "@/lib/i18n/pages/contracts-cases";

type Row = {
  id: string;
  templateId: string | null;
  values: Record<string, string>;
  client: string;
  recipientName: string | null;
  recipientEmail: string | null;
  signingStatus: string;
  expiryDate: string | null;
  createdAt: string;
  case: { id: string; title: string } | null;
  milestones: { id: string; status: string }[];
};

// 單方文件自己簽過名就完成；資料庫狀態仍是 AWAITING_RECIPIENT，畫面用範本判斷。
const isSinglePartyDone = (r: Row) =>
  Boolean(r.templateId && getTemplate(r.templateId)?.singleParty) && r.signingStatus !== "UNSIGNED";

const STATUS_VALUES = ["", "AWAITING_RECIPIENT", "FULLY_SIGNED", "SENDER_SIGNED", "UNSIGNED"] as const;

export default function ContractsListPage() {
  const locale: Locale = (usePathname() ?? "").match(/^\/en(\/|$)/) ? "en" : DEFAULT_LOCALE;
  const copy = CONTRACTS_CASES_COPY[locale].contracts;
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [template, setTemplate] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (status) sp.set("status", status);
      if (template) sp.set("template", template);
      if (q.trim()) sp.set("q", q.trim());
      const r = await fetch(`/api/contracts?${sp.toString()}`);
      if (r.status === 401) return setRows([]); // no identity yet: nothing to list
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      setRows(j.contracts ?? []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [q, status, template]);
  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  const stats = useMemo(() => {
    const overdue = rows.reduce(
      (s, r) => s + r.milestones.filter((m) => m.status === "OVERDUE").length,
      0,
    );
    const awaiting = rows.filter((r) => r.signingStatus === "AWAITING_RECIPIENT" && !isSinglePartyDone(r)).length;
    return { total: rows.length, overdue, awaiting };
  }, [rows]);
  const hasActiveFilters = Boolean(q.trim() || status || template);
  const hasFilterInput = Boolean(q || status || template);

  return (
    <>
      <TopNav />
      <main className="page paper-bg dg-contracts-page">
        <header className="dg-page-shell dg-contracts-header">
          <div className="dg-eyebrow dg-contracts-eyebrow">
            <Icon name="fileText" size={13} /> {copy.eyebrow}
          </div>
          <div className="dg-page-header dg-contracts-heading-row">
            <div className="dg-stack dg-contracts-heading-copy">
              <h1 className="dg-page-title">{copy.title}</h1>
              <p className="dg-text-secondary">{copy.description}</p>
            </div>
            <Link href={pathForLocale(locale, "/contracts/new")} className="btn btn-primary">
              <Icon name="plus" size={13} />{copy.newContract}
            </Link>
          </div>
          <div className="dg-contracts-stats" aria-label={copy.statistics}>
            <div className="dg-contracts-stat">
              <span className="dg-contracts-stat__value">{stats.total}</span>
              <span className="dg-contracts-stat__label">{copy.total}</span>
            </div>
            <div className="dg-contracts-stat">
              <span className="dg-contracts-stat__value">{stats.awaiting}</span>
              <span className="dg-contracts-stat__label">{copy.awaiting}</span>
            </div>
            <div className="dg-contracts-stat">
              <span className="dg-contracts-stat__value">{stats.overdue}</span>
              <span className="dg-contracts-stat__label">{copy.overdueMilestones}</span>
            </div>
          </div>
        </header>

        <section className="dg-page-shell dg-contracts-filter-section" aria-label={copy.filterSection}>
          <div className="card dg-card-compact dg-contracts-filter" aria-busy={loading}>
            <input className="input dg-contracts-search" aria-label={copy.searchLabel} placeholder={copy.searchPlaceholder} value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="select dg-contracts-select" aria-label={copy.statusFilter} value={status} onChange={(e) => setStatus(e.target.value)}>
              {STATUS_VALUES.map((value) => (
                <option key={value} value={value}>{copy.status[value || "all"]}</option>
              ))}
            </select>
            <select className="select dg-contracts-select" aria-label={copy.templateFilter} value={template} onChange={(e) => setTemplate(e.target.value)}>
              <option value="">{copy.allTemplates}</option>
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>{locale === "en" ? (copy.templateNames as Record<string, string>)[t.id] ?? t.name : t.name}</option>
              ))}
            </select>
            {hasFilterInput && (
              <button className="btn btn-ghost btn-sm" onClick={() => { setQ(""); setStatus(""); setTemplate(""); }}>
                <Icon name="x" size={11} />{copy.clear}
              </button>
            )}
          </div>
        </section>

        <section className="dg-page-shell dg-contracts-list-section" aria-busy={loading}>
          {loading && rows.length === 0 && (
            <UIState status="loading" title={copy.loadingTitle} description={copy.loadingDescription} />
          )}
          {error && (
            <UIState
              status="error"
              title={copy.errorTitle}
              description={`${copy.errorPrefix}${error}`}
              actions={<button className="btn btn-primary" onClick={load}>{copy.reload}</button>}
            />
          )}
          {!loading && !error && rows.length === 0 && (
            <UIState
              status="empty"
              title={hasActiveFilters ? copy.noResults : copy.emptyTitle}
              description={hasActiveFilters ? copy.noResultsDescription : copy.emptyDescription}
              actions={hasActiveFilters ? (
                <button className="btn btn-ghost" onClick={() => { setQ(""); setStatus(""); setTemplate(""); }}>{copy.clearFilters}</button>
              ) : (
                <Link href={pathForLocale(locale, "/contracts/new")} className="btn btn-primary">{copy.newContract}</Link>
              )}
            />
          )}
          {rows.length > 0 && (
            <div className="dg-contracts-list-heading">
              <h2 className="dg-section-title">{copy.listTitle}</h2>
              {loading && <span className="dg-helper" role="status">{copy.updating}</span>}
            </div>
          )}
          <div className="dg-contracts-list">
            {rows.map((r) => {
              const tpl = r.templateId ? getTemplate(r.templateId) : null;
              const overdue = r.milestones.filter((m) => m.status === "OVERDUE").length;
              const signingStatus = isSinglePartyDone(r)
                ? copy.singlePartyDone
                : (copy.status as Record<string, string>)[r.signingStatus] ?? r.signingStatus;
              const title = locale === "en"
                ? r.templateId === "custom" && r.values?.title?.trim()
                  ? r.values.title.trim()
                  : (copy.templateNames as Record<string, string>)[r.templateId ?? ""] ?? copy.unknownTemplate
                : contractTitle(r.templateId || "", r.values);
              return (
                <Link key={r.id} href={pathForLocale(locale, `/contracts/${r.id}`)} className="card card-hover dg-list-item dg-contracts-list-item">
                  <div className="dg-contracts-list-item__content">
                    <div className="dg-contracts-list-item__heading">
                      <Icon name={tpl?.icon || "fileText"} size={16} />
                      <h3 className="dg-subsection-title dg-contracts-list-item__title">{title}</h3>
                      <span className="chip chip-zinc">{signingStatus}</span>
                      {r.case && (
                        <span className="chip chip-zinc dg-contracts-case-chip">
                          <Icon name="folder" size={10} />{r.case.title}
                        </span>
                      )}
                      {overdue > 0 && (
                        <span className="chip chip-bad">
                          {copy.overdue}{overdue}
                        </span>
                      )}
                    </div>
                    <div className="dg-contracts-metadata">
                      <span>{r.client || "—"} → {r.recipientName || "—"}</span>
                      {r.recipientEmail && <span>{r.recipientEmail}</span>}
                      <time dateTime={r.createdAt}>{formatListDate(locale, r.createdAt)}</time>
                    </div>
                  </div>
                  <Icon name="chevronRight" size={16} className="dg-contracts-list-item__chevron" />
                </Link>
              );
            })}
          </div>
        </section>

        <Footer locale={locale} />
      </main>
    </>
  );
}
