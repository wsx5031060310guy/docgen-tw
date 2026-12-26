"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "./Icon";
import { LEGAL, LEGAL_CHECKED } from "@/lib/legal";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";

const LABELS = {
  "zh-Hant": { note: "白話說明", link: "看官方條文", newTab: "（另開分頁）", close: "關閉", hint: "按 Escape 也可以關閉" },
  en: { note: "Plain-language note", link: "View official text (Chinese)", newTab: " (opens in a new tab)", close: "Close", hint: "You can also press Escape to close" },
};

// popover 放在最上層，不受外層 transform、overflow 影響；樣式要蓋掉瀏覽器對 popover 的預設值。
const POPUP_STYLE: CSSProperties = {
  position: "fixed", zIndex: 50, margin: 0, border: 0, padding: "0 12px 12px",
  height: "auto", boxSizing: "border-box",
  background: "var(--ink)", color: "var(--bg-elev)", borderRadius: 6, boxShadow: "var(--shadow-md)", fontFamily: "var(--font-sans)",
  overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain", overflowWrap: "anywhere",
  fontSize: 13, lineHeight: 1.65, textAlign: "left", textIndent: 0, letterSpacing: "normal", fontWeight: 400,
};
const SECTION_STYLE: CSSProperties = { display: "block", marginTop: 10, paddingTop: 8, borderTop: "1px solid rgba(255,255,255,.25)" };
const TARGET_STYLE: CSSProperties = { display: "inline-flex", alignItems: "center", minHeight: 44, color: "inherit", outlineColor: "currentColor", outlineOffset: -3 };

const MARGIN = 16;
const GAP = 8;
const WIDTH = 340;

// 標籤上方或下方放得下就貼著標籤；手機、放大後的矮視窗改貼在畫面底部，上方一定留空。
function placePopup(trigger: HTMLElement, popup: HTMLElement) {
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const rect = trigger.getBoundingClientRect();
  const above = rect.top - GAP - MARGIN;
  const below = vh - rect.bottom - GAP - MARGIN;
  const style = popup.style;
  if (vw <= 760 || Math.max(above, below) < 240) {
    Object.assign(style, { left: `${MARGIN}px`, right: `${MARGIN}px`, top: "auto", bottom: `${MARGIN}px`, width: "auto", maxHeight: `${Math.round(vh * 0.75) - MARGIN}px` });
    return;
  }
  const left = Math.min(Math.max(rect.left + rect.width / 2 - WIDTH / 2, MARGIN), vw - MARGIN - WIDTH);
  Object.assign(style, { left: `${left}px`, right: "auto", width: `${WIDTH}px` });
  if (above >= below) {
    Object.assign(style, { top: "auto", bottom: `${vh - rect.top + GAP}px`, maxHeight: `${above}px` });
  } else {
    Object.assign(style, { top: `${rect.bottom + GAP}px`, bottom: "auto", maxHeight: `${below}px` });
  }
}

export function LegalBasisChip({
  code,
  size = "md",
}: {
  code: string;
  size?: "sm" | "md";
}) {
  const meta = LEGAL[code];
  const sz = size === "sm" ? { padding: "2px 7px", fontSize: 11 } : {};
  const [open, setOpen] = useState(false);
  const hostRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLSpanElement>(null);
  const focusOpenedRef = useRef(false);
  const returningFocusRef = useRef(false);
  const leaveTimerRef = useRef<number | undefined>(undefined);
  const popupId = useId();
  const locale: Locale = (usePathname() ?? "").match(/^\/en(\/|$)/) ? "en" : DEFAULT_LOCALE;
  const label = LABELS[locale];
  const lang = locale === "en" ? "en" : "zh";

  function closeAndReturnFocus() {
    setOpen(false);
    // 焦點回到標籤時不要又因為 onFocus 打開。
    returningFocusRef.current = true;
    triggerRef.current?.focus();
    returningFocusRef.current = false;
  }

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const popup = popupRef.current;
    if (!open || !trigger || !popup) return;
    const place = () => placePopup(trigger, popup);
    popup.showPopover?.();
    popup.scrollTop = 0;
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { capture: true, passive: true });
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, { capture: true });
      if (popup.isConnected) popup.hidePopover?.();
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(leaveTimerRef.current), []);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!hostRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      closeAndReturnFocus();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  if (!meta) {
    return (
      <span className="chip chip-mono" style={sz}>
        <Icon name="scale" size={11} />
        <span>{code}</span>
      </span>
    );
  }

  return (
    <span
      ref={hostRef}
      className="tt-host"
      data-open={open || undefined}
      onPointerEnter={(event) => { if (event.pointerType !== "mouse") return; window.clearTimeout(leaveTimerRef.current); setOpen(true); }}
      onPointerLeave={(event) => { if (event.pointerType !== "mouse") return; leaveTimerRef.current = window.setTimeout(() => setOpen(false), 150); }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="chip chip-mono tt-trigger"
        style={sz}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popupId}
        onFocus={() => {
          if (returningFocusRef.current) return;
          focusOpenedRef.current = true;
          setOpen(true);
          window.requestAnimationFrame(() => { focusOpenedRef.current = false; });
        }}
        onClick={() => {
          if (focusOpenedRef.current) return;
          setOpen((value) => !value);
        }}
      >
        <Icon name="scale" size={11} />
        <span>{code}</span>
      </button>
      <span
        ref={popupRef}
        id={popupId}
        role="dialog"
        aria-labelledby={`${popupId}-title`}
        popover="manual"
        tabIndex={-1}
        lang={locale}
        style={{ ...POPUP_STYLE, display: open ? "block" : "none" }}
      >
        <span style={{ position: "sticky", top: 0, display: "flex", justifyContent: "flex-end", background: "inherit" }}>
          <button
            type="button"
            onClick={closeAndReturnFocus}
            style={{ ...TARGET_STYLE, padding: "0 4px", border: 0, background: "transparent", font: "inherit", cursor: "pointer" }}
          >
            {label.close}
          </button>
        </span>
        <b id={`${popupId}-title`} lang="zh-Hant" style={{ display: "block" }}>{meta.title}</b>
        {locale === "en" && meta.excerpt && <span style={{ display: "block" }}>{meta.excerpt.en}</span>}
        <span lang="zh-Hant" style={{ display: "block" }}>
          {meta.body.split("\n").map((line) => {
            const item = /^[一二三四五六七八九十]+、/.test(line);
            return (
              <span key={line} style={item ? { display: "block", marginTop: 2, paddingLeft: "3em", textIndent: "-2em" } : { display: "block", marginTop: 8 }}>
                {line}
              </span>
            );
          })}
        </span>
        {meta.note && (
          <span style={SECTION_STYLE}>
            <b style={{ display: "block" }}>{label.note}</b>
            {meta.note[lang]}
          </span>
        )}
        <span style={SECTION_STYLE}>
          <a href={meta.url} target="_blank" rel="noopener noreferrer" style={{ ...TARGET_STYLE, textDecoration: "underline", textUnderlineOffset: 3 }}>
            {label.link}<span className="dg-visually-hidden">{label.newTab}</span>
          </a>
          <span style={{ display: "block" }}>{LEGAL_CHECKED[lang]}</span>
          <span style={{ display: "block" }}>{label.hint}</span>
        </span>
      </span>
    </span>
  );
}
