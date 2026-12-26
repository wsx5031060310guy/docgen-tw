"use client";
import React from "react";
import { FrozenDocumentContext } from "./FrozenDocument";
import { LegalBasisChip } from "./LegalBasisChip";
import { parseContractBody } from "@/lib/contract-body";
import type { FrozenDocument } from "@/lib/frozen-document";
import { buildContractDocument, type Template, type Values } from "@/lib/templates";
import { todayMinguo } from "@/lib/numberToChinese";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/dict";
import { contractNewStrings, signaturePartyLabel } from "@/lib/i18n/pages/contract-new";

const ZH_NUM = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十"];
const numberToZh = (n: number) => ZH_NUM[n] || String(n);

function renderClause(text: string) {
  const parts = text.split(/(__+)/g);
  return parts.map((p, i) =>
    /^_+$/.test(p) ? (
      <span key={i} style={{ color: "#bba892", borderBottom: "1px dotted #c4b89e", padding: "0 2px" }}>

      </span>
    ) : (
      <React.Fragment key={i}>{p}</React.Fragment>
    )
  );
}

function renderCustomBody(body: string) {
  const blocks = parseContractBody(body);
  const firstHeadingIndex = blocks.findIndex((block) => block.kind === "heading");

  return blocks.map((block, index) => {
    if (block.kind === "blank") return <div key={index} style={{ height: 10 }} />;
    if (block.kind === "heading") {
      return (
        <h3
          key={index}
          style={{
            borderLeft: "3px solid #c8b892",
            fontFamily: "var(--font-serif)",
            fontSize: 15,
            fontWeight: 700,
            letterSpacing: "0.04em",
            margin: index === firstHeadingIndex ? "0 0 6px" : "18px 0 6px",
            paddingLeft: 10,
          }}
        >
          {renderClause(block.text)}
        </h3>
      );
    }
    if (block.kind === "item") {
      return (
        <p key={index} style={{ margin: "0 0 4px", paddingLeft: "1.6em", textIndent: "-1.6em" }}>
          {renderClause(block.text)}
        </p>
      );
    }
    if (block.kind === "indent") {
      return (
        <p key={index} style={{ margin: "0 0 2px", paddingLeft: "2.6em" }}>
          {renderClause(block.text)}
        </p>
      );
    }
    return <p key={index} style={{ margin: "0 0 4px" }}>{renderClause(block.text)}</p>;
  });
}

