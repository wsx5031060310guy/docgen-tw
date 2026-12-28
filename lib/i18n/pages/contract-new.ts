import type { Locale } from "@/lib/i18n/dict";
import { numberRuleOf, type NumberErrorCode } from "@/lib/contract-number-check";
import { TEMPLATES, getTemplate, type Template } from "@/lib/templates";
import { getEnglishTemplateField } from "@/lib/i18n/template-fields-en";

const zh = {
  governingLanguage: "",
  loading: "載入中…",
  title: "建立新合約",
  draftStatus: "草稿僅保留於目前頁面",
  draftStatusTab: "填寫內容只留在這個分頁，關掉就清除",
  restored: "已帶回你剛剛在這個分頁填的內容；簽名不會保留，需要重簽。",
  clearForm: "清空重填",
  clearConfirm: "要清空這個分頁填過的所有內容嗎？清掉後無法復原。",
  stepTemplate: "選模板", stepDetails: "填資訊", stepSign: "簽名", stepDone: "完成",
  step1Title: "步驟 1 · 選擇合約類型",
  step1Help: "不同類型適用不同民法章節，選錯不影響，後面隨時可換。",
  step2Title: "步驟 2 · 填寫資訊",
  step2HelpBefore: "右側即時更新，未填欄位顯示為灰色虛線，",
  step2HelpBold: "數字會自動轉為國字大寫",
  step2HelpAfter: "。",
  riskHeading: "風險檢查 · Risk Check",
  step3Title: "步驟 3 · 簽署與送出",
  step3Help: "選你是哪一方，在這裡簽名；另一方會收到簽署連結。",
  iAm: "我是",
  step3HelpSingle: "這份文件由你單方寄出，簽名後就完成，不需要對方簽名。",
  signatureLegend: "你的簽名",
  nameMissing: "請先填姓名",
  signaturePending: "尚未簽名", signatureDone: "已簽名，可以按「正式簽署」送出。",
  actions: "建立合約步驟操作", home: "回首頁", previous: "上一步", requiredFields: "請完成必填欄位",
  submitting: "送出中…", nextDetails: "下一步：填寫資訊", nextSign: "下一步：簽署", submit: "正式簽署",
  preview: "即時預覽 · 滾動查看完整合約", clauseCount: " 條", lawCount: " 法令",
  draftInvalid: "草稿連結無效或已過期，你仍可手動填寫。",
  milestonePrefill: "已從逾期項目自動帶入收件人 / 金額 / 原約定到期日。請覆核後送出。",
  milestoneError: "無法載入逾期項目的預填資料。你仍可手動填寫並繼續建立合約。",
  draftUsed: "這份草稿已建立過合約，可到「我的合約」查看。",
  draftPrefill: "已帶入 LINE 機器人產生的草稿，請覆核後簽署。",
  fieldRequired: "此欄位為必填", rateLimit: "依民法 §205，年利率不得逾 16%",
  numberPositive: "要大於 0", numberNegative: "不可以是負數", numberMinMonth: "至少要 1 個月", numberDayOfMonth: "要填 1 到 31 的整數", numberPlain: "請直接填數字，例如 100000",
  fixFields: "請修正標示的欄位",
  paymentTotalBefore: "付款比例加起來是 ", paymentTotalAfter: "%，請確認",
  quotaExceeded: "本月免費額度 (3 份) 已用完。請升級 Pro 方案以解鎖無限合約。",
  submitFailed: "送出失敗",
  aiPrefillBefore: "AI 已填入 ", aiPrefillAfter: " 個欄位，請逐項覆核後再簽署。", aiMissing: " 還缺：", aiMissingEnd: "。",
  progress: "流程進度", chooseTemplate: "選擇合約模板", legalBasis: "此模板適用之法令依據",
  required: "（必填）",
  riskSummaryRedBefore: "偵測到 ", riskSummaryRedAfter: " 項紅燈風險，強烈建議委請律師審閱", riskSummaryYellowBefore: "偵測到 ", riskSummaryYellowAfter: " 項黃燈提示，可自行調整或諮詢律師", riskSummaryGreen: "未發現規則式紅旗，仍建議於重要交易前由律師審閱",
  riskLoading: "分析合約風險中…", riskUnavailable: "風險檢查暫不可用：", riskReloading: "重新分析中…目前先顯示上次結果。", riskReloadFailed: "重新分析失敗：", riskReloadFailedEnd: "。目前顯示上次結果。",
  riskRed: "紅燈", riskYellow: "黃燈", riskGreen: "綠燈", riskTitle: "風險檢查 · ", riskCountRed: "紅 ", riskCountYellow: " · 黃 ", riskDisclaimer: "※ 此檢查為規則式自動分析，僅作風險提示，不構成法律意見。", riskSuggestion: "建議：", riskNone: "未發現符合規則的風險項目。",
  aiUnauthorized: "請重新整理頁面後再試", aiRateLimited: "請求太頻繁，請稍後再試", aiInvalid: "請輸入合約內容", aiUnavailable: "AI 暫時無法解析，請稍後再試或改手動填寫",
  aiMicDenied: "麥克風權限被拒絕，請在瀏覽器設定允許麥克風，或直接打字。", aiParseFailed: "AI 解析失敗", aiTypeMissing: "看不出要哪一種合約，請說清楚類型（例如接案、保密、租賃、借款）。", aiReady: "AI 已完成欄位擷取，請逐項覆核。", aiNetworkError: "連線失敗，請再試一次",
  aiTitle: "AI 一句話產生合約", aiHelp: "打字或按麥克風說話", aiPlaceholder: "例：幫我跟陳設計簽接案合約：品牌識別設計，報酬 12 萬，12/31 交件，簽約付 30%、驗收付 70%", aiShortcut: "按 Cmd/Ctrl + Enter 也可送出。", aiStop: "停止錄音", aiVoice: "語音輸入", aiBusy: "AI 填寫中…", aiFill: "AI 自動填寫", aiExample: "填入範例",
  completeTitle: "合約已建立", completeNumber: "編號 #", completeRequest: "建立請求已完成。", completeRecipient: "甲方資料已送出，乙方仍需透過下方連結完成簽署。", completeNoRecipient: "目前未取得乙方簽署連結，請至合約頁確認後續狀態。", completeTitleSingle: "文件已建立", completeSingle: "文件已完成，請下載 PDF 寄給對方。", completeCertMail: "請下載 PDF，照第五條的步驟到郵局寄出。", completeRecipientLink: "乙方待簽連結", completeNoLink: "未取得乙方簽署連結。這不代表乙方已完成簽署。", completeActions: "合約完成後操作", completeDownload: "下載 PDF", completeNoPdf: "未取得 PDF 所需 token，暫不可下載。", completeCopy: "複製乙方待簽連結", completeCopied: "分享連結已複製。", completeCopyError: "無法複製連結，請手動選取上方網址。", completeOpen: "開啟合約頁（管理 milestone）", completeAttach: "指派到案件", completePreview: "已建立合約預覽",
  completeRecipientB: "乙方資料已送出，甲方仍需透過下方連結完成簽署。", completeNoRecipientB: "目前未取得甲方簽署連結，請至合約頁確認後續狀態。", completeRecipientLinkB: "甲方待簽連結", completeNoLinkB: "未取得甲方簽署連結。這不代表甲方已完成簽署。", completeCopyB: "複製甲方待簽連結",
  signDefault: "在此簽名", signDescription: "滑鼠或觸控均可簽署 · IP 與時間戳將自動留存", signRequired: "必填", signClear: "清除", signImageAlt: "你的簽名", signAgain: "重新簽名", signStart: "點此開始簽名",
} as const;

