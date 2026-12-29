import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { buildContractDocument } from "@/lib/templates";
import { persistSignaturePng } from "@/lib/services/signing_service";
import { createContract, createContractOnce, findContractBySubmission, type StoredContract } from "@/lib/contract-store";
import { checkContractNumbers } from "@/lib/contract-number-check";
import { submissionContent } from "@/lib/contract-submission";
import { numberSubmitError } from "@/lib/i18n/pages/contract-new";
import { creatorNameOf, normalizeCreatorParty } from "@/lib/contract-party";
import { parseMilestonesFromValues } from "@/lib/milestone-parser";
import { prisma } from "@/lib/prisma";
import {
  getBillingStatus,
  incrementUsage,
  newUid,
  readUidFromRequest,
  writeUidCookie,
} from "@/lib/billing";
import {
  claimDraft,
  findDraft,
  markDraftContract,
  releaseDraft,
} from "@/lib/contract-bot";

interface CreateContractPayload {
  templateId: string;
  values: Record<string, string>;
  partyASignature: string;
  recipientName?: string;
  recipientEmail?: string;
  autoMilestones?: boolean;
  draftId?: string;
  draftToken?: string;
  submissionId?: string;
}

// GET /api/contracts?status=&template=&q=
// List the caller's recent contracts (owner = signed uid cookie) with optional filters.
export async function GET(req: Request) {
  const uid = readUidFromRequest(req);
  if (!uid) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ contracts: [], note: "database not configured" });
  }
  const url = new URL(req.url);
  const status = url.searchParams.get("status") || undefined;
  const template = url.searchParams.get("template") || undefined;
  const q = (url.searchParams.get("q") || "").trim();

  const where: Record<string, unknown> = { uid };
  if (status) where.signingStatus = status;
  if (template) where.templateId = template;
  if (q) {
    where.OR = [
      { client: { contains: q, mode: "insensitive" } },
      { recipientName: { contains: q, mode: "insensitive" } },
      { recipientEmail: { contains: q, mode: "insensitive" } },
    ];
  }
  const rows = await prisma.contract.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      templateId: true,
      values: true,
      client: true,
      recipientName: true,
      recipientEmail: true,
      signingStatus: true,
      caseId: true,
      expiryDate: true,
      createdAt: true,
      case: { select: { id: true, title: true } },
      milestones: { select: { id: true, status: true } },
    },
  });
  return NextResponse.json({ contracts: rows });
}

