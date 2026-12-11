"use client";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pageText, settingsError, type CheckoutSettingsKey } from "@/lib/i18n/pages/checkout-settings";

import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";

type LineState = {
  configured: boolean;
  linked: boolean;
  addFriendUrl: string | null;
};

export function LocalizedLineLinkPanel({ locale = DEFAULT_LOCALE }: { locale?: Locale }) {
  const t = (key: CheckoutSettingsKey) => pageText(locale, key);
  const [state, setState] = useState<LineState | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/line/link")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
        return data as LineState;
      })
      .then((data) => {
        if (!cancelled) setState(data);
      })
      .catch((reason) => {
        if (!cancelled) setError(`${pageText(locale, "line.loadFailed")}${settingsError(locale, (reason as Error).message)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  async function call(method: "POST" | "DELETE") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/line/link", { method });
      const data = await response.json() as { code?: string; ok?: boolean; error?: string };
      if (!response.ok) throw new Error(settingsError(locale, data.error ?? t("line.operationFailed")));
      if (method === "POST") setCode(data.code ?? null);
      else {
        setState((current) => current ? { ...current, linked: false } : current);
        setCode(null);
        setConfirmUnlink(false);
      }
    } catch (reason) {
      setError(settingsError(locale, (reason as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card dg-card-body dg-settings-card dg-ai-line-panel" aria-labelledby="line-link-title">
      <div className="dg-settings-card-heading">
        <Icon name="send" size={18} />
        <h2 id="line-link-title" className="dg-section-title">{t("line.title")}</h2>
      </div>
      <p className="dg-text-secondary">
        {t("line.intro")}
      </p>
      {!state && !error && <p className="dg-text-secondary" role="status">{t("line.loading")}</p>}
      {state && !state.configured && (
        <div className="dg-notice dg-notice--info" role="status">
          {t("line.unavailable")}
        </div>
      )}
      {state?.configured && (
        <>
          {state.linked && <div className="dg-notice dg-notice--success" role="status">{t("line.linked")}</div>}
          {state.addFriendUrl && (
            <a className="btn btn-soft btn-sm" href={state.addFriendUrl} target="_blank" rel="noopener noreferrer">
              {t("line.addFriend")}
              <Icon name="externalLink" size={14} />
            </a>
          )}
          {code && (
            <div className="dg-notice dg-notice--info dg-ai-line-code" role="status">
              <span>{t("line.sendCode")}</span>
              <strong>綁定 {code}</strong>
            </div>
          )}
          <div className="dg-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void call("POST")} disabled={busy}>
              {state.linked ? t("line.rebind") : t("line.generate")}
            </button>
            {state.linked && !confirmUnlink && (
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setConfirmUnlink(true)} disabled={busy}>
                {t("line.unlink")}
              </button>
            )}
          </div>
          {confirmUnlink && (
            <div className="dg-notice dg-notice--warning dg-ai-line-confirm" role="alert">
              <span>{t("line.confirm")}</span>
              <div className="dg-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void call("DELETE")} disabled={busy}>
                  {t("line.confirmButton")}
                </button>
                <button type="button" className="btn btn-soft btn-sm" onClick={() => setConfirmUnlink(false)} disabled={busy}>
                  {t("line.cancel")}
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {error && <div className="dg-notice dg-notice--error" role="alert">{error}</div>}
    </section>
  );
}