const en: { [K in keyof typeof zh]: string } = {
  governingLanguage: "The contract is generated in Traditional Chinese, which is the governing language. English text on this page is for reference only.",
  loading: "Loading…", title: "Create a New Contract", draftStatus: "Your draft is kept only on this page",
  draftStatusTab: "Kept in this tab only; cleared when you close it",
  restored: "We brought back what you just entered in this tab. Signatures are not kept, so you will need to sign again.",
  clearForm: "Clear and start over",
  clearConfirm: "Clear everything you entered in this tab? This cannot be undone.",
  stepTemplate: "Template", stepDetails: "Details", stepSign: "Sign", stepDone: "Done",
  step1Title: "Step 1 · Choose a contract type", step1Help: "Each type follows different Civil Code provisions. You can change the type at any time.",
  step2Title: "Step 2 · Enter details", step2HelpBefore: "The preview updates as you type. Empty fields appear as dotted lines; ", step2HelpBold: "numbers are converted to formal Chinese numerals", step2HelpAfter: ".",
  riskHeading: "Risk Check", step3Title: "Step 3 · Sign and submit", step3Help: "Choose which party you are and sign here. The other party will receive a signing link.", iAm: "I am", step3HelpSingle: "You are sending this document on your own. It is complete once you sign, and the other party does not need to sign.", signatureLegend: "Your signature", nameMissing: "Enter a name first", signaturePending: "Not signed yet", signatureDone: "Signed. You can now select \"Sign and submit\".",
  actions: "Contract creation steps", home: "Home", previous: "Previous", requiredFields: "Complete the required fields", submitting: "Submitting…", nextDetails: "Next: Enter details", nextSign: "Next: Sign", submit: "Sign and submit", preview: "Live preview · Scroll to read the full contract", clauseCount: " clauses", lawCount: " legal references",
  draftInvalid: "The draft link is invalid or expired. You can still fill out the form manually.", milestonePrefill: "Recipient, amount, and original due date were filled from the overdue item. Review them before submitting.", milestoneError: "Could not load details from the overdue item. You can still complete the contract manually.", draftUsed: "A contract has already been created from this draft. You can view it under My Contracts.", draftPrefill: "The draft from the LINE bot has been filled in. Review it before signing.", fieldRequired: "This field is required", rateLimit: "Under Civil Code §205, the annual interest rate cannot exceed 16%.",
  numberPositive: "Must be greater than 0", numberNegative: "Cannot be negative", numberMinMonth: "Must be at least 1 month", numberDayOfMonth: "Enter a whole number from 1 to 31", numberPlain: "Enter digits only, for example 100000",
  fixFields: "Correct the highlighted fields",
  paymentTotalBefore: "Payment percentages add up to ", paymentTotalAfter: "%. Please check.",
  quotaExceeded: "You have used all 3 free contracts this month. Upgrade to Pro for unlimited contracts.", submitFailed: "Submission failed", aiPrefillBefore: "AI filled in ", aiPrefillAfter: " fields. Review each one before signing.", aiMissing: " Still missing: ", aiMissingEnd: ".",
  progress: "Progress", chooseTemplate: "Choose a contract template", legalBasis: "Legal basis for this template", required: "Required",
  riskSummaryRedBefore: "Found ", riskSummaryRedAfter: " high-risk issues. A lawyer review is strongly recommended.", riskSummaryYellowBefore: "Found ", riskSummaryYellowAfter: " cautionary issues. Adjust the terms or consult a lawyer.", riskSummaryGreen: "No rule-based red flags found. Consider a lawyer review for important transactions.",
  riskLoading: "Analyzing contract risks…", riskUnavailable: "Risk check unavailable: ", riskReloading: "Reanalyzing… Showing the previous result for now.", riskReloadFailed: "Reanalysis failed: ", riskReloadFailedEnd: ". Showing the previous result for now.", riskRed: "High risk", riskYellow: "Caution", riskGreen: "Low risk", riskTitle: "Risk check · ", riskCountRed: "High ", riskCountYellow: " · Caution ", riskDisclaimer: "This automated rules check highlights potential risks only and is not legal advice.", riskSuggestion: "Suggestion: ", riskNone: "No risks matched the rules.",
  aiUnauthorized: "Refresh the page and try again.", aiRateLimited: "AI request limit reached. Try again later or fill out the form manually.", aiInvalid: "Enter contract details to continue.", aiUnavailable: "AI is temporarily unavailable. Try again later or fill out the form manually.",
  aiMicDenied: "Microphone access was denied. Allow access in your browser settings or type instead.", aiParseFailed: "AI could not parse your request", aiTypeMissing: "Please specify the contract type, such as freelance, NDA, lease, or loan.", aiReady: "AI extracted the fields. Review each one.", aiNetworkError: "Connection failed. Please try again.", aiTitle: "Create a contract with AI", aiHelp: "Type or use your microphone", aiPlaceholder: "Example: Draft a freelance agreement with Alex for brand identity design, fee NT$120,000, due Dec 31; 30% on signing and 70% on acceptance.", aiShortcut: "Press Cmd/Ctrl + Enter to submit.", aiStop: "Stop recording", aiVoice: "Voice input", aiBusy: "AI is filling the form…", aiFill: "Fill with AI", aiExample: "Use example",
  completeTitle: "Contract Created", completeNumber: "Contract #", completeRequest: "The creation request is complete.", completeRecipient: "Party A's details were submitted. Party B still needs to sign using the link below.", completeNoRecipient: "No signing link for Party B was returned. Check the contract page for its status.", completeTitleSingle: "Document Created", completeSingle: "Your document is complete. Download the PDF and send it to the other party.", completeCertMail: "Download the PDF, then follow the steps in Article 5 to mail it at the post office.", completeRecipientLink: "Party B signing link", completeNoLink: "No signing link for Party B was returned. This does not mean Party B has signed.", completeActions: "Actions after creating a contract", completeDownload: "Download PDF", completeNoPdf: "A PDF token was not returned, so the download is unavailable.", completeCopy: "Copy Party B signing link", completeCopied: "Signing link copied.", completeCopyError: "Could not copy the link. Select the URL above manually.", completeOpen: "Open contract page (manage milestones)", completeAttach: "Assign to a case", completePreview: "Created contract preview",
  completeRecipientB: "Party B's details were submitted. Party A still needs to sign using the link below.", completeNoRecipientB: "No signing link for Party A was returned. Check the contract page for its status.", completeRecipientLinkB: "Party A signing link", completeNoLinkB: "No signing link for Party A was returned. This does not mean Party A has signed.", completeCopyB: "Copy Party A signing link",
  signDefault: "Sign here", signDescription: "Sign with a mouse or touch · IP address and timestamp are recorded automatically", signRequired: "Required", signClear: "Clear", signImageAlt: "Your signature", signAgain: "Sign again", signStart: "Tap to sign",
};

