import type { Locale } from "@/lib/i18n/dict";

const zh = {
  governingLanguage: "", detailTitle: "合約詳情", backCases: "返回案件", addMilestone: "新增追蹤項目", casePrefix: "案件：", assignCase: "指派到案件", versions: "版本紀錄",
  partyA: "甲方：", partyB: "乙方：", created: "建立：", loadingContract: "合約載入中", loadingContractHelp: "正在取得合約、簽署與追蹤資料。", contractError: "無法讀取合約", readFailed: "讀取失敗：", reload: "重新載入", reloadFailed: "重新讀取失敗：", showingOld: "。目前顯示上次取得的資料。", reloadShort: "重新讀取", signatureSummary: "簽署摘要", partyASignature: "甲方簽署", partyBSignature: "乙方簽署", signatureHash: "簽名雜湊 #", unsigned: "尚未簽署", singlePartyNote: "這份文件由你單方寄出，簽名後就完成，不需要對方簽名。", downloadPdf: "下載 PDF", pdfUnavailable: "暫時無法取得 PDF，請重新讀取。", inviteTitle: "邀請簽署", inviteHelp: "複製連結自行傳送，或由系統寄出邀請信。", signLink: "簽署連結", loading: "載入中…", copyLink: "複製連結", inviteEmailHelp: "對方會收到含簽署連結的邀請信", sending: "寄送中…", sendInvite: "寄出邀請", sentTo: "已寄至 ", milestones: "追蹤項目", itemCount: " 項", itemSingular: " 項", statusNotDone: "。狀態未標示為完成。", reloadStatus: "重新讀取狀態", noMilestones: "尚無付款 / 交付追蹤。", freelanceHint: " 提示：本合約可從付款條件自動產生 milestone。", done: "已完成", overdueBefore: "逾 ", remainingBefore: "剩 ", days: " 日", reminderTitle: "從本逾期項目自動產生催款通知書", reminder: "催款", updating: "更新中…", complete: "完成", risk: "風險檢查",
  copyMissing: "複製失敗：目前沒有可用的簽署連結", copied: "簽署連結已複製", copyFailed: "複製失敗，請手動選取連結", signUrlFailed: "無法取得簽署連結：", milestoneUpdateFailed: "無法更新追蹤項目：",
  versionsBack: "返回合約", versionsHelp: "每次修改條款都會快照前一版於此。已雙簽合約不可再修改，請改建立新合約。", loadingVersions: "版本載入中", loadingVersionsHelp: "正在取得歷史版本與目前內容。", versionsError: "無法讀取版本紀錄", versionsUnavailable: "無法查看版本紀錄", versionsUnavailableHelp: "找不到合約，或你沒有查看此合約版本的權限。", backContracts: "返回合約列表", noVersions: "尚無歷史版本", noVersionsHelp: "修改合約欄位後，系統會將舊版快照保留於此。", comparison: "版本比較", history: "歷史版本", selected: "已選取", current: "目前版本", changes: " 處變動", changeSingular: " 處變動", chooseVersion: "請選擇歷史版本", noChanges: "此版本與目前內容相同。", removed: "移除", added: "新增", versionsHttp: "版本紀錄 HTTP ", contractHttp: "合約資料 HTTP ",
  modalCloseMilestone: "關閉新增追蹤項目對話框", cancel: "取消", creating: "建立中…", create: "建立", kind: "類型", milestoneName: "項目名稱", milestonePlaceholder: "例：頭期款 30%", dueDate: "到期日", amountOptional: "金額（NT$，可空白）", noteOptional: "備註（可空白）", nameRequired: "請輸入項目名稱", dateRequired: "請選擇到期日", paymentHint: "客戶應給付款項", deliveryHint: "我方應交付成果", renewalHint: "合約到期續約日", customHint: "自訂事項", modalCloseCase: "關閉指派到案件對話框", unassign: "取消指派", processing: "處理中…", confirmAssign: "確認指派", chooseCase: "選擇現有案件", loadingCases: "載入案件中…", casesError: "無法載入案件：", noCases: "尚無案件，可在下方建立新案件。", newCase: "或建立新案件", caseName: "案件名稱", createAndAssign: "建立並指派",
  milestoneStatus: { PENDING: "待辦", DONE: "已完成", OVERDUE: "逾期", CANCELLED: "已取消" }, milestoneKind: { PAYMENT: "付款", DELIVERY: "交付", RENEWAL: "續約", CUSTOM: "其他" }, signingStatus: { UNSIGNED: "未簽", SENDER_SIGNED: "僅甲方簽", AWAITING_RECIPIENT: "待乙方簽", FULLY_SIGNED: "已雙簽" },
  // 建立者是乙方時要換邊的狀態
  signingStatusCreatorB: { SENDER_SIGNED: "僅乙方簽", AWAITING_RECIPIENT: "待甲方簽" },
} as const;

