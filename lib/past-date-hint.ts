import type { Locale } from "./i18n/dict";
import { parseDateLoose, parseTermDates, todayInTaipei } from "./milestone-parser";

// 只有約定「將來」的欄位才提醒；到職日（可能補簽）、催款與存證信函的日期本來就常是過去。
const DATE_READERS: Record<string, (value: unknown) => Date | undefined> = {
  deadline: parseDateLoose,
  term: (value) => {
    const term = parseTermDates(value);
    return term?.end ?? term?.start;
  },
};

export function hasPastDateHint(fieldId: string): boolean {
  return Object.hasOwn(DATE_READERS, fieldId);
}

/** 同月同日落在今天（含）以後最近的那一年；2 月 29 日只會落在閏年。 */
function nextYearFor(date: Date, today: Date): number {
  let year = today.getFullYear();
  for (;;) {
    const candidate = new Date(year, date.getMonth(), date.getDate());
    if (candidate.getMonth() === date.getMonth() && candidate >= today) return year;
    year += 1;
  }
}

/** 日期讀得懂而且早於台灣的今天時，回傳欄位下方的提醒；其餘回 undefined。只提醒，不擋送出。 */
export function pastDateHint(
  fieldId: string,
  value: unknown,
  locale: Locale,
  now: Date = new Date(),
): string | undefined {
  if (!hasPastDateHint(fieldId)) return undefined;
  const date = DATE_READERS[fieldId](value);
  const today = todayInTaipei(now);
  if (!date || date >= today) return undefined;
  const year = nextYearFor(date, today);
  return locale === "en"
    ? `This date has passed. Did you mean ${year}?`
    : `這個日期已經過了，是不是要填 ${year} 年？`;
}
