"use client";
import { useEffect, useId, useState } from "react";
import { Icon } from "./Icon";
import { ModalShell } from "./ModalShell";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { contractDetailStrings } from "@/lib/i18n/pages/contract-detail";

type CaseRow = { id: string; title: string; status: string };

export function AttachToCaseModal({
  locale = DEFAULT_LOCALE,
  contractId,
  currentCaseId,
  onClose,
  onDone,
}: {
  locale?: Locale;
  contractId: string;
  currentCaseId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const copy = contractDetailStrings[locale];
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [selected, setSelected] = useState<string | null>(currentCaseId);
  const [newTitle, setNewTitle] = useState("");
  const [loadingCases, setLoadingCases] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadKey, setLoadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<"newTitle" | null>(null);
  const newTitleId = useId();
  const actionErrorId = useId();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/cases")
      .then((r) => {
        if (r.status === 401) return { cases: [] }; // no identity yet: nothing to list
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((j) => {
        if (!cancelled) setCases(j.cases ?? []);
      })
      .catch((e) => {
        if (!cancelled) setLoadError((e as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoadingCases(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadKey]);

  function retryLoad() {
    setLoadingCases(true);
    setLoadError(null);
    setLoadKey((key) => key + 1);
  }

  async function attach(caseId: string | null) {
    setBusy(true);
    setErr(null);
    setErrorField(null);
    try {
      const r = await fetch(`/api/contracts/${contractId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ caseId }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${r.status}`);
      }
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createAndAttach() {
    if (!newTitle.trim()) return;
    setBusy(true);
    setErr(null);
    setErrorField(null);
    try {
      const r = await fetch("/api/cases", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: newTitle.trim() }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      await attach(j.case.id);
    } catch (e) {
      setErr((e as Error).message);
      setErrorField("newTitle");
      setBusy(false);
    }
  }

  return (
    <ModalShell
      title={copy.assignCase}
      icon={<Icon name="folder" size={16} />}
      onClose={onClose}
      busy={busy}
      closeLabel={copy.modalCloseCase}
      actions={
        <>
          {currentCaseId && (
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => attach(null)} disabled={busy}>
              <Icon name="x" size={11} />{copy.unassign}
            </button>
          )}
          <div className="dg-dialog-actions__primary">
            <button className="btn btn-soft" type="button" onClick={onClose} disabled={busy}>{copy.cancel}</button>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => selected && attach(selected)}
              disabled={busy || !selected || selected === currentCaseId}
              aria-busy={busy || undefined}
            >
              {busy ? copy.processing : copy.confirmAssign}
            </button>
          </div>
        </>
      }
    >
      <fieldset className="dg-modal-section">
        <legend className="field-label">{copy.chooseCase}</legend>
        {loadingCases ? (
          <div className="dg-notice dg-notice--info dg-modal-list-state" role="status" aria-live="polite" aria-busy="true">
            <Icon name="loader" size={14} className="spin" />
            <span>{copy.loadingCases}</span>
          </div>
        ) : loadError ? (
          <div className="dg-notice dg-notice--error dg-modal-list-state" role="alert">
            <span>{copy.casesError}{loadError}</span>
            <button className="btn btn-ghost btn-sm" type="button" onClick={retryLoad}>{copy.reload}</button>
          </div>
        ) : cases.length === 0 ? (
          <div className="dg-notice dg-notice--info dg-modal-list-state" role="status">
            {copy.noCases}
          </div>
        ) : (
          <div className="dg-modal-option-list">
            {cases.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelected(c.id)}
                className={`card dg-modal-option${selected === c.id ? " dg-card-selected" : ""}`}
                aria-pressed={selected === c.id}
                disabled={busy}
              >
                <span className="dg-modal-option__title">{c.title}</span>
                <span className="chip chip-zinc dg-modal-option__status">{locale === "en" ? ({ OPEN: "Open", CLOSED: "Closed", ARCHIVED: "Archived" } as Record<string, string>)[c.status] || c.status : c.status}</span>
              </button>
            ))}
          </div>
        )}
      </fieldset>

      <div className="field dg-modal-new-case">
        <label className="field-label" htmlFor={newTitleId}>{copy.newCase}</label>
        <div className="dg-modal-inline-field">
          <input
            id={newTitleId}
            className="input"
            placeholder={copy.caseName}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            aria-invalid={errorField === "newTitle" || undefined}
            aria-describedby={errorField === "newTitle" ? actionErrorId : undefined}
            disabled={busy}
          />
          <button className="btn btn-soft btn-sm" type="button" onClick={createAndAttach} disabled={busy || !newTitle.trim()}>
            {copy.createAndAssign}
          </button>
        </div>
      </div>

      {err && (
        <div id={actionErrorId} className="field-error" role="alert">
          <Icon name="alert" size={12} />{err}
        </div>
      )}
    </ModalShell>
  );
}
