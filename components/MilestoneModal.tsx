"use client";
import { useId, useRef, useState } from "react";
import { Icon } from "./Icon";
import { ModalShell } from "./ModalShell";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { contractDetailStrings } from "@/lib/i18n/pages/contract-detail";

const KINDS = ["PAYMENT", "DELIVERY", "RENEWAL", "CUSTOM"] as const;

export function MilestoneModal({
  locale = DEFAULT_LOCALE,
  contractId,
  onClose,
  onDone,
  defaultKind = "PAYMENT",
}: {
  locale?: Locale;
  contractId: string;
  onClose: () => void;
  onDone: () => void;
  defaultKind?: string;
}) {
  const copy = contractDetailStrings[locale];
  const [kind, setKind] = useState(defaultKind);
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<"title" | "dueDate" | null>(null);
  const kindHintId = useId();
  const titleId = useId();
  const dueDateId = useId();
  const amountId = useId();
  const noteId = useId();
  const errorId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const dueDateRef = useRef<HTMLInputElement>(null);

  async function submit() {
    setErr(null);
    setInvalidField(null);
    if (!title.trim()) {
      setErr(copy.nameRequired);
      setInvalidField("title");
      titleRef.current?.focus();
      return;
    }
    if (!dueDate) {
      setErr(copy.dateRequired);
      setInvalidField("dueDate");
      dueDateRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/milestones", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contractId,
          kind,
          title: title.trim(),
          dueDate,
          amount: kind === "PAYMENT" && amount ? Number(amount) : undefined,
          note: note || undefined,
        }),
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

  return (
    <ModalShell
      title={copy.addMilestone}
      icon={<Icon name="plus" size={16} />}
      onClose={onClose}
      busy={busy}
      closeLabel={copy.modalCloseMilestone}
      actions={
        <div className="dg-dialog-actions__primary">
          <button className="btn btn-soft" type="button" onClick={onClose} disabled={busy}>{copy.cancel}</button>
          <button className="btn btn-primary" type="button" onClick={submit} disabled={busy} aria-busy={busy || undefined}>
            {busy ? copy.creating : copy.create}
          </button>
        </div>
      }
    >
      <fieldset className="field dg-modal-section" disabled={busy} aria-describedby={kindHintId}>
        <legend className="field-label">{copy.kind}</legend>
        <div className="dg-modal-kind-list">
          {KINDS.map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={`btn btn-sm ${kind === k ? "btn-primary" : "btn-soft"}`}
              type="button"
              aria-pressed={kind === k}
            >{copy.milestoneKind[k]}</button>
          ))}
        </div>
        <p id={kindHintId} className="field-help">{kind === "PAYMENT" ? copy.paymentHint : kind === "DELIVERY" ? copy.deliveryHint : kind === "RENEWAL" ? copy.renewalHint : copy.customHint}</p>
      </fieldset>

      <div className="field">
        <label className="field-label" htmlFor={titleId}>{copy.milestoneName}</label>
        <input
          ref={titleRef}
          id={titleId}
          className="input"
          placeholder={copy.milestonePlaceholder}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-invalid={invalidField === "title" || undefined}
          aria-describedby={invalidField === "title" ? errorId : undefined}
          disabled={busy}
        />
      </div>

      <div className="dg-form-grid">
        <div className="field">
          <label className="field-label" htmlFor={dueDateId}>{copy.dueDate}</label>
          <input
            ref={dueDateRef}
            id={dueDateId}
            className="input"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            aria-invalid={invalidField === "dueDate" || undefined}
            aria-describedby={invalidField === "dueDate" ? errorId : undefined}
            disabled={busy}
          />
        </div>
        {kind === "PAYMENT" && (
          <div className="field">
            <label className="field-label" htmlFor={amountId}>{copy.amountOptional}</label>
            <input
              id={amountId}
              className="input"
              type="number"
              placeholder="36000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={busy}
            />
          </div>
        )}
      </div>

      <div className="field">
        <label className="field-label" htmlFor={noteId}>{copy.noteOptional}</label>
        <textarea
          id={noteId}
          className="textarea"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
        />
      </div>

      {err && (
        <div id={errorId} className="field-error" role="alert">
          <Icon name="alert" size={12} />{err}
        </div>
      )}
    </ModalShell>
  );
}
