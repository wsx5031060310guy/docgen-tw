import { NextResponse, after } from "next/server";
import { persistSignaturePng } from "@/lib/services/signing_service";
import { findContractByToken, recordRecipientSignature } from "@/lib/contract-store";
import { notifyFullySigned } from "@/lib/notify";
import { fireUserWebhook } from "@/lib/webhooks";
import { prisma } from "@/lib/prisma";
import { isValidEmail } from "@/lib/email";
import { ALREADY_SIGNED_CODE } from "@/lib/sign-submit";

export const runtime = "nodejs";
export const maxDuration = 60;

interface SignPayload {
  token: string;
  signature: string; // base64 PNG data URL
  recipientName?: string;
  recipientEmail?: string;
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let body: SignPayload;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.token || !body.signature || typeof body.token !== "string" || typeof body.signature !== "string") {
    return NextResponse.json({ error: "缺少 token 或簽名" }, { status: 400 });
  }

  let recipientEmail: string | undefined;
  if (body.recipientEmail !== undefined) {
    if (typeof body.recipientEmail !== "string") {
      return NextResponse.json({ error: "電子郵件格式不正確" }, { status: 400 });
    }
    recipientEmail = body.recipientEmail.trim();
    if (!isValidEmail(recipientEmail)) {
      return NextResponse.json({ error: "電子郵件格式不正確" }, { status: 400 });
    }
  }

  // Check the token before writing anything to storage.
  const pending = await findContractByToken(id, body.token);
  if (!pending) return NextResponse.json({ error: "簽署連結無效或已過期" }, { status: 403 });
  if (pending.signingStatus === "FULLY_SIGNED") {
    return NextResponse.json({ error: "本合約已完成簽署", code: ALREADY_SIGNED_CODE }, { status: 403 });
  }

  const sig = await persistSignaturePng(`${id}_recipient`, body.signature);

  const result = await recordRecipientSignature({
    id,
    token: body.token,
    recipientSignatureUrl: sig.url,
    recipientSignatureHash: sig.sha256,
    recipientIp: req.headers.get("x-forwarded-for") ?? "unknown",
    recipientName: body.recipientName,
    recipientEmail,
  });

  if ("error" in result) {
    // 兩次送出幾乎同時到時，第二次會在這裡才被擋下；看合約狀態決定要不要附代碼。
    const latest = await findContractByToken(id, body.token);
    return NextResponse.json(
      latest?.signingStatus === "FULLY_SIGNED"
        ? { error: result.error, code: ALREADY_SIGNED_CODE }
        : { error: result.error },
      { status: 403 },
    );
  }

  // Completion notification (TTF-backed PDF render + Mailgun) and the user webhook
  // must not block the signer's response. `after` returns the response immediately
  // and keeps the instance alive until work finishes (bounded by maxDuration);
  // notifyFullySigned also has a 40s PDF guard and attachment-free fallback.
  after(async () => {
    await notifyFullySigned(result);

    // Best-effort user webhook (Slack/Discord/n8n/…). Owner uid is on the row.
    try {
      if (!process.env.DATABASE_URL) return;
      const row = await prisma.contract.findUnique({
        where: { id: result.id },
        select: { uid: true },
      });
      if (!row?.uid) return;
      await fireUserWebhook(row.uid, {
        type: "contract.signed.full",
        contractId: result.id,
        templateId: result.templateId,
        senderName: result.client || "—",
        recipientName: result.recipientName ?? null,
      });
    } catch (e) {
      console.error("[recipient-sign] webhook err", (e as Error).message);
    }
  });

  return NextResponse.json({
    id: result.id,
    signingStatus: result.signingStatus,
    recipientSignedAt: result.recipientSignedAt,
  });
}
