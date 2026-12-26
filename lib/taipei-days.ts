const DAY = 86400000;
const TAIPEI_OFFSET = 8 * 3600000;

const taipeiDay = (d: Date) => Math.floor((d.getTime() + TAIPEI_OFFSET) / DAY);

/** 兩個時間點的台灣日期相差幾天（只看日期，不看幾點）。 */
export function taipeiDaysBetween(from: Date, to: Date): number {
  return taipeiDay(to) - taipeiDay(from);
}
