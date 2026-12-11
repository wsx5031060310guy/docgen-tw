"use client";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pageText, type CheckoutSettingsKey } from "@/lib/i18n/pages/checkout-settings";

import { Icon } from "@/components/Icon";

export type SettingsApiKey = {
  id: string;
  prefix: string;
  label: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type SettingsLoadState = "loading" | "ready" | "empty" | "error";

export function LocalizedSettingsApiKeys({
  locale = DEFAULT_LOCALE,
  keys,
  loadState,
  loadError,
  newKeyLabel,
  issued,
  busy,
  actionError,
  copyStatus,
  onLabelChange,
  onIssue,
  onRevoke,
  onCopy,
  onRetry,
}: {
  locale?: Locale;
  keys: SettingsApiKey[];
  loadState: SettingsLoadState;
  loadError: string | null;
  newKeyLabel: string;
  issued: { rawKey: string; prefix: string } | null;
  busy: boolean;
  actionError: string | null;
  copyStatus: "success" | "error" | null;
  onLabelChange: (value: string) => void;
  onIssue: () => void;
  onRevoke: (id: string) => void;
  onCopy: () => void;
  onRetry: () => void;
}) {
  const t = (key: CheckoutSettingsKey) => pageText(locale, key);
  return (
    <section className="card dg-card-body dg-settings-card" aria-labelledby="settings-api-keys-title" aria-busy={busy || undefined}>
      <div className="dg-settings-card-heading">
        <Icon name="hash" size={16} />
        <h2 id="settings-api-keys-title" className="dg-section-title">API Keys</h2>
      </div>
      <p className="dg-text-secondary">
        {t("keys.intro")}
      </p>
      <div>
        <p className="field-label">{t("keys.example")}</p>
        <pre className="dg-code-block" tabIndex={0} aria-label={t("keys.exampleAria")}><code>{`curl -X POST https://docgen-tw.vercel.app/api/v1/contracts \\
  -H "Authorization: Bearer dk_xxxxxxxx..." \\
  -H "Content-Type: application/json" \\
  -d '{ "templateId": "freelance", "values": {...}, "partyASignature": "data:image/png;base64,..." }'`}</code></pre>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="settings-key-label">{t("keys.label")}</label>
        <div className="dg-settings-field-action">
          <input
            id="settings-key-label"
            className="input"
            placeholder={t("keys.placeholder")}
            value={newKeyLabel}
            onChange={(event) => onLabelChange(event.target.value)}
            aria-describedby="settings-key-label-help"
          />
          <button type="button" className="btn btn-primary btn-sm" onClick={onIssue} disabled={busy} aria-busy={busy || undefined}>
            <Icon name={busy ? "loader" : "plus"} size={11} className={busy ? "spin" : ""} />
            {busy ? t("keys.processing") : t("keys.issue")}
          </button>
        </div>
        <p id="settings-key-label-help" className="field-help">{t("keys.labelHelp")}</p>
      </div>

      {issued && (
        <div className="dg-notice dg-notice--warning dg-settings-issued-key" role="status">
          <strong>{t("keys.issued")}</strong>
          <code className="dg-settings-raw-key">{issued.rawKey}</code>
          <button type="button" className="btn btn-soft btn-sm" onClick={onCopy} disabled={busy}>
            <Icon name="copy" size={11} />{t("keys.copy")}
          </button>
          {copyStatus === "success" && <span className="dg-helper" role="status">{t("keys.copied")}</span>}
          {copyStatus === "error" && <span className="field-error" role="alert">{t("keys.copyFailed")}</span>}
        </div>
      )}

      {actionError && <div className="dg-notice dg-notice--error" role="alert"><Icon name="alert" size={12} />{actionError}</div>}

      <div className="dg-settings-key-list" aria-label={t("keys.listAria")}>
        {loadState === "loading" && keys.length === 0 && (
          <div className="dg-settings-list-state dg-notice dg-notice--info" role="status" aria-live="polite" aria-busy="true">
            <Icon name="loader" size={12} className="spin" />{t("keys.loading")}
          </div>
        )}
        {loadState === "error" && (
          <div className="dg-settings-list-state dg-notice dg-notice--error" role="alert">
            <span>{t("keys.loadFailed")}{loadError}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>{t("settings.retry")}</button>
          </div>
        )}
        {loadState === "empty" && (
          <div className="dg-settings-list-state" role="status">{t("keys.empty")}</div>
        )}
        {loadState === "loading" && keys.length > 0 && (
          <div className="dg-helper" role="status" aria-live="polite" aria-busy="true">{t("keys.updating")}</div>
        )}
        {keys.map((key) => (
          <div key={key.id} className="dg-list-item dg-settings-key-row">
            <div className="dg-settings-key-main">
              <code>{key.prefix}…</code>
              {key.label && <span className="chip chip-zinc">{key.label}</span>}
              {key.revokedAt && <span className="chip chip-bad">{t("keys.revoked")}</span>}
            </div>
            <div className="dg-settings-key-meta">
              <span>{t("keys.created")}{new Date(key.createdAt).toLocaleDateString(locale)}</span>
              {key.lastUsedAt && <span>{t("keys.lastUsed")}{new Date(key.lastUsedAt).toLocaleDateString(locale)}</span>}
              {!key.revokedAt && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onRevoke(key.id)} disabled={busy}>
                  {t("keys.revoke")}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