export async function POST(req: Request) {
  let body: CreateContractPayload;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const {
    templateId,
    values: rawValues,
    partyASignature,
    recipientName,
    recipientEmail,
    autoMilestones,
    draftId,
    draftToken,
    submissionId,
  } = body;
  if (submissionId !== undefined && (typeof submissionId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionId))) {
    return NextResponse.json({ error: "送出編號無效" }, { status: 400 });
  }
  if (
    (draftId !== undefined && typeof draftId !== "string") ||
    (draftToken !== undefined && typeof draftToken !== "string") ||
    Boolean(draftId) !== Boolean(draftToken)
  ) {
    return NextResponse.json({ error: "草稿編號與授權 token 必須一起提供" }, { status: 400 });
  }
  // partyASignature 是建立者的簽名；建立者是乙方時由 values.creator_party 標示。
  if (typeof templateId !== "string" || !templateId.trim() || !rawValues || typeof rawValues !== "object" || Array.isArray(rawValues) || typeof partyASignature !== "string" || !partyASignature.trim()) {
    return NextResponse.json({ error: "缺少必要欄位（範本/欄位/甲方簽名）" }, { status: 400 });
  }
  if (Object.hasOwn(rawValues, "__submission")) return NextResponse.json({ error: "欄位名稱無效" }, { status: 400 });
  const values = normalizeCreatorParty(templateId, rawValues);
  if (!values) {
    return NextResponse.json({ error: "建立者身分只能是甲方或乙方" }, { status: 400 });
  }
  // 要在領用草稿與查額度之前，擋下時才不會用掉草稿或次數。
  const [numberError] = Object.entries(checkContractNumbers(templateId, values));
  if (numberError) {
    return NextResponse.json({ error: numberSubmitError(templateId, ...numberError) }, { status: 400 });
  }

  const submission = submissionId ? {
    id: submissionId.toLowerCase(),
    hash: crypto.createHash("sha256").update(submissionContent({ templateId, values, recipientName, recipientEmail, autoMilestones })).digest("hex"),
  } : undefined;
  const duplicateResponse = (existing: StoredContract, ownerUid: string, fromDraft: boolean) => {
    if ((existing.values.__submission as unknown as { hash?: string } | undefined)?.hash !== submission?.hash) {
      return NextResponse.json({ error: "同一送出編號的內容已變更，請重新送出" }, { status: 409 });
    }
    const origin = req.headers.get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
    return NextResponse.json({
      id: existing.id, values: existing.values, document: buildContractDocument(existing.templateId, existing.values),
      signingStatus: existing.signingStatus, signingToken: existing.signingToken,
      senderSignatureUrl: existing.senderSignatureUrl,
      recipientSignUrl: `${origin}/contracts/${existing.id}/sign?token=${existing.signingToken}`,
      alreadyCreated: true, milestonesCreated: 0,
      ...(fromDraft ? {} : { uid: ownerUid }),
    });
  };

  // Identity + monthly quota gate (FREE = 3 / month).
  const claimedDraft = draftId && draftToken ? await claimDraft(draftId, draftToken) : null;
  if (draftId && !claimedDraft) {
    const validDraft = await findDraft(draftId, draftToken!);
    if (validDraft && submission) {
      // The first request may still be saving its signature. Wait briefly for its contract.
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const existing = await findContractBySubmission(validDraft.uid, submission.id);
        if (existing) return duplicateResponse(existing, validDraft.uid, true);
        if (req.signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    return NextResponse.json({ error: "草稿連結無效、已過期或已使用" }, { status: 409 });
  }
  let uid = claimedDraft?.uid ?? readUidFromRequest(req as unknown as Request);
  const setUidCookie = !claimedDraft && !uid;
  if (!uid) uid = newUid();
  if (submission) {
    const existing = await findContractBySubmission(uid, submission.id);
    if (existing) return duplicateResponse(existing, uid, Boolean(claimedDraft));
  }
  let status;
  try {
    status = await getBillingStatus(uid);
  } catch (error) {
    if (claimedDraft) await releaseDraft(claimedDraft.id);
    throw error;
  }
  if (status.quotaExceeded) {
    if (claimedDraft) await releaseDraft(claimedDraft.id);
    return NextResponse.json(
      {
        error: "本月免費額度已用完",
        quotaExceeded: true,
        usedThisMonth: status.usedThisMonth,
        upgradeUrl: "/checkout",
      },
      { status: 402 },
    );
  }

  let document;
  try {
    document = buildContractDocument(templateId, values);
  } catch (err) {
    if (claimedDraft) await releaseDraft(claimedDraft.id);
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }

  let stored;
  try {
    // Persist sender signature image, hash for audit
    const tempId = crypto.randomBytes(8).toString("hex");
    const sigRecord = await persistSignaturePng(tempId, partyASignature);
    const input = {
      templateId,
      values,
      client: creatorNameOf(values),
      content: [
        document.title,
        ...document.clauses.map((c) => `第 ${c.n} 條  ${c.title}\n${c.body}`),
        document.footer,
      ].join("\n\n"),
      senderSignatureUrl: sigRecord.url,
      senderSignatureHash: sigRecord.sha256,
      senderIp: req.headers.get("x-forwarded-for") ?? "unknown",
      recipientName: recipientName ?? null,
      recipientEmail: recipientEmail ?? null,
      uid,
      submission,
    };
    const result = submission
      ? await createContractOnce(input)
      : { contract: await createContract(input), alreadyCreated: false };
    stored = result.contract;
    if (result.alreadyCreated) return duplicateResponse(stored, uid, Boolean(claimedDraft));
  } catch (error) {
    if (claimedDraft) await releaseDraft(claimedDraft.id);
    throw error;
  }

  if (claimedDraft) {
    try {
      await markDraftContract(claimedDraft.id, stored.id);
    } catch (error) {
      console.error("mark draft contract failed", error);
    }
  }

  const origin =
    req.headers.get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const recipientSignUrl = `${origin}/contracts/${stored.id}/sign?token=${stored.signingToken}`;

  // Auto-generate milestones if the template has payment_terms-style fields
  // and the caller opted in (default: yes for freelance/consign/loan/sale).
  const shouldAuto =
    autoMilestones ??
    ["freelance", "consign", "loan", "sale", "employ", "lease"].includes(templateId);
  let milestonesCreated = 0;
  if (shouldAuto && process.env.DATABASE_URL) {
    try {
      const drafts = parseMilestonesFromValues(values);
      if (drafts.length > 0) {
        await prisma.milestone.createMany({
          data: drafts.map((d) => ({
            contractId: stored.id,
            kind: d.kind,
            title: d.title,
            amount: d.amount ?? null,
            dueDate: d.dueDate,
            note: d.note ?? null,
          })),
        });
        milestonesCreated = drafts.length;
      }
    } catch (err) {
      // Non-fatal: contract is created, just no auto-milestones
      console.error("auto-milestone create failed:", err);
    }
  }

  // Best-effort usage increment (only counts successful creates).
  try {
    await incrementUsage(uid);
  } catch (err) {
    console.error("usage increment failed", err);
  }

  const res = NextResponse.json(
    {
      id: stored.id,
      document,
      signingStatus: stored.signingStatus,
      signingToken: stored.signingToken,
      senderSignatureUrl: stored.senderSignatureUrl,
      recipientSignUrl,
      milestonesCreated,
      // A draft link may be opened by anyone holding it; don't echo the owner's uid.
      ...(claimedDraft ? {} : { uid }),
    },
    { status: 201 },
  );
  if (setUidCookie) {
    writeUidCookie(res, uid);
  }
  return res;
}
