"use client";

import { useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { pageText } from "@/lib/i18n/pages/checkout-settings";
import { Footer } from "@/components/Footer";
import { Icon } from "@/components/Icon";
import { PlanCard, type Plan } from "@/components/PlanCard";
import { TopNav } from "@/components/TopNav";

function plans(locale: Locale): Plan[] {
  const t = (key: Parameters<typeof pageText>[1]) => pageText(locale, key);
  return [
    {
      code: "pro", tag: "Pro", name: t("checkout.proName"),
      tagline: t("checkout.proTagline"),
      price: "299", unit: t("checkout.proUnit"), cta: t("checkout.proCta"),
      features: [
        t("checkout.proFeature1"),
        t("checkout.proFeature2"),
        t("checkout.proFeature3"),
        t("checkout.proFeature4"),
        t("checkout.proFeature5"),
      ],
    },
    {
      code: "pack", tag: "Pack", name: t("checkout.packName"),
      tagline: t("checkout.packTagline"),
      price: "499", unit: t("checkout.packUnit"), cta: t("checkout.packCta"),
      features: [
        t("checkout.packFeature1"),
        t("checkout.packFeature2"),
        t("checkout.packFeature3"),
        t("checkout.packFeature4"),
        t("checkout.packFeature5"),
      ],
    },
  ];
}

function paymentMethods(locale: Locale) {
  return ["NewebPay", "Visa", "Master", "JCB", "7-11", pageText(locale, "checkout.paymentFamily")];
}
function trustItems(locale: Locale) {
  return [
    { icon: "lock", text: pageText(locale, "checkout.trust1") },
    { icon: "shieldCheck", text: pageText(locale, "checkout.trust2") },
    { icon: "scale", text: pageText(locale, "checkout.trust3") },
  ];
}
function faqs(locale: Locale) {
  const t = (key: Parameters<typeof pageText>[1]) => pageText(locale, key);
  return [
    [t("checkout.faq1q"), t("checkout.faq1a")],
    [t("checkout.faq2q"), t("checkout.faq2a")],
    [t("checkout.faq3q"), t("checkout.faq3a")],
    [t("checkout.faq4q"), t("checkout.faq4a")],
    [t("checkout.faq5q"), t("checkout.faq5a")],
  ];
}

export default function CheckoutPage() {
  const locale: Locale = (usePathname() ?? "").match(/^\/en(\/|$)/) ? "en" : DEFAULT_LOCALE;
  const t = (key: Parameters<typeof pageText>[1]) => pageText(locale, key);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const submissionLocked = useRef(false);

  async function pay(planCode: string) {
    if (submissionLocked.current) return;
    setEmailError(null);
    setOrderError(null);
    const normalizedEmail = email.trim();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail)) {
      setEmailError(t("checkout.invalidEmail"));
      emailRef.current?.focus();
      return;
    }

    submissionLocked.current = true;
    setSubmitting(planCode);
    try {
      const response = await fetch("/api/payment/newebpay/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan: planCode, email: normalizedEmail }),
      });
      const result = await response.json().catch(() => null) as {
        endpoint?: string;
        params?: Record<string, string>;
        error?: string;
      } | null;
      if (!response.ok) throw new Error(result?.error || `HTTP ${response.status}`);
      if (!result?.endpoint || !result.params) throw new Error(t("checkout.incompleteGateway"));

      const form = document.createElement("form");
      form.method = "POST";
      form.action = result.endpoint;
      Object.entries(result.params).forEach(([key, value]) => {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = key;
        input.value = value;
        form.appendChild(input);
      });
      document.body.appendChild(form);
      form.submit();
    } catch (error) {
      setOrderError(`${t("checkout.orderFailed")}${(error as Error).message}`);
      submissionLocked.current = false;
      setSubmitting(null);
    }
  }

  return (
    <>
      <TopNav />
      <main className="page paper-bg">
        <div className="dg-page-shell dg-checkout-page">
          <header className="dg-checkout-header">
            <div className="dg-eyebrow">{t("checkout.eyebrow")}</div>
            <h1 className="dg-page-title">{t("checkout.title")}</h1>
            <p className="dg-body dg-checkout-intro">
              {t("checkout.introBeforeCount")}<strong>{locale === "en" ? "3" : "3 份"}</strong>{t("checkout.introAfterCount")}
              <strong>{t("checkout.introProvider")}</strong>{t("checkout.introAfterProvider")}<strong>{t("checkout.noRenewal")}</strong>{t("checkout.introEnd")}
            </p>
            <div className="field dg-checkout-email-field">
              <label className="field-label" htmlFor="checkout-email">{t("checkout.emailLabel")}</label>
              <input
                ref={emailRef}
                id="checkout-email"
                className="input"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-describedby={`checkout-email-help${emailError ? " checkout-email-error" : ""}`}
                aria-invalid={Boolean(emailError) || undefined}
              />
              <p id="checkout-email-help" className="field-help">{t("checkout.emailHelp")}</p>
              {emailError && (
                <div id="checkout-email-error" className="field-error" role="alert">
                  <Icon name="alert" size={12} />{emailError}
                </div>
              )}
            </div>
          </header>

          <section className="dg-section dg-checkout-plans" aria-labelledby="checkout-plans-title">
            <h2 id="checkout-plans-title" className="dg-section-title">{t("checkout.plansTitle")}</h2>
            {orderError && (
              <div className="dg-notice dg-notice--error dg-checkout-error" role="alert">
                <Icon name="alertOctagon" size={14} />
                <span>{orderError}{t("checkout.orderRetry")}</span>
              </div>
            )}
            <div className="dg-checkout-grid">
              {plans(locale).map((plan, index) => (
                <PlanCard
                  key={plan.code}
                  plan={plan}
                  featuredLabel={t("checkout.featured")}
                  featured={index === 1}
                  busy={submitting === plan.code}
                  disabled={submitting !== null && submitting !== plan.code}
                  onSelect={() => void pay(plan.code)}
                />
              ))}
            </div>
          </section>

          <section className="card dg-card-body dg-payment-bar dg-checkout-payment" aria-labelledby="checkout-payment-title">
            <div>
              <h2 id="checkout-payment-title" className="dg-subsection-title">{t("checkout.paymentTitle")}</h2>
              <ul className="dg-checkout-payment-methods" aria-label={t("checkout.paymentAria")}>
                {paymentMethods(locale).map((method) => <li key={method}>{method}</li>)}
              </ul>
            </div>
            <ul className="dg-checkout-trust" aria-label={t("checkout.trustAria")}>
              {trustItems(locale).map((item) => (
                <li key={item.text}><Icon name={item.icon} size={13} />{item.text}</li>
              ))}
            </ul>
          </section>

          <section className="dg-section dg-checkout-faq" aria-labelledby="checkout-faq-title">
            <h2 id="checkout-faq-title" className="dg-section-title">{t("checkout.faqTitle")}</h2>
            <div className="dg-faq-grid">
              {faqs(locale).map(([question, answer]) => (
                <article key={question} className="card dg-card-body dg-checkout-faq-card">
                  <div className="dg-checkout-faq-heading">
                    <Icon name="info" size={14} />
                    <h3 className="dg-subsection-title">{question}</h3>
                  </div>
                  <p className="dg-text-secondary">{answer}</p>
                </article>
              ))}
            </div>
          </section>
        </div>
        <Footer locale={locale} />
      </main>
    </>
  );
}