export const contractNewStrings: Record<Locale, { [K in keyof typeof zh]: string }> = { "zh-Hant": zh, en };
export type ContractNewStringKey = keyof typeof zh;

// English names for Template.partyRoles. Templates without an entry use only "Party A" / "Party B".
const partyRolesEnglish: Record<string, { a: string; b: string }> = {
  freelance: { a: "Client", b: "Contractor" },
  loan: { a: "Lender", b: "Borrower" },
  consign: { a: "Principal", b: "Agent" },
  employ: { a: "Employer", b: "Employee" },
  lease: { a: "Landlord", b: "Tenant" },
  sale: { a: "Seller", b: "Buyer" },
  dunning: { a: "Creditor", b: "Debtor" },
  "cert-mail": { a: "Sender", b: "Recipient" },
};

// Signature label shared by the PDF, the preview and the signing step, e.g. 「甲方（出租人）」.
export function signaturePartyLabel(template: Pick<Template, "id" | "partyRoles">, party: "a" | "b", locale: Locale = "zh-Hant"): string {
  if (locale === "en") {
    const role = partyRolesEnglish[template.id]?.[party];
    const name = party === "a" ? "Party A" : "Party B";
    return role ? `${name} (${role})` : name;
  }
  const name = party === "a" ? "甲方" : "乙方";
  const role = template.partyRoles[party];
  return role === name ? name : `${name}（${role}）`;
}

