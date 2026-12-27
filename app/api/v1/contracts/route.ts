import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { buildContractDocument, SALE_365_MARK } from "@/lib/templates";
import { persistSignaturePng } from "@/lib/services/signing_service";
import { createContract } from "@/lib/contract-store";
import { checkContractNumbers, type NumberErrorCode } from "@/lib/contract-number-check";
import { creatorNameOf, normalizeCreatorParty } from "@/lib/contract-party";
import { resolveBearer } from "@/lib/api-keys";
import { getBillingStatus, incrementUsage } from "@/lib/billing";
import { checkRateLimit } from "@/lib/rate-limit";
import { parseMilestonesFromValues } from "@/lib/milestone-parser";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const NUMBER_ERROR: Record<NumberErrorCode, string> = {
  positive: "must be greater than 0",
  negative: "must not be negative",
  minMonth: "must be at least 1",
  dayOfMonth: "must be an integer from 1 to 31",
  plainNumber: "must be a plain number, e.g. 100000",
};

// Public API: POST /api/v1/contracts
// Headers: Authorization: Bearer dk_<key>
// Body: { templateId, values, partyASignature (base64 PNG data URL),
//         recipientName?, recipientEmail?, autoMilestones? }
// values.creator_party (optional): "a" (default) or "b" = the creator, whose signature is sent in partyASignature, is Party B.
//
// Same flow as the internal POST /api/contracts, but:
//   - Identity comes from API key (uid resolved server-side), not cookie
//   - Same FREE/PRO quota gating
//   - No cookies set on the response
export async function POST(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const m = auth.match(/^Bearer\s+(\S+)$/i);
  if (!m) return NextResponse.json({ error: "missing bearer token" }, { status: 401 });
  const resolved = await resolveBearer(m[1]);
  if (!resolved) return NextResponse.json({ error: "invalid or revoked key" }, { status: 401 });
  const { uid, keyId } = resolved;

  // Rate limit BEFORE quota check (so abuse can't burn a free user's quota).
  // PRO users get a higher ceiling; otherwise FREE rate applies.
  const statusEarly = await getBillingStatus(uid);
  const limit = statusEarly.plan === "PRO" ? 600 : 60;
  const rl = checkRateLimit(`v1:${keyId}`, limit);
  if (!rl.ok) {
    const retrySec = Math.ceil(rl.resetMs / 1000);
    return new NextResponse(
      JSON.stringify({
        error: `rate limited (${limit}/min for ${statusEarly.plan})`,
        retryAfter: retrySec,
      }),
      {
        status: 429,
        headers: {
          "content-type": "application/json",
          "retry-after": String(retrySec),
          "x-ratelimit-limit": String(limit),
          "x-ratelimit-remaining": "0",
        },
      },
    );
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const { templateId, values: rawValues, partyASignature, recipientName, recipientEmail, autoMilestones } =
    body as {
      templateId?: string; values?: Record<string, string>;
      partyASignature?: string; recipientName?: string;
      recipientEmail?: string; autoMilestones?: boolean;
    };
  if (!templateId || !rawValues || !partyASignature) {
    return NextResponse.json({ error: "templateId / values / partyASignature required" }, { status: 400 });
  }
  const normalized = normalizeCreatorParty(templateId, rawValues);
  if (!normalized) {
    return NextResponse.json({ error: 'values.creator_party must be "a" or "b"' }, { status: 400 });
  }
  const [numberError] = Object.entries(checkContractNumbers(templateId, normalized));
  if (numberError) {
    return NextResponse.json({ error: `values.${numberError[0]} ${NUMBER_ERROR[numberError[1]]}` }, { status: 400 });
  }
  // API callers don't send template defaults, so mark new sale contracts here (current Civil Code §365 wording).
  const values = templateId === "sale" ? { ...normalized, ...SALE_365_MARK } : normalized;

  // Quota check (re-use statusEarly fetched for rate-limit decision)
  if (statusEarly.quotaExceeded) {
    return NextResponse.json(
      { error: "monthly free quota exceeded", quotaExceeded: true, plan: statusEarly.plan, usedThisMonth: statusEarly.usedThisMonth },
      { status: 402 },
    );
  }

  let document;
  try {
    document = buildContractDocument(templateId, values);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }

  const tempId = crypto.randomBytes(8).toString("hex");
  const sigRecord = await persistSignaturePng(tempId, partyASignature);

  const stored = await createContract({
    templateId,
    values,
    client: creatorNameOf(values),
    content: [document.title, ...document.clauses.map((c) => `第 ${c.n} 條  ${c.title}\n${c.body}`), document.footer].join("\n\n"),
    senderSignatureUrl: sigRecord.url,
    senderSignatureHash: sigRecord.sha256,
    senderIp: req.headers.get("x-forwarded-for") ?? "api",
    recipientName: recipientName ?? null,
    recipientEmail: recipientEmail ?? null,
    uid,
  });

  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const recipientSignUrl = `${origin}/contracts/${stored.id}/sign?token=${stored.signingToken}`;

  const shouldAuto =
    autoMilestones ?? ["freelance", "consign", "loan", "sale", "employ", "lease"].includes(templateId);
  let milestonesCreated = 0;
  if (shouldAuto && process.env.DATABASE_URL) {
    try {
      const drafts = parseMilestonesFromValues(values);
      if (drafts.length > 0) {
        await prisma.milestone.createMany({
          data: drafts.map((d) => ({
            contractId: stored.id, kind: d.kind, title: d.title,
            amount: d.amount ?? null, dueDate: d.dueDate, note: d.note ?? null,
          })),
        });
        milestonesCreated = drafts.length;
      }
    } catch (err) {
      console.error("[v1/contracts] auto-milestone err", err);
    }
  }

  try { await incrementUsage(uid); } catch (err) { console.error("[v1/contracts] usage err", err); }

  return NextResponse.json(
    {
      id: stored.id,
      signingStatus: stored.signingStatus,
      recipientSignUrl,
      milestonesCreated,
      document: { title: document.title, clauses: document.clauses.length, legalBasis: document.legalBasis },
    },
    { status: 201 },
  );
}
