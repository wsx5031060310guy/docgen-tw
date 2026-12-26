import { describe, expect, it } from "vitest";
import { numberToChinese } from "@/lib/numberToChinese";
import { buildContractDocument } from "@/lib/templates";

const DIGITS = "零壹貳參肆伍陸柒捌玖";
const UNITS: Record<string, number> = { 拾: 10, 佰: 100, 仟: 1000 };
const SCALES: Record<string, string> = { 萬: "0000", 億: "00000000", 兆: "000000000000" };

/** 只給測試用：把國字金額轉回數字字串。用 BigInt，十六位數也不會少一塊錢。 */
function chineseToNumber(chinese: string): string {
  const [whole, fraction] = chinese.split("點");
  let total = BigInt(0);
  let section = 0;
  let digit = 0;
  for (const char of whole) {
    if (DIGITS.includes(char)) {
      digit = DIGITS.indexOf(char);
    } else if (UNITS[char]) {
      section += digit * UNITS[char];
      digit = 0;
    } else if (SCALES[char]) {
      total += BigInt(`${section + digit}${SCALES[char]}`);
      section = 0;
      digit = 0;
    } else {
      throw new Error(`看不懂的國字：${char}`);
    }
  }
  total += BigInt(section + digit);
  if (fraction === undefined) return String(total);
  return `${total}.${[...fraction].map((char) => DIGITS.indexOf(char)).join("")}`;
}

/** 固定種子的亂數（mulberry32），每次跑都是同一批數字。 */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 轉過去再轉回來不一樣，或「零」的位置不對，就回傳問題說明。 */
function roundTripProblem(value: string): string | null {
  const chinese = numberToChinese(value);
  if (!/^[零壹貳參肆伍陸柒捌玖拾佰仟萬億兆]+$/.test(chinese)) return `${value} → 「${chinese}」有不該出現的字`;
  if (chineseToNumber(chinese) !== value) return `${value} → ${chinese} → ${chineseToNumber(chinese)}`;
  if (chinese.includes("零零")) return `${value} → ${chinese} 有連續兩個零`;
  if (value !== "0" && chinese.endsWith("零")) return `${value} → ${chinese} 結尾有零`;
  return null;
}

describe("numberToChinese 小數", () => {
  it("120000.50 是「壹拾貳萬點伍」，不是「壹仟貳佰萬伍拾」", () => {
    expect(numberToChinese("120000.50")).toBe("壹拾貳萬點伍");
  });

  it.each([
    ["1200.5", "壹仟貳佰點伍"],
    ["120000.00", "壹拾貳萬"],
    ["120000.5", "壹拾貳萬點伍"],
    ["1200.05", "壹仟貳佰點零伍"],
    ["0.5", "零點伍"],
    ["0.00", "零"],
    ["99.999", "玖拾玖點玖玖玖"],
    [1200.5, "壹仟貳佰點伍"],
  ])("%s → %s", (input, expected) => {
    expect(numberToChinese(input)).toBe(expected);
  });
});

describe("numberToChinese 全形、幣別與分隔符號", () => {
  it.each([
    ["120,500", "壹拾貳萬零伍佰"],
    ["NT$36,000", "參萬陸仟"],
    ["nt$ 36,000", "參萬陸仟"],
    ["$36000", "參萬陸仟"],
    ["新臺幣36,000元整", "參萬陸仟"],
    ["新台幣 36000 元", "參萬陸仟"],
    ["新臺幣 NT$36,000 整", "參萬陸仟"],
    ["１２００００", "壹拾貳萬"],
    ["１２０，０００．５", "壹拾貳萬點伍"],
    ["ＮＴ＄３６，０００", "參萬陸仟"],
    [" 120 000　", "壹拾貳萬"],
    ["00036000", "參萬陸仟"],
  ])("%s → %s", (input, expected) => {
    expect(numberToChinese(input)).toBe(expected);
  });
});

describe("numberToChinese 萬與億", () => {
  it.each([
    ["12萬", "壹拾貳萬"],
    ["12 萬元整", "壹拾貳萬"],
    ["1.5萬", "壹萬伍仟"],
    ["１．５萬", "壹萬伍仟"],
    ["2億", "貳億"],
    ["1.00000001億", "壹億零壹"],
    // 用 JavaScript 直接乘會變成 11299.999999999998、5699.999999999999、10009.999999999998
    ["1.13萬", "壹萬壹仟參佰"],
    ["0.57萬", "伍仟柒佰"],
    ["1.001萬", "壹萬零壹拾"],
    ["1.23456萬", "壹萬貳仟參佰肆拾伍點陸"],
    ["0.00005萬", "零點伍"],
    ["0萬", "零"],
  ])("%s → %s", (input, expected) => {
    expect(numberToChinese(input)).toBe(expected);
  });
});