// Risk responses remain unchanged on the wire. Translate their display copy by stable rule id.
export const riskFindingEnglish: Record<string, { title: string; detail: string; suggestion: string }> = {
  "loan-rate-over-16": { title: "Annual interest rate of {rate}% exceeds the Civil Code §205 limit", detail: "Under Civil Code §205, any agreed interest above 16% a year is void for the part over 16%.", suggestion: "Reduce the rate to 16% or less. If fees push the effective cost higher, seek legal advice on the arrangement." },
  "loan-rate-high": { title: "Annual interest rate of {rate}% is high (close to the §205 cap)", detail: "Although below the §205 cap, interest above 10% may be challenged as excessive; §206 also restricts prepaid interest.", suggestion: "Consider a rate below 10% and state the calculation method clearly." },
  "penalty-rate-high": { title: "Late-delivery penalty of {rate}% per day (over 180% a year)", detail: "A daily penalty above 0.5% may be reduced by a court under Civil Code §252. Common rates are 0.1%–0.3% per day.", suggestion: "Consider 0.1%–0.3% per day and cap the total penalty at 20% of the fee." },
  "nda-term-unlimited": { title: "Confidentiality term is unlimited or excessive", detail: "A decades-long or perpetual obligation may be partly unenforceable and difficult to prove in practice.", suggestion: "Consider 3–5 years, or up to 10 years for customer lists and technical know-how." },
  "nda-term-long": { title: "Confidentiality term of {years} years may be too long", detail: "A term longer than 10 years may be challenged as disproportionate in litigation.", suggestion: "For information that is not a trade secret, consider 5–10 years." },
  "high-value": { title: "Contract amount of NT${amount} is a significant sum", detail: "For contracts worth at least NT$1 million, a lawyer should review breach, warranties, and intellectual property terms.", suggestion: "Seek a lawyer referral or hire counsel familiar with your industry." },
  "employ-below-min-wage": { title: "Monthly salary of NT${salary} is below the minimum wage", detail: "The rule uses a monthly minimum of NT${minWage}. Check the latest official rate; a term below the legal minimum is invalid.", suggestion: "Raise salary to at least NT${minWage}; convert part-time work to an hourly rate." },
  "employ-over-8h": { title: "{hours} working hours a day exceeds the legal limit", detail: "The Labor Standards Act sets regular work at no more than 8 hours a day and 40 a week. Extra hours require overtime pay.", suggestion: "Set regular work to 8 hours and specify overtime terms and pay separately." },
  "unilateral-termination": { title: "Unilateral termination at any time", detail: "An unrestricted right for one party to terminate may be considered unfair under consumer protection rules.", suggestion: "Add written advance notice or proportional payment for work already completed." },
  "waive-all-claims": { title: "Waiver of all claims", detail: "A blanket waiver of claims may be invalid if it violates public policy or is manifestly unfair.", suggestion: "Limit any waiver to specific matters or amounts and preserve statutory rights." },
  "perpetual-confidentiality": { title: "Perpetual confidentiality clause", detail: "Perpetual duties for information that is not a trade secret may be disproportionate.", suggestion: "Set a 3–10 year term; protect trade secrets under the applicable statute." },
  "non-compete-no-comp": { title: "Post-employment non-compete clause", detail: "A post-employment restriction requires reasonable scope, a term no longer than two years, and reasonable compensation.", suggestion: "Confirm appropriate compensation and a term of no more than two years." },
  "foreign-jurisdiction": { title: "Foreign court jurisdiction", detail: "A foreign forum may increase the cost and difficulty of resolving a Taiwan-law dispute.", suggestion: "Consider Taiwan Taipei District Court as the court of first instance; seek legal review for cross-border deals." },
};

