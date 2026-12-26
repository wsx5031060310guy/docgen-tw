import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readUidFromRequest } from "@/lib/billing";
import { contractTitle } from "@/lib/templates";

export const runtime = "nodejs";

// 這些範本由甲方付錢、乙方收錢；其餘範本（借貸、買賣、租賃等）收錢的是甲方。
const PARTY_B_IS_CREDITOR = new Set(["freelance", "consign", "employ"]);

// GET /api/milestones/[id]/dunning-prefill
// Build a dunning-template `values` object from an overdue PAYMENT milestone
// and its source contract. Caller (/contracts/new) uses this to skip retyping.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const uid = readUidFromRequest(req);
  if (!uid) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "database not configured" }, { status: 503 });
  }

  const m = await prisma.milestone.findUnique({
    where: { id },
    include: { contract: { select: { values: true, templateId: true, uid: true } } },
  });
  if (!m) return NextResponse.json({ error: "milestone not found" }, { status: 404 });
  if (m.contract.uid !== uid) return NextResponse.json({ error: "not your milestone" }, { status: 403 });

  const cv = (m.contract?.values ?? {}) as Record<string, string>;

  // Map source contract roles → dunning roles (party_a = 債權人, party_b = 債務人).
  const partyA = { name: cv.party_a_name || "", address: cv.party_a_address || "" };
  const partyB = { name: cv.party_b_name || "", address: cv.party_b_address || "" };
  const templateId = m.contract.templateId ?? "";
  const [creditor, debtor] = PARTY_B_IS_CREDITOR.has(templateId)
    ? [partyB, partyA]
    : [partyA, partyB];

  // Best-effort label for the original contract: "<date> 簽訂之<合約名稱>：<款項>"
  const tplName = templateId ? contractTitle(templateId, cv) : "原契約";
  const signDate = cv.sign_date || "";
  const subject = `${signDate ? signDate + " 簽訂之" : ""}${tplName}：${m.title}`;

  const formatDate = (d: Date) =>
    `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;

  // 不帶 sign_date：催款通知書的日期要用範本預設的今天，不是原合約簽約日。
  const prefilled: Record<string, string> = {
    party_a_name: creditor.name,
    party_a_address: creditor.address,
    party_b_name: debtor.name,
    party_b_address: debtor.address,
    contract_subject: subject,
    original_due_date: formatDate(m.dueDate),
    amount_owed: m.amount != null ? String(m.amount) : "",
    interest_rate: "5",
    grace_days: "7",
  };

  return NextResponse.json({
    templateId: "dunning",
    values: prefilled,
    source: {
      milestoneId: m.id,
      contractId: m.contractId,
      kind: m.kind,
      status: m.status,
    },
  });
}
