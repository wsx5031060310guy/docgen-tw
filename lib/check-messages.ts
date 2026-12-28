// 快檢（/check、/en/check、/shared/check）給使用者看的失敗說明與提醒。
// 接口回傳的 error／reason 是給程式看的，畫面一律經過這裡換成看得懂的話。

import type { Locale } from "./i18n/dict";

/** 一次最多可以檢查的字數（接口與畫面共用）。 */
export const TEXT_MAX_CHARS = 50_000;

/** 沒有任何提醒時的說明：規則只認得固定寫法，不能讓人以為合約就沒問題。 */
export const NO_HIT_NOTE = {
  zh: "沒有查到已知的高風險寫法。這裡是用固定規則比對字句，換一種寫法可能查不出來，沒有提醒不代表沒有問題；重要合約請找律師看過。",
  en: "No known risky wording was found. This check matches fixed rules, so a clause worded another way can slip through. No warning does not mean the contract is safe; have a lawyer review anything important.",
} as const;

/** 有列出提醒時接在清單後面：只列出查得到的，沒列出的條款不能當成沒問題。 */
export const SOME_HIT_NOTE = {
  zh: "這裡只列出固定規則查得到的寫法；沒有列出的條款，不代表沒有問題。",
  en: "Only wording that matches our fixed rules is listed. A clause that is not listed may still be a problem.",
} as const;

export type CheckFailure =
  | { kind: "network" }
  | { kind: "http"; status: number; retryAfter?: number };

const num = (n: number) => n.toLocaleString("en-US");

export function tooLongMessage(locale: Locale, chars: number): string {
  return locale === "en"
    ? `Your text is ${num(chars)} characters; the limit is ${num(TEXT_MAX_CHARS)}. Please split it and paste one part at a time. Your text is still in the box.`
    : `目前有 ${num(chars)} 字，上限是 ${num(TEXT_MAX_CHARS)} 字。請分段貼上，一次檢查一段；你貼的文字還在輸入框裡。`;
}

/** 檢查沒有完成時的說明：發生什麼事、下一步怎麼做。 */
export function checkFailureMessage(
  locale: Locale,
  failure: CheckFailure,
  { chars, usedAi = false }: { chars: number; usedAi?: boolean },
): string {
  const en = locale === "en";
  const kept = en ? "Your text is still in the box." : "你貼的文字還在輸入框裡。";

  if (failure.kind === "network") {
    return en
      ? `We couldn't reach the server, so the check didn't finish. Check your internet connection and try again. ${kept}`
      : `沒有連上網路，或連線中途斷了，這次沒有完成檢查。請確認網路後再按一次。${kept}`;
  }

  const { status, retryAfter } = failure;
  if (status === 413) return tooLongMessage(locale, chars);
  if (status === 429) {
    if (en) {
      const wait = retryAfter ? `about ${retryAfter} second${retryAfter === 1 ? "" : "s"}` : "about a minute";
      return `Too many checks in a short time. Please try again in ${wait}. ${kept}`;
    }
    return `檢查得太頻繁了，請在大約 ${retryAfter ? `${retryAfter} 秒` : "1 分鐘"}後再試。${kept}`;
  }
  if (status === 408 || status === 504) {
    if (en) {
      return usedAi
        ? `The server took too long, so the check didn't finish. Turn off the AI check and try again. ${kept}`
        : `The server took too long, so the check didn't finish. Try again in a moment, or paste a shorter section. ${kept}`;
    }
    return usedAi
      ? `伺服器處理太久，這次沒有完成檢查。建議取消勾選「AI 補充檢查」再試一次。${kept}`
      : `伺服器處理太久，這次沒有完成檢查。請稍後再試，或分段貼上。${kept}`;
  }
  if (status === 400) {
    return en
      ? "We couldn't read any contract text. Please paste it again and retry."
      : "沒有讀到合約文字，請重新貼上後再試一次。";
  }
  return en
    ? `Something went wrong on our server, so the check didn't finish. Please try again in a minute. ${kept}`
    : `我們的伺服器出了問題，這次沒有完成檢查。請過一分鐘再試一次。${kept}`;
}

function retrySeconds(...values: unknown[]): number | undefined {
  for (const value of values) {
    const seconds = Math.ceil(Number(value));
    if (Number.isFinite(seconds) && seconds > 0) return seconds;
  }
  return undefined;
}

/** 呼叫快檢接口。斷線、逾時回網頁、回應不是 JSON 都會變成 failure，不會丟例外。 */
export async function requestCheck<T>(
  body: { text: string; llm?: boolean; share?: boolean },
): Promise<{ ok: true; data: T } | { ok: false; failure: CheckFailure }> {
  let response: Response;
  let raw: string;
  try {
    response = await fetch("/api/check-text", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    raw = await response.text();
  } catch {
    return { ok: false, failure: { kind: "network" } };
  }

  let data: { retryAfter?: unknown; summary?: unknown } | null = null;
  try {
    data = JSON.parse(raw);
  } catch {
    // 逾時或平台錯誤會回網頁，下面依狀態碼說明。
  }
  if (response.ok && data?.summary) return { ok: true, data: data as T };
  return {
    ok: false,
    failure: {
      kind: "http",
      status: response.status,
      retryAfter: retrySeconds(data?.retryAfter, response.headers.get("retry-after")),
    },
  };
}

export function shareFailedMessage(locale: Locale): string {
  return locale === "en"
    ? "The share link wasn't created and your contract was not saved. You can try again."
    : "分享連結沒有產生成功，合約沒有被保存；可以再按一次";
}

export function staleResultMessage(locale: Locale): string {
  return locale === "en" ? "These are the results of your previous check." : "這是上一次的檢查結果";
}

const TAIPEI = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Taipei",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h23",
});

function taipeiParts(date: Date): Record<string, string> {
  return Object.fromEntries(TAIPEI.formatToParts(date).map((part) => [part.type, part.value]));
}

/** 台灣日期，例如 2026/12/27。 */
export function formatTaipeiDate(date: Date): string {
  const p = taipeiParts(date);
  return `${p.year}/${p.month}/${p.day}`;
}

/** 台灣日期與時間，例如 2026/12/27 上午 1:30。 */
export function formatTaipeiDateTime(date: Date): string {
  const p = taipeiParts(date);
  const hour = Number(p.hour);
  return `${formatTaipeiDate(date)} ${hour < 12 ? "上午" : "下午"} ${hour % 12 || 12}:${p.minute}`;
}