// Lease rules (lib/risk-rules-lease.ts), looked up together with riskFindingEnglish.
export const leaseRiskFindingEnglish: typeof riskFindingEnglish = {
  "lease-deposit-review": { title: "Confirm how much deposit was actually collected", detail: "The clause mentions installments, a change in the agreement, refunds, or multiple amounts. The text alone does not establish how much deposit was collected and is still held.", suggestion: "Compare the final agreed terms with the receipts. Confirm each payment, how much has been returned, and the deposit still held." },
  "lease-consent-review": { title: "Check the original consent clause", detail: "The text does not clearly identify who must consent, which actions it applies to, or the scope of the negation.", suggestion: "Read the full clause to check whose prior consent is required, when it applies, and what happens without it." },
  "lease-deposit-over-2-months": { title: "Deposit of {months} months' rent is above the two-month limit", detail: "For a home you rent to live in, the deposit may not exceed two months' rent (Rental Housing Market Development and Regulation Act §7; leases under 30 days, holiday stays and the other cases in §4 are outside that Act). Land Act §99 sets the same limit for house leases and lets the tenant use any excess already paid to offset rent.", suggestion: "Lower the deposit to two months' rent or less. If you have already paid more, ask for the excess back or use it to offset rent." },
  "lease-deposit-over-2-months-if-home": { title: "Deposit of {months} months' rent is above the limit if this is a home", detail: "The text does not show whether this is a home. If you rent it to live in, the deposit may not exceed two months' rent (Rental Housing Market Development and Regulation Act §7, Land Act §99). This residential rule cannot simply be applied to shops, offices, factories, land, parking spaces or equipment.", suggestion: "Confirm what the property is for. If it is a home, lower the deposit to two months' rent or less; any excess already paid can be refunded or offset against rent." },
  "lease-no-rent-subsidy": { title: "Tenant may not apply for a rent subsidy", detail: "This clause stops the tenant from applying for a rent subsidy. This applies if the home is rented to live in and the clause is part of a standard form the landlord prepared in advance. In that case item 10 of the prohibited terms in the Ministry of the Interior notice on residential lease forms does not allow it, and the clause is void under Consumer Protection Act §17; the rest of the contract generally stays valid. Individual landlords are covered too (Rental Housing Market Development and Regulation Act §5). Shops, offices and other non-residential leases are not covered.", suggestion: "Delete this clause, or state that the tenant may apply for rent subsidies under the applicable rules." },
  "lease-no-tax-deduction": { title: "Tenant may not claim rent for tax", detail: "This clause stops the tenant from reporting rent as an expense for tax. This applies if the home is rented to live in and the clause is part of a standard form the landlord prepared in advance. In that case item 3 of the prohibited terms in the Ministry of the Interior notice on residential lease forms does not allow it, and the clause is void under Consumer Protection Act §17; the rest of the contract generally stays valid. Individual landlords are covered too (Rental Housing Market Development and Regulation Act §5). Shops, offices and other non-residential leases are not covered.", suggestion: "Delete this clause, or state that the tenant may report rent expenses as the law allows." },
  "lease-no-household-registration": { title: "Tenant may not register a household at the address", detail: "This clause stops the tenant from moving their household registration to the home. This applies if the home is rented to live in and the clause is part of a standard form the landlord prepared in advance. In that case item 4 of the prohibited terms in the Ministry of the Interior notice on residential lease forms does not allow it, and the clause is void under Consumer Protection Act §17; the rest of the contract generally stays valid. Individual landlords are covered too (Rental Housing Market Development and Regulation Act §5). Shops, offices and other non-residential leases are not covered.", suggestion: "Delete this clause, or state that the tenant may register the household there and must move it out when the lease ends." },
  "lease-landlord-enters-anytime": { title: "Landlord may enter at any time or without notice", detail: "This clause lets the landlord enter without arranging a time. During the lease the landlord must keep the property fit for the agreed use (Civil Code §423), and item 9 of the required terms for residential lease forms calls for advance notice of necessary repair work. The notice does not spell out other kinds of entry, so this is a warning about likely disputes, not a statement that the clause is void.", suggestion: "Agree on a time in advance, for example three days' notice for repairs or inspections, with an exception for emergencies such as fire or water leaks." },
};

