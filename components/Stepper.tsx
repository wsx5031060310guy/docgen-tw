"use client";
import { Icon } from "./Icon";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { contractNewStrings } from "@/lib/i18n/pages/contract-new";

export function Stepper({ steps, current, locale = DEFAULT_LOCALE }: { steps: string[]; current: number; locale?: Locale }) {
  return (
    <ol className="stepper" aria-label={contractNewStrings[locale].progress}>
      {steps.map((s, i) => (
        <li
          className="stepper-group"
          key={i}
          aria-current={i === current ? "step" : undefined}
        >
          <div className={`stepper-item ${i === current ? "active" : i < current ? "done" : ""}`}>
            <span className="stepper-dot">{i < current ? <Icon name="check" size={12} /> : i + 1}</span>
            <span className="stepper-label">{s}</span>
          </div>
          {i < steps.length - 1 && (
            <span className={`stepper-line ${i < current ? "done" : ""}`} aria-hidden="true" />
          )}
        </li>
      ))}
    </ol>
  );
}
