import type { StoredContract } from "@/lib/contract-store";
import { formatTaipeiTime, todayMinguo } from "@/lib/numberToChinese";
import type { PdfInput } from "@/lib/pdf/render";

export function pdfInputFor(c: StoredContract): PdfInput {
  // 沒填簽約日期就用簽署日，否則 PDF 會印成下載當天；只補在這份資料，不改合約。
  const values = String(c.values?.sign_date ?? "").trim()
    ? c.values
    : { ...c.values, sign_date: todayMinguo(c.senderSignedAt ?? c.createdAt) };
  return {
    contractId: c.id,
    templateId: c.templateId,
    values,
    senderSignatureUrl: c.senderSignatureUrl,
    recipientSignatureUrl: c.recipientSignatureUrl,
    senderAudit: c.senderSignedAt
      ? `${formatTaipeiTime(c.senderSignedAt)}　IP ${c.senderIp || "?"}　#${c.senderSignatureHash || ""}`
      : null,
    recipientAudit: c.recipientSignedAt
      ? `${formatTaipeiTime(c.recipientSignedAt)}　IP ${c.recipientIp || "?"}　#${c.recipientSignatureHash || ""}`
      : null,
  };
}