// Same finding ids, for clauses that ask for consent or punish the tenant instead of forbidding (params.variant = "indirect").
export const leaseIndirectFindingEnglish: typeof riskFindingEnglish = {
  "lease-no-rent-subsidy": { title: "Indirect limit on applying for a rent subsidy", detail: "This clause does not forbid it outright, but it requires the landlord's consent first, or treats it as a breach, a reason to raise the rent, end the lease, keep the deposit, or charge a fee. In effect it limits the tenant's ability to apply for a rent subsidy. Item 10 of the prohibited terms in the Ministry of the Interior notice on residential lease forms says a lease may not state that the tenant may not do this; it does not spell out this kind of wording. Whether the clause breaks the rule depends on the full text and the facts, so this is a reminder, not a statement that the clause is void. The notice applies to homes rented to live in under a standard form the landlord prepared in advance, including individual landlords (Rental Housing Market Development and Regulation Act §5). Shops, offices and other non-residential leases are not covered.", suggestion: "Delete this clause, or state that the tenant may apply for rent subsidies under the applicable rules." },
  "lease-no-tax-deduction": { title: "Indirect limit on claiming rent for tax", detail: "This clause does not forbid it outright, but it requires the landlord's consent first, or treats it as a breach, a reason to raise the rent, end the lease, keep the deposit, or charge a fee. In effect it limits the tenant's ability to claim rent for tax. Item 3 of the prohibited terms in the Ministry of the Interior notice on residential lease forms says a lease may not state that the tenant may not do this; it does not spell out this kind of wording. Whether the clause breaks the rule depends on the full text and the facts, so this is a reminder, not a statement that the clause is void. The notice applies to homes rented to live in under a standard form the landlord prepared in advance, including individual landlords (Rental Housing Market Development and Regulation Act §5). Shops, offices and other non-residential leases are not covered.", suggestion: "Delete this clause, or state that the tenant may report rent expenses as the law allows." },
  "lease-no-household-registration": { title: "Indirect limit on registering a household at the address", detail: "This clause does not forbid it outright, but it requires the landlord's consent first, or treats it as a breach, a reason to raise the rent, end the lease, keep the deposit, or charge a fee. In effect it limits the tenant's ability to register a household at the address. Item 4 of the prohibited terms in the Ministry of the Interior notice on residential lease forms says a lease may not state that the tenant may not do this; it does not spell out this kind of wording. Whether the clause breaks the rule depends on the full text and the facts, so this is a reminder, not a statement that the clause is void. The notice applies to homes rented to live in under a standard form the landlord prepared in advance, including individual landlords (Rental Housing Market Development and Regulation Act §5). Shops, offices and other non-residential leases are not covered.", suggestion: "Delete this clause, or state that the tenant may register the household there and must move it out when the lease ends." },
};

