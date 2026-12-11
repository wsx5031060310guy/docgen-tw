"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import type { AiContractDraft } from "@/lib/ai-contract";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { contractNewStrings } from "@/lib/i18n/pages/contract-new";

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
};
type RecognitionCtor = new () => Recognition;

const EXAMPLE = "幫我跟陳設計簽接案合約：品牌識別設計，報酬 12 萬，12/31 交件，簽約付 30%、驗收付 70%";

export function AiContractBox({ onDraft, locale = DEFAULT_LOCALE }: { onDraft: (draft: AiContractDraft) => void; locale?: Locale }) {
  const t = contractNewStrings[locale];
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [speechCtor, setSpeechCtor] = useState<RecognitionCtor | null>(null);
  const recognitionRef = useRef<Recognition | null>(null);
  const baseRef = useRef("");

  useEffect(() => {
    const browser = window as unknown as {
      SpeechRecognition?: RecognitionCtor;
      webkitSpeechRecognition?: RecognitionCtor;
    };
    // Browser-only feature detection after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSpeechCtor(() => browser.SpeechRecognition ?? browser.webkitSpeechRecognition ?? null);
    return () => recognitionRef.current?.stop();
  }, []);

  function toggleMicrophone() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    if (!speechCtor) return;
    const recognition = new speechCtor();
    recognition.lang = "zh-TW";
    recognition.interimResults = true;
    recognition.continuous = true;
    baseRef.current = text ? `${text.trimEnd()} ` : "";
    recognition.onresult = (event) => {
      let spoken = "";
      for (let i = 0; i < event.results.length; i += 1) spoken += event.results[i][0].transcript;
      setText(baseRef.current + spoken);
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setMessage({ ok: false, text: t.aiMicDenied });
      }
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setMessage(null);
    setListening(true);
    recognition.start();
  }

  async function submit() {
    recognitionRef.current?.stop();
    if (!text.trim() || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/ai/contract-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await response.json() as { draft?: AiContractDraft; error?: string };
      if (!response.ok || !data.draft) {
        const englishError = response.status === 401 ? t.aiUnauthorized
          : response.status === 429 ? t.aiRateLimited
          : response.status === 400 ? t.aiInvalid
          : response.status === 502 ? t.aiUnavailable
          : t.aiParseFailed;
        setMessage({ ok: false, text: locale === "en" ? englishError : data.error ?? t.aiParseFailed });
        return;
      }
      if (!data.draft.templateId) {
        setMessage({
          ok: false,
          text: t.aiTypeMissing,
        });
        return;
      }
      onDraft(data.draft);
      setMessage({ ok: true, text: t.aiReady });
    } catch {
      setMessage({ ok: false, text: t.aiNetworkError });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card dg-card-body dg-ai-contract-box" aria-labelledby="ai-contract-label">
      <div className="dg-ai-contract-heading">
        <Icon name="sparkles" size={18} />
        <div>
          <label id="ai-contract-label" htmlFor="ai-contract-text" className="field-label dg-ai-contract-label">
            {t.aiTitle}
          </label>
          <p className="field-help">{t.aiHelp}</p>
        </div>
      </div>
      <textarea
        id="ai-contract-text"
        className="textarea dg-ai-contract-textarea"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit();
        }}
        rows={3}
        maxLength={1000}
        placeholder={t.aiPlaceholder}
        aria-describedby="ai-contract-help"
      />
      <p id="ai-contract-help" className="field-help">{t.aiShortcut}</p>
      <div className="dg-actions dg-ai-contract-actions">
        {speechCtor && (
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={toggleMicrophone}
            aria-pressed={listening}
          >
            {listening ? t.aiStop : t.aiVoice}
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => void submit()}
          disabled={busy || !text.trim()}
          aria-busy={busy || undefined}
        >
          {busy ? t.aiBusy : t.aiFill}
        </button>
        {!text && (
          <button type="button" className="btn btn-soft btn-sm" onClick={() => setText(EXAMPLE)}>
            {t.aiExample}
          </button>
        )}
      </div>
      {message && (
        <div
          className={`dg-notice ${message.ok ? "dg-notice--success" : "dg-notice--error"}`}
          role={message.ok ? "status" : "alert"}
        >
          {message.text}
        </div>
      )}
    </section>
  );
}
