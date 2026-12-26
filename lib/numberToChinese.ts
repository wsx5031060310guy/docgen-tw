const DIGITS = ["零", "壹", "貳", "參", "肆", "伍", "陸", "柒", "捌", "玖"];
const UNITS = ["仟", "佰", "拾", ""];
const GROUPS = ["兆", "億", "萬", ""];
const MAX_INTEGER_DIGITS = 16;

// 整數（逗號或空白只能是千分位）＋小數＋最多一個「萬」或「億」。
const AMOUNT =
  /^(\d+|\d{1,3}(?:\s*,\s*\d{3})+|\d{1,3}(?:\s+\d{3})+)(?:\.(\d+))?\s*([萬億]?)$/;

// 國字大寫金額（壹貳參…），整數最多到兆（16 位）。
// 看不懂的寫法回空字串，合約會印成底線；不可以猜，否則國字會跟旁邊的數字不一樣。
// 全程用字串處理，不經過 JavaScript 的浮點數，大數與小數才不會有誤差。
export function numberToChinese(n: string | number | undefined | null): string {
  if (n === undefined || n === null) return "";
  const amount = String(n)
    .replace(/[\uff01-\uff5e]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .trim()
    .replace(/^(?:NT\$|\$|新[臺台]幣|\s)+/i, "")
    .replace(/(?:元整|元|整)$/, "")
    .trim();
  const match = AMOUNT.exec(amount);
  if (!match) return "";

  // 乘上萬或億＝小數點往右移 4 或 8 位。
  const shift = match[3] === "萬" ? 4 : match[3] === "億" ? 8 : 0;
  const decimals = (match[2] ?? "").padEnd(shift, "0");
  const integer = (match[1].replace(/[,\s]/g, "") + decimals.slice(0, shift)).replace(/^0+/, "");
  const fraction = decimals.slice(shift).replace(/0+$/, "");
  if (integer.length > MAX_INTEGER_DIGITS) return "";

  const whole = integerToChinese(integer) || "零";
  return fraction ? `${whole}點${Array.from(fraction, (d) => DIGITS[Number(d)]).join("")}` : whole;
}

function integerToChinese(integer: string): string {
  const padded = integer.padStart(MAX_INTEGER_DIGITS, "0");
  let out = "";
  GROUPS.forEach((group, g) => {
    const part = padded.slice(g * 4, g * 4 + 4);
    if (part === "0000") return;
    // 跳過的 0 先不寫，等後面還有數字才補一個「零」；段尾的 0 不帶到下一段，
    // 所以 1001000 是「壹佰萬壹仟」。整段都是 0 時，要看下一段是不是接在它後面。
    let skippedZero = g > 0 && padded.slice(g * 4 - 4, g * 4) === "0000";
    Array.from(part, Number).forEach((digit, i) => {
      if (digit === 0) {
        skippedZero = true;
        return;
      }
      if (skippedZero && out) out += "零";
      out += DIGITS[digit] + UNITS[i];
      skippedZero = false;
    });
    out += group;
  });
  return out;
}

function taipeiParts(date: Date): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

// 標示只用英文與數字：PDF 簽名下方的 Courier 字型沒有中文字。
export function formatTaipeiTime(date: Date): string {
  const p = taipeiParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} (UTC+8)`;
}

export function todayMinguo(date: Date = new Date()): string {
  const p = taipeiParts(date);
  return `中華民國 ${Number(p.year) - 1911} 年 ${Number(p.month)} 月 ${Number(p.day)} 日`;
}