const CJK = /[㐀-鿿぀-ヿ가-힯豈-﫿＀-￯]/u;

const formatParam = (value: number | string): string =>
  typeof value === "number" ? value.toLocaleString("en-US", { maximumFractionDigits: 20 }) : value;

// Fills `{name}` placeholders from a finding's params. Returns null when any placeholder has no value.
function fillRiskTemplate(template: string, params: Record<string, number | string> | undefined): string | null {
  let missing = false;
  const text = template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = params?.[key];
    if (value === undefined || value === null || (typeof value === "number" && !Number.isFinite(value))) {
      missing = true;
      return "";
    }
    return formatParam(value);
  });
  return missing ? null : text;
}

type RiskFindingCopy = { id: string; title: string; detail: string; suggestion: string; params?: Record<string, number | string> };

// English display copy for a finding; each field falls back to the original Traditional Chinese text.
export function englishRiskFinding(f: RiskFindingCopy): { title: string; detail: string; suggestion: string } {
  const copy = (f.params?.variant === "indirect" ? leaseIndirectFindingEnglish[f.id] : undefined) ?? riskFindingEnglish[f.id] ?? leaseRiskFindingEnglish[f.id];
  if (!copy) return { title: f.title, detail: f.detail, suggestion: f.suggestion };
  return {
    title: fillRiskTemplate(copy.title, f.params) ?? f.title,
    detail: fillRiskTemplate(copy.detail, f.params) ?? f.detail,
    suggestion: fillRiskTemplate(copy.suggestion, f.params) ?? f.suggestion,
  };
}

