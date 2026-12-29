import { beforeEach, describe, expect, it, vi } from "vitest";

const draft = vi.hoisted(() => ({ claimed: false, lookups: 0 }));
const signatures = vi.hoisted(() => ({ count: 0, pause: null as Promise<void> | null }));

vi.mock("@/lib/services/signing_service", () => ({
  persistSignaturePng: async () => {
    if (signatures.pause) await signatures.pause;
    return { url: `/fake-${++signatures.count}.png`, sha256: "fakehash" };
  },
}));
vi.mock("@/lib/billing", () => ({
  getBillingStatus: async () => ({ quotaExceeded: false }),
  incrementUsage: vi.fn(),
  newUid: () => "anonymous-new",
  readUidFromRequest: (req: Request) => req.headers.get("x-test-owner"),
  writeUidCookie: () => {},
}));
vi.mock("@/lib/contract-bot", () => ({
  claimDraft: async () => {
    if (draft.claimed) return null;
    draft.claimed = true;
    return { id: "draft-1", uid: "draft-owner" };
  },
  findDraft: async () => { draft.lookups += 1; return { id: "draft-1", uid: "draft-owner" }; },
  markDraftContract: async () => {},
  releaseDraft: async () => { draft.claimed = false; },
}));

import { POST } from "@/app/api/contracts/route";
import { findContractById } from "@/lib/contract-store";
import { incrementUsage } from "@/lib/billing";

const values = { party_a_name: "王測試", party_b_name: "李虛構", purpose: "測試合作" };
const send = async (owner: string, submissionId: string, changed = values, signature = "sig", extra = {}) => {
  const response = await POST(new Request("http://localhost/api/contracts", {
    method: "POST", headers: { "x-test-owner": owner },
    body: JSON.stringify({ templateId: "nda", values: changed, partyASignature: signature, submissionId, ...extra }),
  }));
  return { status: response.status, body: await response.json() };
};

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.mocked(incrementUsage).mockClear();
  draft.claimed = false;
  draft.lookups = 0;
  signatures.count = 0;
  signatures.pause = null;
});

describe("建立合約冪等", () => {
  it("連送兩次與同時送兩次只建立一筆，回傳原內容且只扣一次", async () => {
    const key = crypto.randomUUID();
    const first = await send("same-person", key);
    const retry = await send("same-person", key, { purpose: values.purpose, party_b_name: values.party_b_name, party_a_name: values.party_a_name });
    expect(first.status).toBe(201);
    expect(retry).toMatchObject({ status: 200, body: { id: first.body.id, alreadyCreated: true } });
    expect((await findContractById(first.body.id))?.values.purpose).toBe("測試合作");
    expect(incrementUsage).toHaveBeenCalledTimes(1);

    const parallelKey = crypto.randomUUID();
    const [a, b] = await Promise.all([send("same-person", parallelKey), send("same-person", parallelKey)]);
    expect(a.body.id).toBe(b.body.id);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(incrementUsage).toHaveBeenCalledTimes(2);
  });

  it("改一個字換編號、不同擁有者同編號、按再建立一份換編號，均建立新筆", async () => {
    const key = crypto.randomUUID();
    const first = await send("owner-a", key);
    const edited = await send("owner-a", crypto.randomUUID(), { ...values, purpose: "測試合作！" });
    const other = await send("owner-b", key);
    const again = await send("owner-a", crypto.randomUUID());
    expect([first, edited, other, again].map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(new Set([first, edited, other, again].map((r) => r.body.id)).size).toBe(4);
  });

  it("斷線後同一擁有者重整重送可找回，猜別人的編號拿不到", async () => {
    const key = crypto.randomUUID();
    const first = await send("owner-secret", key);
    const stolen = await send("owner-stranger", key);
    const recovered = await send("owner-secret", key, values, "re-signed after reload");
    expect(recovered).toMatchObject({ status: 200, body: { id: first.body.id, alreadyCreated: true } });
    expect(recovered.body.senderSignatureUrl).toBe(first.body.senderSignatureUrl);
    expect(stolen.body.id).not.toBe(first.body.id);
    expect(stolen.body.signingToken).not.toBe(first.body.signingToken);
    expect(await send("owner-secret", key, { ...values, purpose: "其他內容" })).toMatchObject({ status: 409 });
  });

  it("草稿連結已用過，仍能用原送出編號找回合約", async () => {
    const key = crypto.randomUUID();
    const extra = { draftId: "draft-1", draftToken: "draft-token" };
    const first = await send("visitor", key, values, "sig", extra);
    const retry = await send("visitor", key, values, "new-signature", extra);
    expect(first.status).toBe(201);
    expect(retry).toMatchObject({ status: 200, body: { id: first.body.id, alreadyCreated: true } });
    expect(retry.body.uid).toBeUndefined();
    expect(incrementUsage).toHaveBeenCalledTimes(1);
  });

  it("草稿的兩個同時請求，第二個等第一份存好後取回", async () => {
    let release!: () => void;
    signatures.pause = new Promise<void>((resolve) => { release = resolve; });
    const key = crypto.randomUUID();
    const extra = { draftId: "draft-1", draftToken: "draft-token" };
    const first = send("visitor", key, values, "sig", extra);
    await vi.waitFor(() => expect(draft.claimed).toBe(true));
    const second = send("visitor", key, values, "sig", extra);
    await vi.waitFor(() => expect(draft.lookups).toBeGreaterThan(0));
    release();
    const [a, b] = await Promise.all([first, second]);
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.id).toBe(a.body.id);
    expect(incrementUsage).toHaveBeenCalledTimes(1);
  });
});