describe("numberToChinese 看不懂就留空白", () => {
  it.each([
    "-5", "－５", "NT$-5", "3萬5千", "約12萬", "12萬-15萬", "1.2.3", "abc", "12abc", "1e5", "NT$",
    "萬", "12萬億", "5千", "12%", "12元5", "5.", ".5", "一萬",
    // 兩個數字並列或歐式小數，接起來會變成別的金額
    "120000 130000", "120,000 130,000", "1200,1500", "100,50", "1.200,50",
  ])("%s → 空字串", (input) => {
    expect(numberToChinese(input)).toBe("");
  });

  it.each([undefined, null, "", "   ", "　", NaN, Infinity, -5, 1e21])("%s → 空字串", (input) => {
    expect(numberToChinese(input)).toBe("");
  });

  it.each([0, "0"])("%s → 零", (input) => {
    expect(numberToChinese(input)).toBe("零");
  });
});

describe("numberToChinese 補零", () => {
  it.each([
    ["100500", "壹拾萬零伍佰"],
    ["10500", "壹萬零伍佰"],
    ["10005", "壹萬零伍"],
    ["100000001", "壹億零壹"],
    ["100010000", "壹億零壹萬"],
    ["100001000", "壹億零壹仟"],
    ["1001000", "壹佰萬壹仟"],
    ["20304050", "貳仟零參拾萬肆仟零伍拾"],
    ["1000000000001", "壹兆零壹"],
  ])("%s → %s", (input, expected) => {
    expect(numberToChinese(input)).toBe(expected);
    expect(numberToChinese(Number(input))).toBe(expected);
  });
});

describe("numberToChinese 位數上限", () => {
  it("十六位數一塊錢都不會少", () => {
    expect(numberToChinese("9999999999999999")).toBe(
      "玖仟玖佰玖拾玖兆玖仟玖佰玖拾玖億玖仟玖佰玖拾玖萬玖仟玖佰玖拾玖",
    );
    expect(numberToChinese("9007199254740993")).toBe(
      "玖仟零柒兆壹仟玖佰玖拾貳億伍仟肆佰柒拾肆萬零玖佰玖拾參",
    );
    expect(numberToChinese("9999兆")).toBe("");
  });

  it.each(["10000000000000000", 10000000000000000, "1000000000000萬", "100000000億"])(
    "%s 超過十六位，回空字串",
    (input) => {
      expect(numberToChinese(input)).toBe("");
    },
  );
});

describe("numberToChinese 轉過去再轉回來", () => {
  it("反向函式本身是對的", () => {
    expect(chineseToNumber("壹拾貳萬點伍")).toBe("120000.5");
    expect(chineseToNumber("貳仟零參拾萬肆仟零伍拾")).toBe("20304050");
    expect(chineseToNumber("壹億零壹")).toBe("100000001");
  });

  it("0 到 20,000 每一個整數", () => {
    const problems: string[] = [];
    for (let n = 0; n <= 20_000; n++) {
      const problem = roundTripProblem(String(n));
      if (problem) problems.push(problem);
    }
    expect(problems).toEqual([]);
  });

  it("1 萬到 9,999 兆之間固定種子的 5,000 個整數", () => {
    const random = seededRandom(20261226);
    const max = BigInt("9999000000000000");
    const values: string[] = [];
    while (values.length < 5000) {
      // 位數 5 到 16 平均分布，並刻意多放 0，才測得到補零
      const length = 5 + Math.floor(random() * 12);
      let value = String(1 + Math.floor(random() * 9));
      while (value.length < length) value += random() < 0.4 ? "0" : Math.floor(random() * 10);
      if (BigInt(value) <= max) values.push(value);
    }
    expect(new Set(values.map((value) => value.length)).size).toBe(12);
    expect(values.map(roundTripProblem).filter(Boolean)).toEqual([]);
  });
});

describe("合約條文的國字與數字", () => {
  const DOCUMENTS = [
    ["承攬", "freelance", "amount"],
    ["借貸", "loan", "amount"],
    ["委任", "consign", "fee"],
    ["勞動", "employ", "salary"],
    ["買賣", "sale", "price"],
    ["催款通知書", "dunning", "amount_owed"],
  ] as const;

  function amountIn(templateId: string, field: string, amount: string) {
    const document = buildContractDocument(templateId, {
      party_a_name: "測試甲公司",
      party_b_name: "測試乙公司",
      [field]: amount,
    });
    const text = document.clauses.map((clause) => clause.body).join("\n");
    const matches = [...text.matchAll(/新臺幣 (\S+) 元整（NT\$ ([^）]+)）/g)];
    expect(matches).toHaveLength(1);
    return { chinese: matches[0][1], number: matches[0][2] };
  }

  it.each(DOCUMENTS)("%s：120000.5 的國字與數字相等", (_name, templateId, field) => {
    const { chinese, number } = amountIn(templateId, field, "120000.5");
    expect(number).toBe("120000.5");
    expect(chinese).toBe("壹拾貳萬點伍");
    expect(chineseToNumber(chinese)).toBe(number);
  });

  it.each(DOCUMENTS)("%s：3萬5千 的國字是空白底線", (_name, templateId, field) => {
    const { chinese, number } = amountIn(templateId, field, "3萬5千");
    expect(number).toBe("3萬5千");
    expect(chinese).toMatch(/^_+$/);
  });
});