const en: { [K in keyof typeof zh]: typeof zh[K] extends string ? string : { [V in keyof typeof zh[K]]: string } } = {
  governingLanguage: "The contract is generated in Traditional Chinese, which is the governing language. English text on this page is for reference only.", detailTitle: "Contract Details", backCases: "Back to Cases", addMilestone: "Add Milestone", casePrefix: "Case: ", assignCase: "Assign to Case", versions: "Version History",
  partyA: "Party A: ", partyB: "Party B: ", created: "Created: ", loadingContract: "Loading contract", loadingContractHelp: "Getting contract, signatures, and milestones.", contractError: "Could not load contract", readFailed: "Load failed: ", reload: "Reload", reloadFailed: "Reload failed: ", showingOld: ". Showing the last available data.", reloadShort: "Reload", signatureSummary: "Signature Summary", partyASignature: "Party A Signature", partyBSignature: "Party B Signature", signatureHash: "Signature hash #", unsigned: "Not signed yet", singlePartyNote: "You are sending this document on your own. It is complete once you sign, and the other party does not need to sign.", downloadPdf: "Download PDF", pdfUnavailable: "The PDF is not available right now. Please reload.", inviteTitle: "Invite to Sign", inviteHelp: "Copy and share the link yourself, or send an invitation email.", signLink: "Signing Link", loading: "Loading…", copyLink: "Copy Link", inviteEmailHelp: "The recipient will receive an email with the signing link.", sending: "Sending…", sendInvite: "Send Invitation", sentTo: "Sent to ", milestones: "Milestones", itemCount: " items", itemSingular: " item", statusNotDone: ". Status was not marked complete.", reloadStatus: "Reload Status", noMilestones: "No payment or delivery milestones yet.", freelanceHint: " Tip: You can create milestones from this contract's payment terms.", done: "Completed", overdueBefore: "Overdue ", remainingBefore: "Due in ", days: " days", reminderTitle: "Create a payment reminder from this overdue milestone", reminder: "Payment Reminder", updating: "Updating…", complete: "Complete", risk: "Risk Check",
  copyMissing: "Could not copy: no signing link is available", copied: "Signing link copied", copyFailed: "Could not copy. Select the link manually.", signUrlFailed: "Could not get signing link: ", milestoneUpdateFailed: "Could not update milestone: ",
  versionsBack: "Back to Contract", versionsHelp: "Each edit saves a snapshot of the previous terms here. A contract signed by both parties cannot be edited; create a new contract instead.", loadingVersions: "Loading versions", loadingVersionsHelp: "Getting previous versions and current content.", versionsError: "Could not load version history", versionsUnavailable: "Version history unavailable", versionsUnavailableHelp: "The contract was not found, or you do not have permission to view its versions.", backContracts: "Back to Contracts", noVersions: "No previous versions", noVersionsHelp: "After you edit contract fields, the previous version is saved here.", comparison: "Version Comparison", history: "Previous Versions", selected: "Selected", current: "Current Version", changes: " changes", changeSingular: " change", chooseVersion: "Select a previous version", noChanges: "This version matches the current content.", removed: "Removed", added: "Added", versionsHttp: "Version history HTTP ", contractHttp: "Contract data HTTP ",
  modalCloseMilestone: "Close Add Milestone dialog", cancel: "Cancel", creating: "Creating…", create: "Create", kind: "Type", milestoneName: "Milestone Name", milestonePlaceholder: "Example: 30% deposit", dueDate: "Due Date", amountOptional: "Amount (NT$, optional)", noteOptional: "Note (optional)", nameRequired: "Enter a milestone name", dateRequired: "Choose a due date", paymentHint: "Payment owed by the client", deliveryHint: "Work to deliver", renewalHint: "Contract renewal date", customHint: "Custom milestone", modalCloseCase: "Close Assign to Case dialog", unassign: "Remove from Case", processing: "Processing…", confirmAssign: "Confirm Assignment", chooseCase: "Choose an Existing Case", loadingCases: "Loading cases…", casesError: "Could not load cases: ", noCases: "No cases yet. You can create one below.", newCase: "Or Create a New Case", caseName: "Case Name", createAndAssign: "Create and Assign",
  milestoneStatus: { PENDING: "Pending", DONE: "Completed", OVERDUE: "Overdue", CANCELLED: "Cancelled" }, milestoneKind: { PAYMENT: "Payment", DELIVERY: "Delivery", RENEWAL: "Renewal", CUSTOM: "Other" }, signingStatus: { UNSIGNED: "Unsigned", SENDER_SIGNED: "Party A Signed", AWAITING_RECIPIENT: "Awaiting Party B", FULLY_SIGNED: "Both Signed" },
  signingStatusCreatorB: { SENDER_SIGNED: "Party B Signed", AWAITING_RECIPIENT: "Awaiting Party A" },
};

export const contractDetailStrings: Record<Locale, typeof en> = { "zh-Hant": zh, en };

export function localizeSignUrl(locale: Locale, signUrl: string, origin: string): string {
  if (locale !== "en" || !signUrl.trim()) return signUrl;
  try {
    const parsed = new URL(signUrl);
    if (parsed.origin !== origin || !/^\/contracts\/[^/]+\/sign$/.test(parsed.pathname)) return signUrl;
    const prefix = signUrl.match(/^https?:\/\/[^/?#]+/i)?.[0];
    if (!prefix) return signUrl;
    return prefix + "/en" + signUrl.slice(prefix.length);
  } catch {
    return signUrl;
  }
}

export function contractDate(value: string, locale: Locale, withTime = false): string {
  if (locale === "en" && (!value || !value.trim())) return "—";
  const date = new Date(value);
  if (locale === "en" && Number.isNaN(date.getTime())) return "—";
  if (locale !== "en") return withTime ? date.toLocaleString("zh-Hant") : date.toLocaleDateString("zh-Hant");
  return new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", year: "numeric", month: "short", day: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) }).format(date);
}
