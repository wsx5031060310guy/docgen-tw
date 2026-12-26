import type { StoredContract } from "@/lib/contract-store";
import { byParty, creatorPartyOf, withCreatorParty } from "@/lib/contract-party";
import { formatTaipeiTime, todayMinguo } from "@/lib/numberToChinese";
import type { PdfInput } from "@/lib/pdf/render";

export function pdfInputFor(c: StoredContract): PdfInput {
  // 沒填簽約日期就用簽署日，否則 PDF 會印成下載當天；只補在這份資料，不改合約。
  const values = String(c.values?.sign_date ?? "").trim()
    ? c.values
    : { ...c.values, sign_date: todayMinguo(c.senderSignedAt ?? c.createdAt) };
  const creator = creatorPartyOf(c.values);
  const signature = byParty(creator, c.senderSignatureUrl, c.recipientSignatureUrl);
  const audit = byParty(
    creator,
    c.senderSignedAt
      ? `${formatTaipeiTime(c.senderSignedAt)}　IP ${c.senderIp || "?"}　#${c.senderSignatureHash || ""}`
      : null,
    c.recipientSignedAt
      ? `${formatTaipeiTime(c.recipientSignedAt)}　IP ${c.recipientIp || "?"}　#${c.recipientSignatureHash || ""}`
      : null,
  );
  // PDF 把 sender 印在甲方欄、recipient 印在乙方欄；建立者是乙方時在這裡換邊，姓名不換。
  return {
    contractId: c.id,
    templateId: c.templateId,
    values: creator === "b" ? withCreatorParty(values, "a") : values,
    senderSignatureUrl: signature.a,
    recipientSignatureUrl: signature.b,
    senderAudit: audit.a,
    recipientAudit: audit.b,
  };
}
