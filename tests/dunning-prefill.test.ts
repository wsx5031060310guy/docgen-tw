import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { milestone: { findUnique: db.findUnique } } }));

import { GET } from "@/app/api/milestones/[id]/dunning-prefill/route";
import { signUid } from "@/lib/billing";

const A = { name: "好好有限公司", address: "臺北市測試路 1 號" };
const B = { name: "陳設計", address: "臺中市範例街 2 號" };

function milestone(templateId: string, extra: Record<string, string> = {}) {
  return {
    id: "m1", contractId: "c1", kind: "PAYMENT", status: "PENDING",
    title: "尾款 40%", amount: 48000, dueDate: new Date(2026, 10, 30),
    contract: {
      uid: "owner", templateId,
      values: {
        party_a_name: A.name, party_a_address: A.address,
        party_b_name: B.name, party_b_address: B.address,
        sign_date: "2026/10/01", ...extra,
      },
    },
  };
}

function call(uid?: string) {
  const headers = new Headers();
  if (uid) headers.set("cookie", `docgen_uid=${encodeURIComponent(signUid(uid))}`);
  return GET(new Request("http://localhost/api/milestones/m1/dunning-prefill", { headers }), {
    params: Promise.resolve({ id: "m1" }),
  });
}

async function prefill(templateId: string, extra?: Record<string, string>) {
  db.findUnique.mockResolvedValue(milestone(templateId, extra));
  const res = await call("owner");
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.templateId).toBe("dunning");
  return body.values as Record<string, string>;
}

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "postgresql://fake.invalid/none");
  vi.stubEnv("UID_COOKIE_SECRET", "test-uid-secret");
  db.findUnique.mockReset();
});

describe("催款通知書帶入", () => {
  it("承攬合約尾款逾期，債權人是乙方陳設計、債務人是甲方好好有限公司", async () => {
    const v = await prefill("freelance");
    expect({ 債權人: v.party_a_name, 債務人: v.party_b_name }).toEqual({ 債權人: "陳設計", 債務人: "好好有限公司" });
  });

  it.each([
    ["freelance", B, A, "接案 / 承攬合約"],
    ["consign", B, A, "委任契約"],
    ["employ", B, A, "勞動契約"],
    ["loan", A, B, "消費借貸契約"],
    ["sale", A, B, "買賣契約"],
    ["lease", A, B, "租賃契約"],
    ["nda", A, B, "保密協議 NDA"],
  ])("%s：姓名、地址與緣由", async (templateId, creditor, debtor, name) => {
    const v = await prefill(templateId);
    expect(v).toEqual({
      party_a_name: creditor.name, party_a_address: creditor.address,
      party_b_name: debtor.name, party_b_address: debtor.address,
      contract_subject: `2026/10/01 簽訂之${name}：尾款 40%`,
      original_due_date: "2026/11/30", amount_owed: "48000", interest_rate: "5", grace_days: "7",
    });
    expect(v).not.toHaveProperty("sign_date");
  });

  it("自訂範本用使用者填的契約名稱", async () => {
    const v = await prefill("custom", { title: "社群代操服務契約" });
    expect(v.contract_subject).toBe("2026/10/01 簽訂之社群代操服務契約：尾款 40%");
    expect(v.party_a_name).toBe(A.name);
  });

  it("沒有登入回 401，不查資料庫", async () => {
    expect((await call()).status).toBe(401);
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it("別人的款項回 403，不帶出內容", async () => {
    db.findUnique.mockResolvedValue(milestone("freelance"));
    const res = await call("someone-else");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "not your milestone" });
  });
});
