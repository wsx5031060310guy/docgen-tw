import type { Locale } from "@/lib/i18n/dict";

const zh = {
  metadataSuffix: "電子簽署", metadataNotFound: "合約不存在 · DocGen TW",
  topbarHome: "DocGen TW 首頁", topbarTitle: "電子簽署", topbarTrust: "SSL · 電子簽章法 §4", readingProgress: "合約閱讀進度",
  stepRead: "閱讀合約", stepDetails: "填寫資料", stepSign: "簽名送出",
  heading: "請簽署這份合約", desktopDescription: "閱讀左側合約，填寫資料並親筆簽名；完成後正式版 PDF 會寄給雙方。", mobileDescription: "閱讀下方合約，填寫資料並親筆簽名；完成後正式版 PDF 會寄給雙方。",
  senderBefore: "由 ", senderAfter: " 寄送", pending: "等候你簽署",
  legalNotice: "簽署即代表你已詳閱本合約全部條款並同意接受拘束。系統將自動留存你的 IP 位址、簽署時間戳記及簽名圖檔雜湊值，依《電子簽章法》第 4、9 條，與紙本簽署具同等效力。",
  governingLanguage: "",
  errorHeading: "無法開啟簽署頁", missingToken: "簽署連結缺少 token。請向發送方索取完整連結。", loadFailed: "無法載入合約：", checkLink: "請確認連結是否完整或已過期。", invalidLink: "簽署連結無效，或找不到這份合約。",
  signMissing: "請先在簽名板簽名", emailInvalid: "請填寫有效的電子郵件，簽署完成通知將寄到此信箱", submitFailed: "簽署失敗", pdfFailed: "PDF 下載失敗，請改用「在瀏覽器開啟」。",
  notSigned: "剛才網路不穩，簽名還沒有送出成功。你的簽名還在，請再按一次『正式簽署』。",
  statusUnknown: "目前連不上網路，還不確定有沒有簽成功。連上網路後按『重新確認』。",
  recheck: "重新確認", rechecking: "確認中…",
  successStampFirst: "簽署", successStampSecond: "完成", successHeading: "合約已雙方簽署完成", successCopy: "正式版 PDF 已附在完成通知信寄到雙方信箱；也可在此下載，或日後再開這個連結下載。", sentTo: "已寄至 ", generatingPdf: "產生 PDF 中…", downloadPdf: "下載 PDF", pdfHint: "產生 PDF 約需數秒", openBrowser: "在瀏覽器開啟", home: "回首頁", contractNumber: "合約編號 #", signedAt: "簽署時間 ",
  signing: "簽署中…", signNow: "正式簽署", irrevocable: "送出後即完成簽署，不可撤回", signFirst: "完成親筆簽名後即可送出",
  fullContract: "合約全文 · 約 ", readingMinutes: " 分鐘閱讀", preview: "合約預覽 · ", clauseCount: " 條 · ", lawCount: " 法令依據",
  previewAria: "合約預覽", draftPdf: "下載草稿 PDF", collapse: "收合", expand: "展開全文", detailsAria: "簽署資料", nameLabel: "姓名／公司", namePlaceholder: "請輸入", nameHint: "將顯示於合約乙方簽署欄", nameHintPartyA: "將顯示於合約甲方簽署欄", emailLabel: "電子郵件", emailHint: "簽署完成通知與正式版 PDF 會寄到這裡", signatureLabel: "親筆簽名",
  sheetTitle: "親筆簽名", sheetDescription: "用手指在框內簽名；建議將手機橫放，字會比較好寫", sheetPortraitHint: "橫放手機可獲得更大簽名區", sheetCancel: "取消", sheetClear: "清除", sheetConfirm: "確定使用這個簽名", canvasSuffix: "畫布",
} as const;

