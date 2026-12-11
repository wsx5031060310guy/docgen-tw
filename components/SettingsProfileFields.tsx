"use client";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pageText, type CheckoutSettingsKey } from "@/lib/i18n/pages/checkout-settings";

import { Icon } from "./Icon";

export type SettingsProfile = {
  uid: string;
  email: string | null;
  plan: string;
  periodEnd: string | null;
  webhookUrl: string | null;
  webhookSecret: string | null;
};

type TestResult = { ok: boolean; status?: number; reason?: string };

export function SettingsProfileFields({
  locale = DEFAULT_LOCALE,
  profile,
  email,
  webhookUrl,
  webhookSecret,
  busy,
  saveMessage,
  saveError,
  testResult,
  magicEmail,
  magicBusy,
  magicSent,
  magicError,
  onEmailChange,
  onWebhookUrlChange,
  onWebhookSecretChange,
  onRandomiseSecret,
  onSave,
  onMagicEmailChange,
  onSendMagic,
}: {
  locale?: Locale;
  profile: SettingsProfile;
  email: string;
  webhookUrl: string;
  webhookSecret: string;
  busy: boolean;
  saveMessage: string | null;
  saveError: string | null;
  testResult: TestResult | null;
  magicEmail: string;
  magicBusy: boolean;
  magicSent: string | null;
  magicError: string | null;
  onEmailChange: (value: string) => void;
  onWebhookUrlChange: (value: string) => void;
  onWebhookSecretChange: (value: string) => void;
  onRandomiseSecret: () => void;
  onSave: (testWebhook: boolean) => void;
  onMagicEmailChange: (value: string) => void;
  onSendMagic: () => void;
}) {
  const t = (key: CheckoutSettingsKey) => pageText(locale, key);
  return (
    <>
      <section className="card dg-card-body dg-settings-card" aria-labelledby="settings-identity-title">
        <div className="dg-settings-card-heading">
          <Icon name="hash" size={16} />
          <h2 id="settings-identity-title" className="dg-section-title">{t("profile.identityTitle")}</h2>
        </div>
        <dl className="dg-settings-identity">
          <div>
            <dt>{t("profile.uid")}</dt>
            <dd><code className="dg-settings-uid">{profile.uid}</code></dd>
          </div>
          <div>
            <dt>{t("profile.plan")}</dt>
            <dd>
              {profile.plan === "PRO" ? "PRO" : "FREE"}
              {profile.periodEnd && profile.plan === "PRO" && (
                <>{t("profile.until")}{new Date(profile.periodEnd).toLocaleDateString(locale)}</>
              )}
            </dd>
          </div>
        </dl>
        <p className="dg-helper">
          {t("profile.uidHelp")}
        </p>
      </section>

      <section className="card dg-card-body dg-settings-card" aria-labelledby="settings-email-title">
        <div className="dg-settings-card-heading">
          <Icon name="mail" size={16} />
          <h2 id="settings-email-title" className="dg-section-title">Email</h2>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="settings-email">{t("profile.receiptEmail")}</label>
          <input
            id="settings-email"
            className="input"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => onEmailChange(event.target.value)}
            aria-describedby="settings-email-help"
          />
          <p id="settings-email-help" className="field-help">
            {t("profile.emailHelp")}
          </p>
        </div>
      </section>

      <section
        className="card dg-card-body dg-settings-card"
        aria-labelledby="settings-webhook-title"
        aria-busy={busy || undefined}
      >
        <div className="dg-settings-card-heading">
          <Icon name="zap" size={16} />
          <h2 id="settings-webhook-title" className="dg-section-title">{t("profile.webhookTitle")}</h2>
        </div>
        <p className="dg-text-secondary">
          {t("profile.webhookIntro")}<code>contract.signed.full</code>{t("profile.eventSeparator")}<code>milestone.overdue</code>{t("profile.eventSeparator")}<code>milestone.due</code>{t("profile.eventEnd")}
        </p>
        <div className="field">
          <label className="field-label" htmlFor="settings-webhook-url">Webhook URL</label>
          <input
            id="settings-webhook-url"
            className="input"
            type="url"
            inputMode="url"
            placeholder="https://hooks.slack.com/services/T0/B0/xxxx"
            value={webhookUrl}
            onChange={(event) => onWebhookUrlChange(event.target.value)}
            aria-describedby="settings-webhook-url-help"
          />
          <p id="settings-webhook-url-help" className="field-help">{t("profile.webhookUrlHelp")}</p>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="settings-webhook-secret">{t("profile.secretLabel")}</label>
          <p id="settings-webhook-secret-help" className="field-help">
            {t("profile.secretHelp")}
          </p>
          <div className="dg-settings-field-action">
            <input
              id="settings-webhook-secret"
              className="input"
              placeholder={t("profile.secretPlaceholder")}
              value={webhookSecret}
              onChange={(event) => onWebhookSecretChange(event.target.value)}
              aria-describedby="settings-webhook-secret-help"
            />
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRandomiseSecret}>
              {t("profile.generateSecret")}
            </button>
          </div>
        </div>
        <div className="dg-actions">
          <button type="button" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined} onClick={() => onSave(false)}>
            {busy ? t("profile.saving") : t("profile.save")}
          </button>
          <button type="button" className="btn btn-soft" disabled={busy || !webhookUrl} aria-busy={busy || undefined} onClick={() => onSave(true)}>
            <Icon name={busy ? "loader" : "send"} size={12} className={busy ? "spin" : ""} />
            {busy ? t("profile.processing") : t("profile.saveTest")}
          </button>
        </div>
        {saveMessage && <div className="dg-notice dg-notice--success" role="status">{saveMessage}</div>}
        {testResult && (
          <div className={`dg-notice dg-notice--${testResult.ok ? "success" : "error"}`} role={testResult.ok ? "status" : "alert"}>
            {testResult.ok
              ? t("profile.testOk").replace("{status}", String(testResult.status))
              : `${t("profile.testFailed")}${testResult.reason}${testResult.status ? ` (HTTP ${testResult.status})` : ""}`}
          </div>
        )}
        {saveError && <div className="dg-notice dg-notice--error" role="alert"><Icon name="alert" size={12} />{saveError}</div>}
      </section>

      <section
        className="card dg-card-body dg-settings-card"
        aria-labelledby="settings-magic-title"
        aria-busy={magicBusy || undefined}
      >
        <div className="dg-settings-card-heading">
          <Icon name="lock" size={16} />
          <h2 id="settings-magic-title" className="dg-section-title">{t("profile.magicTitle")}</h2>
        </div>
        <p className="dg-text-secondary">
          {t("profile.magicIntro")}
        </p>
        <div className="field">
          <label className="field-label" htmlFor="settings-magic-email">{t("profile.loginEmail")}</label>
          <div className="dg-settings-field-action">
            <input
              id="settings-magic-email"
              className="input"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={magicEmail}
              onChange={(event) => onMagicEmailChange(event.target.value)}
              aria-describedby="settings-magic-email-help settings-magic-feedback"
              aria-invalid={Boolean(magicError) || undefined}
            />
            <button
              type="button"
              className="btn btn-soft"
              onClick={onSendMagic}
              disabled={!magicEmail || magicBusy}
              aria-busy={magicBusy || undefined}
            >
              <Icon name={magicBusy ? "loader" : "send"} size={12} className={magicBusy ? "spin" : ""} />
              {magicBusy ? t("profile.sending") : t("profile.sendLink")}
            </button>
          </div>
          <p id="settings-magic-email-help" className="field-help">{t("profile.linkHelp")}</p>
          <div id="settings-magic-feedback">
            {magicSent && <div className="dg-notice dg-notice--success" role="status">✓ {magicSent}</div>}
            {magicError && <div className="dg-notice dg-notice--error" role="alert"><Icon name="alert" size={11} />{magicError}</div>}
          </div>
        </div>
      </section>
    </>
  );
}
