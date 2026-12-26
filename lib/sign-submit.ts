// 送出簽名與查詢簽署狀態，並決定簽署頁接下來該顯示什麼。
// 這裡不碰 React，讓斷線、伺服器錯誤與重送的情況都能單獨測。

import type { Locale } from "@/lib/i18n/dict";
import { contractSignStrings, signRejectedText } from "@/lib/i18n/pages/contract-sign";

/** recipient-sign 對已完成的合約回 403 時附帶的固定代碼。 */
export const ALREADY_SIGNED_CODE = "ALREADY_SIGNED";

/** 查狀態最多等 10 秒。 */
export const STATUS_TIMEOUT_MS = 10_000;

/**
 * 送出簽名最多等 65 秒。伺服器上限是 60 秒（recipient-sign 的 maxDuration），
 * 等得比它久，放棄等待時伺服器才不會還在處理同一份簽名。
 */
export const SUBMIT_TIMEOUT_MS = 65_000;

export type SignOutcome =
  /** 伺服器確認已完成；時間與信箱都是伺服器存的。信箱為 undefined 代表這次回應沒有附。 */
  | { kind: "signed"; signedAt: string | null; recipientEmail?: string | null }
  /** 伺服器確認還沒完成，可以再送一次。 */
  | { kind: "not-signed" }
  /** 連狀態都查不到，不知道有沒有簽成功。 */
  | { kind: "unknown" }
  /** 伺服器明確拒絕，例如連結無效或信箱格式不對。 */
  | { kind: "rejected"; error: unknown; status: number };

type SignLink = { id: string; token: string };
type SignSubmission = SignLink & {
  signature: string;
  recipientName?: string;
  recipientEmail?: string;
};

type JsonReply = { status: number; body: Record<string, unknown> };

/** 沒收到回應、逾時，或回來的不是 JSON 物件時，一律回 null。 */
async function requestJson(url: string, init: RequestInit, timeoutMs: number): Promise<JsonReply | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
      controller.abort();
    }, timeoutMs);
  });
  const reply = (async (): Promise<JsonReply | null> => {
    try {
      const res = await fetch(url, { ...init, cache: "no-store", signal: controller.signal });
      const body: unknown = await res.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) return null;
      return { status: res.status, body: body as Record<string, unknown> };
    } catch {
      return null;
    }
  })();

  try {
    return await Promise.race([reply, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const isSuccess = (status: number) => status >= 200 && status < 300;
const isRefusal = (status: number) => status >= 400 && status < 500;

/** 只查狀態，不會送出簽名。 */
export async function checkSignStatus({ id, token }: SignLink): Promise<SignOutcome> {
  const reply = await requestJson(
    `/api/contracts/${encodeURIComponent(id)}/sign-fetch?token=${encodeURIComponent(token)}`,
    { method: "GET" },
    STATUS_TIMEOUT_MS,
  );
  if (!reply) return { kind: "unknown" };

  const { status, body } = reply;
  if (isSuccess(status)) {
    switch (body.signingStatus) {
      case "FULLY_SIGNED":
        return {
          kind: "signed",
          signedAt: typeof body.recipientSignedAt === "string" ? body.recipientSignedAt : null,
          recipientEmail: typeof body.recipientEmail === "string" ? body.recipientEmail : null,
        };
      case "UNSIGNED":
      case "SENDER_SIGNED":
      case "AWAITING_RECIPIENT":
        return { kind: "not-signed" };
      default:
        return { kind: "unknown" };
    }
  }
  // 伺服器有回答，而且說這個連結找不到合約：不是網路問題，重查也不會變。
  if (status === 404 && typeof body.error === "string") {
    return { kind: "rejected", error: body.error, status };
  }
  return { kind: "unknown" };
}

/** 送出一次簽名；結果不明確時，用同一個連結查一次目前狀態。 */
export async function submitSignature({ id, token, ...submission }: SignSubmission): Promise<SignOutcome> {
  const reply = await requestJson(
    `/api/contracts/${encodeURIComponent(id)}/recipient-sign`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, ...submission }),
    },
    SUBMIT_TIMEOUT_MS,
  );

  if (reply) {
    const { status, body } = reply;
    if (
      isSuccess(status) &&
      body.signingStatus === "FULLY_SIGNED" &&
      typeof body.recipientSignedAt === "string"
    ) {
      return { kind: "signed", signedAt: body.recipientSignedAt };
    }
    if (isRefusal(status) && body.code !== ALREADY_SIGNED_CODE) {
      return { kind: "rejected", error: body.error, status };
    }
  }

  return checkSignStatus({ id, token });
}

/** 還沒完成時要給簽署人看的說明；已完成則沒有說明，直接切到完成畫面。 */
export function signNotice(
  outcome: SignOutcome,
  locale: Locale,
): { text: string; canRecheck: boolean } | null {
  const t = contractSignStrings[locale];
  switch (outcome.kind) {
    case "signed":
      return null;
    case "not-signed":
      return { text: t.notSigned, canRecheck: false };
    case "unknown":
      return { text: t.statusUnknown, canRecheck: true };
    case "rejected":
      return { text: signRejectedText(outcome.error, outcome.status, locale), canRecheck: false };
  }
}