export function ContractPreview({
  template,
  values,
  sigA,
  sigB,
  signedA,
  signedB,
  paper = true,
  draft = false,
  stamp = true,
  scale = 1,
  locale = DEFAULT_LOCALE,
}: {
  template: Template;
  values: Values;
  sigA?: string;
  sigB?: string;
  signedA?: string;
  signedB?: string;
  paper?: boolean;
  draft?: boolean;
  stamp?: boolean;
  scale?: number;
  locale?: Locale;
}) {
  // 簽署頁印建立合約時存下的條文；內文已填好，這裡不可以再填一次。
  const frozen = React.useContext(FrozenDocumentContext);
  const { title, clauses, raw }: FrozenDocument = frozen ?? buildContractDocument(template.id, values);
  const partyA = values.party_a_name || "___________";
  const partyB = values.party_b_name || "___________";
  const hasLongTitle = title.length > 12;
  // 單方文件自己簽過名就完成；規則與 lib/pdf/render.tsx 相同。
  const singlePartySigned = Boolean(template.singleParty && sigA);
  // 對方簽署頁（唯一傳 draft 的地方）的自訂合約標籤由 tests/i18n-contract-sign.test.ts 逐字鎖定，先維持原樣。
  const lockedSignPageLabels = draft && template.id === "custom";
  const signatureParties = [
    { label: lockedSignPageLabels ? "甲方（委任 / 出資方）" : signaturePartyLabel(template, "a"), name: partyA, sig: sigA, signed: signedA },
    { label: lockedSignPageLabels ? "乙方（受任 / 受聘方）" : signaturePartyLabel(template, "b"), name: partyB, sig: sigB, signed: signedB },
  ].slice(0, singlePartySigned && !sigB ? 1 : 2);

  return (
    <div className="dg-contract-wrap" style={{ display: "flex", justifyContent: "center", padding: 24, ...(locale === "en" ? { flexDirection: "column", alignItems: "center" } as const : {}) }}>
      {locale === "en" && <p className="dg-text-secondary" style={{ width: "100%", marginBottom: 16 }}>{contractNewStrings.en.governingLanguage}</p>}
      <div
        className={`dg-contract-paper ${paper ? "paper" : ""}`}
        style={{
          width: 720,
          maxWidth: "100%",
          minHeight: 1020,
          padding: paper ? 56 : "70px 80px 80px",
          boxShadow: paper
            ? "inset 0 1px 0 rgba(255,255,255,.7), 0 24px 48px -24px rgba(20,29,68,.28), 0 2px 6px rgba(20,29,68,.06)"
            : "var(--shadow-md)",
          background: paper ? undefined : "var(--bg-elev)",
          color: paper ? "#1a1612" : "var(--ink)",
          position: "relative",
          transform: `scale(${scale})`,
          transformOrigin: "top center",
          borderRadius: 4,
          fontFamily: paper ? "var(--font-serif)" : "var(--font-sans)",
        }}
      >
        {paper && draft && !singlePartySigned && (
          <div className="dg-contract-draft-watermark" aria-hidden="true">
            DRAFT
          </div>
        )}
        <div style={{ textAlign: "center", marginBottom: 36, paddingBottom: 20, borderBottom: "1px solid rgba(0,0,0,0.12)" }}>
          <div style={{ fontSize: 11, letterSpacing: "0.3em", color: "#856b4a", marginBottom: 8 }}>
            DOCGEN TW · 電子契約
          </div>
          <h1 className={hasLongTitle ? "dg-sign-preview-title-long" : "dg-sign-preview-title-short"} style={{ fontSize: hasLongTitle ? 24 : 30, fontFamily: "var(--font-serif)", letterSpacing: hasLongTitle ? "0.04em" : "0.18em", margin: 0 }}>
            {title}
          </h1>
          <div style={{ marginTop: 14, fontSize: 13, color: "#6b5c45" }}>
            {singlePartySigned
              ? `${template.partyRoles.a}　${partyA}　·　${template.partyRoles.b}　${partyB}`
              : <>立契約書人 　 {partyA}　（甲方） 　·　 {partyB}　（乙方）</>}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22, fontSize: 14.5, lineHeight: 1.85 }}>
          {raw !== undefined ? (
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{raw}</div>
          ) : clauses.map((c) => (
            <div key={c.n} style={{ position: "relative" }}>
              <h2 className="dg-contract-clause-title" style={{ fontFamily: "var(--font-serif)", fontSize: 16, fontWeight: 700, margin: "0 0 6px", letterSpacing: "0.06em" }}>
                第 {numberToZh(c.n)} 條　{c.title}
              </h2>
              {template.id === "custom" && c.n === 2 ? (
                <div>{renderCustomBody(c.body)}</div>
              ) : (
                <div style={{ whiteSpace: "pre-wrap", textIndent: "2em" }}>
                  {renderClause(c.body)}
                </div>
              )}
              {c.ref.length > 0 && (
                <div className="row" style={{ gap: 4, flexWrap: "wrap", marginTop: 6, marginLeft: "2em", fontFamily: "var(--font-sans)" }}>
                  <span style={{ fontSize: 11, color: "#9a8868", marginRight: 4 }}>依據</span>
                  {c.ref.map((r) => <LegalBasisChip key={r} code={r} size="sm" />)}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="dg-contract-sigs" style={{ marginTop: 60, paddingTop: 30, borderTop: "1px solid rgba(0,0,0,0.12)", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 50 }}>
          {signatureParties.map((s, i) => (
            <div key={i}>
              <div style={{ fontSize: 12, color: "#9a8868", marginBottom: 8, letterSpacing: "0.05em" }}>{s.label}</div>
              <div style={{ height: 70, borderBottom: "1px solid rgba(0,0,0,0.4)", position: "relative", marginBottom: 6 }}>
                {s.sig ? (
                  <img src={s.sig} alt="signature" style={{ height: "100%", maxWidth: "100%", objectFit: "contain", filter: "contrast(1.1)" }} />
                ) : (
                  <span
                    style={{
                      color: "#c4b89e",
                      fontFamily: "var(--font-italic)",
                      fontStyle: "italic",
                      fontSize: 22,
                      position: "absolute",
                      bottom: 8,
                    }}
                  >
                    signature
                  </span>
                )}
              </div>
              <div style={{ fontSize: 13 }}>{s.name}</div>
              {s.signed && (
                <div style={{ fontSize: 11, color: "#9a8868", marginTop: 4, fontFamily: "var(--font-mono)" }}>
                  {s.signed}
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={{ marginTop: 36, fontSize: 13, color: "#6b5c45", textAlign: "center" }}>
          {singlePartySigned ? "日期" : "立契約書日期"}： {values.sign_date || todayMinguo()}
        </div>

        {stamp && (signedA || signedB) && (
          <div className="stamp" style={{ position: "absolute", right: 60, top: 200, ["--stamp-size" as string]: "120px" }}>
            <div className="stamp-line1">DOCGEN</div>
            <div className="stamp-star">✦</div>
            <div className="stamp-line2">已簽署</div>
          </div>
        )}
      </div>
    </div>
  );
}