const numberErrorKey: Record<NumberErrorCode, ContractNewStringKey> = {
  positive: "numberPositive", negative: "numberNegative", minMonth: "numberMinMonth", dayOfMonth: "numberDayOfMonth", plainNumber: "numberPlain",
};

// 欄位下方的數字錯誤。
export function numberErrorText(code: NumberErrorCode, locale: Locale): string {
  return contractNewStrings[locale][numberErrorKey[code]];
}

// 網頁 API 的數字錯誤：加上欄位名稱（去掉括號裡的說明），例如「借款金額」要大於 0。
export function numberSubmitError(templateId: string, fieldId: string, code: NumberErrorCode, locale: Locale = "zh-Hant"): string {
  const zhLabel = getTemplate(templateId)?.fields.find((field) => field.id === fieldId)?.label ?? fieldId;
  const label = locale === "en" ? getEnglishTemplateField(templateId, fieldId, "label", fieldId) : zhLabel;
  const name = label.replace(/\s*[（(].*$/u, "");
  return locale === "en" ? `${name}: ${numberErrorText(code, locale)}` : `「${name}」${numberErrorText(code, locale)}`;
}

const numberSubmitErrorEnglish: Record<string, string> = Object.fromEntries(TEMPLATES.flatMap((template) =>
  template.fields.filter((field) => field.type === "number").flatMap((field) =>
    ([numberRuleOf(field.id), "plainNumber"] as const).map((code) => [
      numberSubmitError(template.id, field.id, code), numberSubmitError(template.id, field.id, code, "en"),
    ]))));

// Known error messages from POST /api/contracts (app/api/contracts/route.ts), mapped to English.
export const contractSubmitErrorEnglish: Record<string, string> = {
  unauthorised: "Your session has expired. Refresh the page and try again.",
  "Invalid JSON": "The request could not be read. Refresh the page and try again.",
  "草稿編號與授權 token 必須一起提供": "The draft link is incomplete. Open the full link from the LINE bot again, or fill out the form manually.",
  "缺少必要欄位（範本/欄位/甲方簽名）": "Required information is missing. Choose a template, complete the fields, and add Party A's signature.",
  "建立者身分只能是甲方或乙方": "Choose whether you are Party A or Party B, then try again.",
  "草稿連結無效、已過期或已使用": "The draft link is invalid, expired, or already used. You can still fill out the form manually.",
  "本月免費額度已用完": "You have used all free contracts for this month. Upgrade to Pro for unlimited contracts.",
  ...numberSubmitErrorEnglish,
};

// buildContractDocument() throws `Unknown template: <id>`; route.ts returns the message as-is.
const UNKNOWN_TEMPLATE = /^Unknown template: /;

// English message for a failed contract submission. Unknown English messages pass through;
// unknown messages containing CJK text become a generic message with the HTTP status.
export function englishSubmitError(error: unknown, status: number): string {
  const message = typeof error === "string" ? error.trim() : "";
  if (message && Object.prototype.hasOwnProperty.call(contractSubmitErrorEnglish, message)) {
    return contractSubmitErrorEnglish[message];
  }
  if (UNKNOWN_TEMPLATE.test(message)) return "This contract template is not available. Choose another template.";
  if (message && !CJK.test(message)) return message;
  return `Submission failed (HTTP ${status}). Please try again.`;
}
