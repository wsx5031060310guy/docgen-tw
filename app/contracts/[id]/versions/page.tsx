"use client";
import { useCallback, useEffect, useState, use } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pathForLocale } from "@/lib/i18n/locale-shared";
import { contractDate, contractDetailStrings } from "@/lib/i18n/pages/contract-detail";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { Icon } from "@/components/Icon";
import { UIState } from "@/components/UIState";
import { diffValues, inlineDiff } from "@/lib/diff";
import { getTemplate } from "@/lib/templates";
import { getEnglishTemplateField } from "@/lib/i18n/template-fields-en";

interface VersionRow {
  id: string;
  version: number;
  values: Record<string, string>;
  note: string | null;
  createdAt: string;
}

interface Data {
  versions: VersionRow[];
  current: {
    values: Record<string, string>;
    signingStatus: string;
    updatedAt: string;
  } | null;
}

export default function VersionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const locale: Locale = (usePathname() ?? "").match(/^\/en(\/|$)/) ? "en" : DEFAULT_LOCALE;
  const copy = contractDetailStrings[locale];
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [contract, setContract] = useState<{ templateId: string | null } | null>(null);
  const [selected, setSelected] = useState<number | null>(null); // version number to compare against current

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [versionResponse, contractResponse] = await Promise.all([
        fetch(`/api/contracts/${id}/versions`),
        fetch(`/api/contracts/${id}`),
      ]);
      if (!versionResponse.ok) throw new Error(`${copy.versionsHttp}${versionResponse.status}`);
      if (!contractResponse.ok) throw new Error(`${copy.contractHttp}${contractResponse.status}`);
      const [v, c] = await Promise.all([versionResponse.json(), contractResponse.json()]);
      setData(v);
      if (c?.contract) setContract({ templateId: c.contract.templateId });
      if (v.versions?.length > 0) {
        setSelected((current) => v.versions.some((version: VersionRow) => version.version === current) ? current : v.versions[0].version);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id, copy]);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const tpl = contract?.templateId ? getTemplate(contract.templateId) : null;
  const snapshot = selected != null ? data?.versions.find((v) => v.version === selected) : null;
  const changes = snapshot && data?.current ? diffValues(snapshot.values, data.current.values) : [];

  function labelFor(key: string): string {
    const f = tpl?.fields.find((x) => x.id === key);
    return f ? locale === "en" && tpl ? getEnglishTemplateField(tpl.id, key, "label", f.label) : f.label : key;
  }

  return (
    <>
      <TopNav />
      <main className="page paper-bg dg-versions-page">
        <header className="dg-page-shell dg-versions-header">
          <Link href={pathForLocale(locale, `/contracts/${id}`)} className="dg-link dg-contract-detail-back">
            <Icon name="arrowLeft" size={12} /> {copy.versionsBack}
          </Link>
          <h1 className="dg-page-title">{copy.versions}</h1>
          <p className="dg-text-secondary">
            {copy.versionsHelp}
          </p>
        </header>

        <div className="dg-page-shell dg-versions-content" aria-busy={loading}>
          {loading && !data && <UIState status="loading" title={copy.loadingVersions} description={copy.loadingVersionsHelp} />}
          {err && !data && (
            <UIState status="error" title={copy.versionsError} description={`${copy.readFailed}${err}`} actions={<button className="btn btn-primary" onClick={load}>{copy.reload}</button>} />
          )}
          {err && data && (
            <div className="dg-notice dg-notice--error dg-contract-detail-notice" role="alert">
              <span>{copy.reloadFailed}{err}{copy.showingOld}</span>
              <button className="btn btn-ghost btn-sm" onClick={load}>{copy.reloadShort}</button>
            </div>
          )}
          {!loading && !err && data && !data.current && (
            <UIState status="error" title={copy.versionsUnavailable} description={copy.versionsUnavailableHelp} actions={<Link href={pathForLocale(locale, "/contracts")} className="btn btn-ghost">{copy.backContracts}</Link>} />
          )}
          {data?.current && data.versions.length === 0 && (
            <UIState status="empty" title={copy.noVersions} description={copy.noVersionsHelp} />
          )}
          {data?.current && data.versions.length > 0 && (
          <section className="dg-versions-grid" aria-label={copy.comparison}>
              <div className="dg-versions-column">
                <h2 className="dg-section-title">{copy.history}</h2>
                <div className="dg-version-list">
                  {data.versions.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelected(v.version)}
                      className={`card dg-card-compact dg-version-option ${selected === v.version ? "dg-card-selected" : ""}`.trim()}
                      aria-pressed={selected === v.version}
                    >
                      <div className="dg-version-option__header">
                        <strong>v{v.version}</strong>
                        {selected === v.version && <span className="chip">{copy.selected}</span>}
                      </div>
                      <time className="dg-version-option__meta" dateTime={v.createdAt}>{contractDate(v.createdAt, locale, true)}</time>
                      {v.note && (
                        <div className="dg-version-option__note">
                          {v.note}
                        </div>
                      )}
                    </button>
                  ))}
                  <div className="card dg-card-compact dg-version-current" aria-label={copy.current}>
                    <strong>{copy.current}</strong>
                    <div className="dg-version-current__meta">
                      <time dateTime={data.current.updatedAt}>{contractDate(data.current.updatedAt, locale, true)}</time>
                      <span>{copy.signingStatus[data.current.signingStatus as keyof typeof copy.signingStatus] || data.current.signingStatus}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="dg-versions-column">
                <h2 className="dg-section-title dg-version-diff-heading">
                  {snapshot ? `v${snapshot.version} → ${copy.current}${locale === "en" ? ` (${changes.length}${changes.length === 1 ? copy.changeSingular : copy.changes})` : `（${changes.length}${copy.changes}）`}` : copy.chooseVersion}
                </h2>
                {snapshot && changes.length === 0 && (
                  <div className="card dg-card-body dg-text-secondary" role="status">
                    {copy.noChanges}
                  </div>
                )}
                {snapshot && changes.length > 0 && (
                  <div className="dg-version-diff-list">
                    {changes.map((c) => {
                      const inline = inlineDiff(c.before, c.after);
                      return (
                        <article key={c.key} className="card dg-card-compact dg-version-diff-card">
                          <h3 className="dg-subsection-title dg-version-diff-card__title">
                            {labelFor(c.key)} <code>({c.key})</code>
                          </h3>
                          <div className="dg-diff-removed">
                            <strong className="dg-diff-label">{copy.removed}</strong>
                            <span>{inline.head}<b>{inline.before}</b>{inline.tail}</span>
                          </div>
                          <div className="dg-diff-added">
                            <strong className="dg-diff-label">{copy.added}</strong>
                            <span>{inline.head}<b>{inline.after}</b>{inline.tail}</span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
          </section>
          )}
        </div>

        <Footer locale={locale} />
      </main>
    </>
  );
}
