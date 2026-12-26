import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { runTextOnlyRiskCheck, summarizeRisk } from "@/lib/risk-rules-text";
import { logLlmFailure, runLlmRiskCheck, type LlmResult } from "@/lib/llm-risk";
import { readUidFromRequest } from "@/lib/billing";
import { consumeAiQuota } from "@/lib/contract-bot";
import { suggestTemplate } from "@/lib/template-suggest";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { TEXT_MAX_CHARS } from "@/lib/check-messages";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Counts one AI call, then runs it. Every failure becomes a fixed status code. */
async function runCountedLlmCheck(req: Request, text: string, ruleTitles: string[]): Promise<LlmResult> {
  const uid = readUidFromRequest(req);
  if (!uid) return { status: "no_uid", findings: [] };
  try {
    const quota = await consumeAiQuota(uid);
    if (!quota.ok) return { status: "quota_exceeded", findings: [] };
  } catch (error) {
    logLlmFailure(error);
    return { status: "failed", findings: [] };
  }
  return runLlmRiskCheck(text, ruleTitles);
}

// POST /api/check-text
// Body: { text: string, llm?: boolean, share?: boolean }
// Returns: { summary, findings, llm: { status, findings, checkedChars? }, chars, shareId?, shareFailed? }
//   shareFailed: share was requested but nothing was saved
export async function POST(req: Request) {
  // IP-based rate limit (public endpoint). Lenient for non-LLM (cheap),
  // tighter for LLM mode (cost guard, on top of the daily per-uid AI quota).
  const fwd = req.headers.get("x-forwarded-for") || "";
  const ip = fwd.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const wantLlm = body?.llm === true;
  const wantShare = Boolean(body?.share);
  const rlLimit = wantLlm ? 5 : 30; // per minute per IP
  const rl = checkRateLimit(`check:${ip}:${wantLlm ? "llm" : "rules"}`, rlLimit);
  if (!rl.ok) {
    const retrySec = Math.ceil(rl.resetMs / 1000);
    return new NextResponse(
      JSON.stringify({ error: `rate limited (${rlLimit}/min per IP)`, retryAfter: retrySec }),
      {
        status: 429,
        headers: {
          "content-type": "application/json",
          "retry-after": String(retrySec),
        },
      },
    );
  }
  const text = String(body?.text ?? "");
  const llm = wantLlm;
  const share = wantShare;
  if (!text.trim()) return NextResponse.json({ error: "text required" }, { status: 400 });
  if (text.length > TEXT_MAX_CHARS) {
    return NextResponse.json({ error: "text too long (max 50,000 chars)" }, { status: 413 });
  }

  const ruleFindings = runTextOnlyRiskCheck(text);
  const llmResult: LlmResult = llm
    ? await runCountedLlmCheck(req, text, ruleFindings.map((f) => f.title))
    : { status: "off", findings: [] };

  // Combine for summary purposes — LLM red findings count too
  const combined = [...ruleFindings, ...llmResult.findings];
  const summary = summarizeRisk(combined);

  let shareId: string | undefined;
  if (share && process.env.DATABASE_URL) {
    try {
      const id = crypto.randomBytes(9).toString("base64url");
      const expiresAt = new Date(Date.now() + 30 * 86400_000); // 30 days
      await prisma.sharedCheck.create({
        data: {
          id,
          text: text.slice(0, 50_000),
          summary: summary as unknown as object,
          findings: combined as unknown as object,
          llmReason: ["off", "ok"].includes(llmResult.status) ? null : llmResult.status,
          expiresAt,
        },
      });
      shareId = id;
    } catch (err) {
      // Non-fatal — share creation failure shouldn't break the response.
      // Log the kind of error only: Prisma messages can quote the contract text.
      console.error("share create failed", (err as { code?: string }).code ?? (err as Error).name);
    }
  }

  const suggestion = suggestTemplate(text);
  const templateSuggestion = suggestion
    ? {
        templateId: suggestion.templateId,
        name: suggestion.template.name,
        score: suggestion.score,
        reasonMatches: suggestion.reasonMatches.slice(0, 4),
      }
    : null;

  return NextResponse.json({
    summary,
    findings: ruleFindings,
    llm: llmResult,
    chars: text.length,
    shareId,
    ...(share && !shareId ? { shareFailed: true } : {}),
    templateSuggestion,
  });
}