const en: { [K in keyof typeof zh]: string } = {
  metadataSuffix: "E-signature", metadataNotFound: "Contract not found · DocGen TW",
  topbarHome: "DocGen TW home", topbarTitle: "E-signature", topbarTrust: "SSL · E-Sign Act §4", readingProgress: "Contract reading progress",
  stepRead: "Read contract", stepDetails: "Enter details", stepSign: "Sign and submit",
  heading: "Please sign this contract", desktopDescription: "Read the contract on the left, enter your details, and sign by hand. The final PDF will then be emailed to both parties.", mobileDescription: "Read the contract below, enter your details, and sign by hand. The final PDF will then be emailed to both parties.",
  senderBefore: "Sent by ", senderAfter: "", pending: "Awaiting your signature",
  legalNotice: "By signing, you confirm that you have read all the terms of this contract and agree to be bound by them. The system will automatically retain your IP address, signing timestamp, and a hash of your signature image. Under Articles 4 and 9 of the Electronic Signatures Act, this has the same effect as signing a paper contract.",
  governingLanguage: "The contract is generated in Traditional Chinese, which is the governing language. English text on this page is for reference only.",
  errorHeading: "Can't open the signing page", missingToken: "This signing link is missing a token. Ask the sender for the complete link.", loadFailed: "Unable to load the contract: ", checkLink: "Check whether the link is complete or has expired.", invalidLink: "The signing link is invalid or the contract could not be found.",
  signMissing: "Sign in the signature box first.", emailInvalid: "Enter a valid email address for the signing confirmation.", submitFailed: "Signing failed", pdfFailed: "The PDF download failed. Try opening it in your browser.",
  notSigned: "The connection was unstable and your signature was not submitted. Your signature is still here. Please press “Sign contract” again.",
  statusUnknown: "We can't reach the network, so we don't know yet whether your signature went through. Once you're back online, press “Check again”.",
  recheck: "Check again", rechecking: "Checking…",
  successStampFirst: "Signing", successStampSecond: "complete", successHeading: "Both parties have signed the contract", successCopy: "The final PDF has been attached to the completion email sent to both parties. You can also download it here or use this link later.", sentTo: "Sent to ", generatingPdf: "Generating PDF…", downloadPdf: "Download PDF", pdfHint: "Generating the PDF may take a few seconds", openBrowser: "Open in browser", home: "Home", contractNumber: "Contract #", signedAt: "Signed at ",
  signing: "Signing…", signNow: "Sign contract", irrevocable: "Submission completes the signature and cannot be withdrawn", signFirst: "Add your handwritten signature to submit",
  fullContract: "Full contract · About ", readingMinutes: " min read", preview: "Contract preview · ", clauseCount: " clauses · ", lawCount: " legal references",
  previewAria: "Contract preview", draftPdf: "Download draft PDF", collapse: "Collapse", expand: "Expand full text", detailsAria: "Signing details", nameLabel: "Name / company", namePlaceholder: "Enter a name", nameHint: "Shown in Party B's signature field", nameHintPartyA: "Shown in Party A's signature field", emailLabel: "Email", emailHint: "The signing confirmation and final PDF will be sent here", signatureLabel: "Handwritten signature",
  sheetTitle: "Handwritten signature", sheetDescription: "Sign with your finger inside the box. Turn your phone sideways for more space.", sheetPortraitHint: "Turn your phone sideways for a larger signing area", sheetCancel: "Cancel", sheetClear: "Clear", sheetConfirm: "Use this signature", canvasSuffix: " canvas",
};

export const contractSignStrings: Record<Locale, { [K in keyof typeof zh]: string }> = { "zh-Hant": zh, en };

const knownErrors: Record<string, string> = {
  "Invalid JSON": "Invalid JSON.",
  "缺少 token 或簽名": "A token or signature is missing.",
  "電子郵件格式不正確": "The email address is invalid.",
  "簽署連結無效或已過期": "The signing link is invalid or has expired.",
  "本合約已完成簽署": "This contract has already been signed.",
  "invalid token or contract": "The signing link is invalid or the contract could not be found.",
};

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
export function englishSignError(error: unknown, status: number): string {
  const message = typeof error === "string" ? error.trim() : "";
  if (message && Object.prototype.hasOwnProperty.call(knownErrors, message)) return knownErrors[message];
  if (message && !CJK.test(message)) return message;
  return `Signing failed (HTTP ${status}). Please try again.`;
}

/** 伺服器拒絕簽署時給人看的原因；認不得的文字改用固定說明，不把程式訊息顯示出來。 */
export function signRejectedText(error: unknown, status: number, locale: Locale): string {
  const message = typeof error === "string" ? error.trim() : "";
  if (message === "invalid token or contract") return contractSignStrings[locale].invalidLink;
  if (locale === "en") {
    return englishSignError(Object.prototype.hasOwnProperty.call(knownErrors, message) ? message : null, status);
  }
  return CJK.test(message) ? message : contractSignStrings[locale].submitFailed;
}
