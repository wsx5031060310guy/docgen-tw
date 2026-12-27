"use client";

import type { ChangeEvent } from "react";
import { Icon } from "./Icon";
import type { Template, Values } from "@/lib/templates";
import { hasPastDateHint, pastDateHint } from "@/lib/past-date-hint";
import { hasPaymentPercentHint, paymentPercentTotal } from "@/lib/contract-number-check";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { contractNewStrings } from "@/lib/i18n/pages/contract-new";
import { getEnglishTemplateField, getEnglishTemplateGroup, getEnglishTemplateOption } from "@/lib/i18n/template-fields-en";

export type ContractFieldGroups = Record<string, Template["fields"]>;

export function ContractFormFields({
  template,
  groups,
  values,
  errors,
  onChange,
  locale = DEFAULT_LOCALE,
}: {
  template: Template;
  groups: ContractFieldGroups;
  values: Values;
  errors: Record<string, string>;
  onChange: (fieldId: string, value: string) => void;
  locale?: Locale;
}) {
  const t = contractNewStrings[locale];
  return (
    <div className="dg-contract-fields">
      {Object.entries(groups).map(([groupId, fields]) => (
        <fieldset className="dg-newcontract-fieldset dg-contract-field-group" key={groupId}>
          <legend className="dg-contract-field-group__legend">
            {locale === "en" ? getEnglishTemplateGroup(template.id, groupId, template.groups[groupId] || groupId) : template.groups[groupId] || groupId}
          </legend>
          <div className="dg-fields-2col">
            {fields.map((field) => {
              const inputId = `contract-field-${field.id}`;
              const errorId = `${inputId}-error`;
              const error = errors[field.id];
              const hintId = `${inputId}-hint`;
              const paymentTotal = paymentPercentTotal(template.id, field.id, values[field.id]);
              const hint = paymentTotal === undefined
                ? pastDateHint(field.id, values[field.id], locale)
                : `${t.paymentTotalBefore}${paymentTotal}${t.paymentTotalAfter}`;
              const sharedProps = {
                id: inputId,
                value: values[field.id] || "",
                onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
                  onChange(field.id, event.target.value),
                "aria-invalid": error ? (true as const) : undefined,
                "aria-describedby": [error && errorId, hint && hintId].filter(Boolean).join(" ") || undefined,
              };

              return (
                <div className={`field${field.span === 2 ? " dg-field-span-2" : ""}`} key={field.id}>
                  <label className="field-label" htmlFor={inputId}>
                    {locale === "en" ? getEnglishTemplateField(template.id, field.id, "label", field.label) : field.label}
                    {field.required && (
                      <>
                        <span className="field-required" aria-hidden="true">*</span>
                        <span className="dg-visually-hidden">{t.required}</span>
                      </>
                    )}
                  </label>
                  {field.type === "textarea" ? (
                    <textarea
                      {...sharedProps}
                      className={`textarea${error ? " error" : ""}`}
                      placeholder={locale === "en" && field.placeholder ? getEnglishTemplateField(template.id, field.id, "placeholder", field.placeholder) : field.placeholder}
                      rows={3}
                    />
                  ) : field.type === "select" ? (
                    <select {...sharedProps} className={`select${error ? " error" : ""}`}>
                      {field.options?.map((option) => (
                        <option key={option.value} value={option.value}>{locale === "en" ? getEnglishTemplateOption(template.id, field.id, option.value, option.label) : option.label}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      {...sharedProps}
                      className={`input${error ? " error" : ""}`}
                      type={field.type === "number" || field.type === "date" ? field.type : "text"}
                      inputMode={field.type === "number" ? "decimal" : undefined}
                      step={field.type === "number" ? "any" : undefined}
                      placeholder={locale === "en" && field.placeholder ? getEnglishTemplateField(template.id, field.id, "placeholder", field.placeholder) : field.placeholder}
                    />
                  )}
                  {error && (
                    <span className="field-error" id={errorId}>
                      <Icon name="alert" size={11} />{error}
                    </span>
                  )}
                  {/* 容器先放著，提醒出現時螢幕報讀器才會唸；沒有提醒時不佔版面。 */}
                  {(hasPastDateHint(field.id) || hasPaymentPercentHint(template.id, field.id)) && (
                    <span
                      className={hint ? "field-help" : "dg-visually-hidden"}
                      style={hint ? { color: "var(--state-warning-ink)" } : undefined}
                      id={hintId}
                      role="status"
                    >
                      {hint}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
