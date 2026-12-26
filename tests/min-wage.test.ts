import { afterEach, describe, expect, it, vi } from "vitest";
import { runRiskCheck } from "@/lib/risk-rules";

const minWage = (at: string, salary: string) => {
  vi.setSystemTime(new Date(at));
  return runRiskCheck({ templateId: "employ", values: { salary }, fullText: "" }).find((f) => f.id === "employ-below-min-wage")?.params?.minWage;
};

describe("基本工資依台灣日期換新", () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ["2026-12-31T23:59:00+08:00", "29499", 29500],
    ["2026-12-31T23:59:00+08:00", "29500", undefined],
    ["2027-01-01T00:00:00+08:00", "30899", 30900],
    ["2027-01-01T00:00:00+08:00", "30900", undefined],
    ["2028-06-01T00:00:00+08:00", "30899", 30900],
  ])("%s 月薪 %s → %s", (at, salary, expected) => {
    vi.useFakeTimers();
    expect(minWage(at, salary)).toBe(expected);
  });
});
