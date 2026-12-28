import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const config = JSON.parse(readFileSync(path.resolve(__dirname, "../vercel.json"), "utf8"));
const deploymentEnabled = config.git?.deploymentEnabled;

describe("vercel.json 的分支部署設定", () => {
  it("派工分支不建預覽站", () => {
    expect(deploymentEnabled).toMatchObject({ "codex/**": false, "claude/**": false });
  });

  it("main 仍會自動部署", () => {
    // 整個設成 false 會連正式站一起關掉。
    expect(deploymentEnabled).not.toBe(false);
    // 關閉的規則一律要以「固定名稱/」開頭，這種規則不可能比對到 main；
    // 「main」「*」「**」「m*」都會在這裡失敗。
    const disabled = Object.entries(deploymentEnabled ?? {})
      .filter(([, enabled]) => enabled === false)
      .map(([pattern]) => pattern);
    for (const pattern of disabled) expect(pattern).toMatch(/^[\w-]+\//);
  });
});
