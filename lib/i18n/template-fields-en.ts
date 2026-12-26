// Display-only translations. Field keys and option values remain the template's original data.
type FieldText = { label: string; placeholder?: string; options?: Record<string, string> };
type TemplateText = { groups: Record<string, string>; fields: Record<string, FieldText> };
const commonGroups = { parties: "Parties" };
const fields: Record<string, TemplateText> = {
  freelance: {
    groups: { ...commonGroups, work: "Scope of Work", pay: "Payment and Rights", terms: "Performance and Warranty" },
    fields: {
      party_a_name: { label: "Client (Party A) name / company", placeholder: "Alex Chen / Example Ltd." },
      party_a_id: { label: "Client business / personal ID" }, party_a_email: { label: "Client email" },
      party_b_name: { label: "Contractor (Party B) name / company", placeholder: "Jordan Lee" },
      party_b_id: { label: "Contractor business / personal ID" }, party_b_email: { label: "Contractor email (PDF sent after signing)" },
      scope: { label: "Scope of work", placeholder: "Brand identity design, including logo, colors, and typography" },
      deliverable: { label: "Deliverables", placeholder: "Source files and a PDF style guide" },
      deadline: { label: "Delivery deadline" }, amount: { label: "Fee (NT$)" },
      milestones: { label: "Milestone payment schedule", placeholder: "30% on signing, 40% on development, 30% on acceptance" },
      interest_rate: { label: "Late payment interest (annual %)" },
      ip_owner: { label: "Copyright ownership", options: { a: "Client (funding party)", b: "Contractor (engaged party)", shared: "Jointly owned" } },
      penalty_rate: { label: "Late delivery penalty (daily %)" }, penalty_cap_pct: { label: "Total penalty cap (%)" },
      acceptance_days: { label: "Acceptance period (days)" }, fix_days: { label: "Defect correction period (days)" },
      warranty_months: { label: "Warranty period (months)" }, change_reply_days: { label: "Change assessment response (days)" },
      cure_days: { label: "Breach cure period (days)" }, fm_days: { label: "Force majeure termination period (days)" },
      court: { label: "Court of jurisdiction", placeholder: "Taiwan Taipei District Court" },
    },
  },
  nda: { groups: { ...commonGroups, work: "Confidentiality" }, fields: {
    party_a_name: { label: "Party A name / company" }, party_a_id: { label: "Party A business / personal ID" },
    party_b_name: { label: "Party B name / company" }, party_b_id: { label: "Party B business / personal ID" },
    purpose: { label: "Confidentiality purpose / collaboration topic" }, term_years: { label: "Confidentiality term (years)" },
    penalty: { label: "Contractual penalty (NT$)" }, court: { label: "Court of jurisdiction", placeholder: "Taiwan Taipei District Court" },
  } },
  loan: { groups: { ...commonGroups, work: "Loan Terms" }, fields: {
    party_a_name: { label: "Lender" }, party_b_name: { label: "Borrower" }, amount: { label: "Loan amount (NT$)" },
    rate: { label: "Annual interest rate (%, §205 cap: 16)" }, term_months: { label: "Loan term (months)" },
    repay_method: { label: "Repayment method", options: { monthly: "Equal monthly installments", once: "Single repayment at maturity" } },
    repay_day: { label: "Monthly repayment day (installments only)" }, court: { label: "Court of jurisdiction", placeholder: "Taiwan Taipei District Court" },
  } },
  consign: { groups: { ...commonGroups, work: "Mandate Details" }, fields: {
    party_a_name: { label: "Principal" }, party_b_name: { label: "Agent" }, task: { label: "Mandated tasks" },
    fee: { label: "Fee" }, term: { label: "Mandate term" }, court: { label: "Court of jurisdiction", placeholder: "Taiwan Taipei District Court" },
  } },
  employ: { groups: { ...commonGroups, work: "Employment Terms" }, fields: {
    party_a_name: { label: "Employer / company" }, party_b_name: { label: "Employee name" },
    position: { label: "Job title / duties" }, start_date: { label: "Start date" },
    salary: { label: "Monthly salary (NT$)" }, work_hours: { label: "Regular daily working hours" },
  } },
  lease: { groups: { ...commonGroups, work: "Lease Terms" }, fields: {
    party_a_name: { label: "Landlord" }, party_b_name: { label: "Tenant" }, address: { label: "Property address" },
    rent: { label: "Monthly rent (NT$)" }, deposit: { label: "Security deposit (NT$)" }, term: { label: "Lease term" },
  } },
  sale: { groups: { ...commonGroups, work: "Sale Terms" }, fields: {
    party_a_name: { label: "Seller" }, party_b_name: { label: "Buyer" }, item: { label: "Item or property sold" },
    price: { label: "Price (NT$)" }, delivery: { label: "Delivery method / location" }, court: { label: "Court of jurisdiction", placeholder: "Taiwan Taipei District Court" },
  } },
  custom: { groups: { ...commonGroups, work: "Contract Content" }, fields: {
    party_a_name: { label: "Party A" }, party_b_name: { label: "Party B" },
    title: { label: "Contract title", placeholder: "Example: Social media advertising services agreement (blank uses Custom Template)" },
    body: { label: "Contract body", placeholder: "Write each clause in Traditional Chinese, for example:\nArticle 1 ...\nArticle 2 ..." },
  } },
  dunning: { groups: { ...commonGroups, work: "Debt Details" }, fields: {
    party_a_name: { label: "Creditor (your party)" }, party_a_address: { label: "Creditor address" },
    party_b_name: { label: "Debtor (other party)" }, party_b_address: { label: "Debtor address" },
    contract_subject: { label: "Original agreement / basis of claim", placeholder: "Example: Service fee under Article 3 of the agreement dated 2026/03/01" },
    original_due_date: { label: "Original payment due date" }, amount_owed: { label: "Outstanding amount (NT$)" },
    interest_rate: { label: "Statutory late interest (annual %, Civil Code §233 default: 5)" },
    grace_days: { label: "Payment grace period (days)" },
  } },
  "cert-mail": { groups: { parties: "Sender and Recipient", work: "Letter Content" }, fields: {
    party_a_name: { label: "Sender name / company" }, party_a_address: { label: "Sender address" },
    party_b_name: { label: "Recipient name / company" }, party_b_address: { label: "Recipient address" },
    subject: { label: "Subject (one sentence)", placeholder: "Example: Pay the NT$120,000 service fee within 10 days of receiving this letter" },
    facts: { label: "Statement of facts", placeholder: "Summarize the agreement, performance, and breach in numbered points" },
    request: { label: "Demand", placeholder: "State the requested action, such as payment, return of property, or stopping infringement" },
    deadline_days: { label: "Deadline (days after receipt)" },
  } },
};

export function getEnglishTemplateField(templateId: string, fieldId: string, property: "label" | "placeholder", fallback: string): string {
  return fields[templateId]?.fields[fieldId]?.[property] || fallback;
}
export function getEnglishTemplateGroup(templateId: string, groupId: string, fallback: string): string {
  return fields[templateId]?.groups[groupId] || fallback;
}
export function getEnglishTemplateOption(templateId: string, fieldId: string, value: string, fallback: string): string {
  return fields[templateId]?.fields[fieldId]?.options?.[value] || fallback;
}
