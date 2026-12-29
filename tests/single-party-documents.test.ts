import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContractComplete } from "@/components/ContractComplete";
import { ContractPreview } from "@/components/ContractPreview";
import ContractViewPage from "@/app/contracts/[id]/page";
import ContractsListPage from "@/app/contracts/page";
import NewContractPage from "@/app/contracts/new/page";
import { renderContractPdf, type PdfInput } from "@/lib/pdf/render";
import { getTemplate, TEMPLATES } from "@/lib/templates";

type Locale = "zh-Hant" | "en";
const route = vi.hoisted(() => ({ pathname: "/", search: "" }));
// Initial values for the next useState calls of the page under test; undefined keeps the original value.
const states = vi.hoisted(() => ({ queue: [] as unknown[] }));

vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(route.search),
}));
vi.mock("@/components/TopNav", () => ({ TopNav: () => null }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const queued = states.queue.shift();
      return actual.useState(queued === undefined ? initial : queued);
    },
  };
});
// Keep the real document tree and collect its text instead of drawing a PDF.
vi.mock("@react-pdf/renderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-pdf/renderer")>()),
  renderToBuffer: async (element: ReactElement) => Buffer.from(collect(element)),
}));

function collect(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collect).join("");
  if (!isValidElement(node)) return "";
  const { type, props } = node as ReactElement<{ children?: ReactNode; src?: string }>;
  if (typeof type === "function") return collect((type as (p: unknown) => ReactNode)(props));
  if (props.src) return `[image ${props.src}]\n`;
  const text = Children.toArray(props.children).map(collect).join("");
  return type === "TEXT" ? `${text}\n` : text;
}

const SIG_A = "data:image/png;base64,QUFB";
const SIG_B = "data:image/png;base64,QkJC";
const NAMES = { party_a_name: "王測試", party_b_name: "李虛構" };
const SIGN_DATE = "中華民國 115 年 12 月 26 日";
const CJK = /[㐀-鿿]/u;

const pdfText = async (templateId: string, signatures: Partial<PdfInput> = {}) =>
  (await renderContractPdf({ contractId: "demo", templateId, values: { ...NAMES, sign_date: SIGN_DATE }, ...signatures })).toString();
const previewHtml = (templateId: string, props: { sigA?: string; sigB?: string; draft?: boolean } = {}) =>
  renderToStaticMarkup(createElement(ContractPreview, { template: getTemplate(templateId)!, values: { ...NAMES, sign_date: SIGN_DATE }, ...props }));

const LABELS: Record<string, [string, string]> = {
  freelance: ["甲方（定作人）", "乙方（承攬人）"],
  nda: ["甲方", "乙方"],
  loan: ["甲方（貸與人）", "乙方（借用人）"],
  consign: ["甲方（委任人）", "乙方（受任人）"],
  employ: ["甲方（雇主）", "乙方（勞工）"],
  lease: ["甲方（出租人）", "乙方（承租人）"],
  sale: ["甲方（出賣人）", "乙方（買受人）"],
  dunning: ["甲方（債權人）", "乙方（債務人）"],
  "cert-mail": ["甲方（寄件人）", "乙方（收件人）"],
  custom: ["甲方", "乙方"],
};
const SINGLE: [string, string, string][] = [
  ["dunning", "債權人", "債務人"],
  ["cert-mail", "寄件人", "收件人"],
];

beforeEach(() => {
  states.queue = [];
  route.pathname = "/";
  route.search = "";
});

describe("single-party PDF", () => {
  it.each(SINGLE)("%s is final once the sender has signed", async (id, roleA, roleB) => {
    const text = await pdfText(id, { senderSignatureUrl: SIG_A });
    expect(text).not.toContain("D R A F T");
    expect(text).not.toContain("待乙方簽署");
    expect(text).not.toContain("立契約書");
    expect(text).not.toContain("簽約日期");
    expect(text).toContain("狀態：已簽名（單方文件，不需對方簽署）");
    expect(text).toContain(`${roleA}　王測試　·　${roleB}　李虛構`);
    expect(text).toContain(`·　日期 ${SIGN_DATE}`);
    expect(text).toContain(`\n日期： ${SIGN_DATE}`);
    expect(text).toContain(`[image ${SIG_A}]`);
    expect(text).not.toContain(LABELS[id][1]);
    expect(text).not.toContain("乙方簽署");
  });

  it.each(SINGLE)("%s stays a draft without a signature", async (id) => {
    const text = await pdfText(id);
    expect(text).toContain("D R A F T");
    expect(text).toContain("狀態：草稿");
    expect(text).not.toContain("已簽名");
  });

  it.each(SINGLE)("%s signed earlier by both parties keeps both signatures", async (id) => {
    const text = await pdfText(id, { senderSignatureUrl: SIG_A, recipientSignatureUrl: SIG_B });
    expect(text).toContain(`[image ${SIG_A}]`);
    expect(text).toContain(`[image ${SIG_B}]`);
    expect(text).toContain(LABELS[id][1]);
    expect(text).toContain("狀態：已雙方簽署");
    expect(text).not.toContain("D R A F T");
  });

  it("keeps two-party contracts a draft until both have signed", async () => {
    const text = await pdfText("freelance", { senderSignatureUrl: SIG_A });
    expect(text).toContain("D R A F T");
    expect(text).toContain("狀態：草稿（待乙方簽署）");
    // 乙方建立並先簽：等的是甲方
    expect(await pdfText("freelance", { recipientSignatureUrl: SIG_B })).toContain("狀態：草稿（待甲方簽署）");
    expect(text).toContain("立契約書人　王測試（甲方）　·　李虛構（乙方）");
    expect(text).toContain(`簽約日期 ${SIGN_DATE}`);
    const signed = await pdfText("freelance", { senderSignatureUrl: SIG_A, recipientSignatureUrl: SIG_B });
    expect(signed).not.toContain("D R A F T");
    expect(signed).toContain("狀態：已雙方簽署");
  });
});

describe("signature labels", () => {
  it("covers every template and marks only the two notices as single-party", () => {
    expect(TEMPLATES.map((t) => t.id).sort()).toEqual(Object.keys(LABELS).sort());
    expect(TEMPLATES.filter((t) => t.singleParty).map((t) => t.id).sort()).toEqual(["cert-mail", "dunning"]);
  });

  it.each(Object.entries(LABELS))("%s uses the same labels in the PDF and the preview", async (id, labels) => {
    const pdf = await pdfText(id);
    const pdfLabels = pdf.split("\n").filter((line) => /^[甲乙]方(（[^）]*）)?$/u.test(line));
    const html = previewHtml(id);
    const previewLabels = [...html.slice(html.indexOf("dg-contract-sigs")).matchAll(/>([甲乙]方(?:（[^）]*）)?)</gu)].map((m) => m[1]);
    expect(pdfLabels).toEqual(labels);
    expect(previewLabels).toEqual(labels);
    if (["loan", "sale", "lease"].includes(id)) {
      for (const label of [...pdfLabels, ...previewLabels]) expect(label).not.toMatch(/委任|受聘/u);
    }
  });
});

describe("preview", () => {
  it.each(SINGLE)("%s matches the final PDF once signed", (id, roleA, roleB) => {
    const html = previewHtml(id, { sigA: SIG_A, draft: true });
    expect(html).toContain(`${roleA}　王測試　·　${roleB}　李虛構`);
    expect(html).toContain(`>日期： ${SIGN_DATE}`);
    for (const text of ["DRAFT", "立契約書", LABELS[id][1]]) expect(html).not.toContain(text);
    const both = previewHtml(id, { sigA: SIG_A, sigB: SIG_B });
    expect(both).toContain(SIG_A);
    expect(both).toContain(SIG_B);
    expect(previewHtml(id, { draft: true })).toContain("DRAFT");
  });

  it("keeps the draft watermark on a two-party contract", () => {
    expect(previewHtml("freelance", { sigA: SIG_A, draft: true })).toContain("DRAFT");
  });
});

describe.each<Locale>(["zh-Hant", "en"])("completion page in %s", (locale) => {
  const link = "https://docgen.example/contracts/demo/sign?token=fake";
  const html = (id: string) => renderToStaticMarkup(createElement(ContractComplete, {
    locale, template: getTemplate(id)!, values: NAMES, sigA: SIG_A,
    contractId: "demo", recipientUrl: link, signingToken: "fake", onHome: () => {},
  }));
  const copyLabel = locale === "en" ? "Copy Party B signing link" : "複製乙方待簽連結";

  it("重送成功時顯示已建立提示與再建立一份操作", () => {
    const page = renderToStaticMarkup(createElement(ContractComplete, {
      locale, template: getTemplate("freelance")!, values: NAMES, sigA: SIG_A,
      contractId: "demo", recipientUrl: link, signingToken: "fake", onHome: () => {},
      alreadyCreated: true, onCreateAnother: () => {},
    }));
    expect(page).toContain(locale === "en" ? "This contract was already created just now." : "這份剛剛已經建立好了");
    expect(page).toContain(locale === "en" ? "Create another copy" : "再建立一份");
  });

  it.each([
    ["dunning", "文件已完成，請下載 PDF 寄給對方", "Download the PDF and send it to the other party"],
    ["cert-mail", "請下載 PDF，照第五條的步驟到郵局寄出", "follow the steps in Article 5 to mail it at the post office"],
  ])("%s has no recipient link", (id, zh, en) => {
    const page = html(id);
    expect(page).toContain(locale === "en" ? en : zh);
    for (const text of [link, copyLabel, "203.69", "114.32"]) expect(page).not.toContain(text);
    expect(page).toContain("/api/contracts/demo/pdf?token=fake");
  });

  it("freelance keeps the recipient link", () => {
    const page = html("freelance");
    expect(page).toContain(link);
    expect(page).toContain(copyLabel);
    for (const text of ["203.69", "114.32"]) expect(page).not.toContain(text);
  });
});

describe.each<Locale>(["zh-Hant", "en"])("pages in %s", (locale) => {
  const prefix = locale === "en" ? "/en" : "";
  const sidebar = (html: string) => html.slice(0, html.indexOf("dg-newcontract-preview"));

  const step3 = (id: string, sigA: string) => {
    route.pathname = `${prefix}/contracts/new`;
    route.search = `tpl=${id}`;
    // tplId, step, values, prefillBanner, prefillFailed, errors, showLegal, sigA
    states.queue = [undefined, 3, NAMES, undefined, undefined, undefined, undefined, sigA];
    return sidebar(renderToStaticMarkup(createElement(NewContractPage)));
  };
  const submitButton = (html: string) => html.match(/<button class="btn btn-primary btn-lg"[^>]*>/)![0];

  it.each([
    ["dunning", "甲方（債權人）　王測試", "Party A (Creditor): 王測試", "不需要對方簽名", "the other party does not need to sign"],
    ["freelance", "甲方（定作人）　王測試", "Party A (Client): 王測試", "選你是哪一方，在這裡簽名；另一方會收到簽署連結。", "Choose which party you are and sign here."],
  ])("%s needs only one signature in step 3", (id, zhLabel, enLabel, zhHelp, enHelp) => {
    const signed = step3(id, SIG_A);
    expect(signed.match(/dg-signature-field/g)).toHaveLength(1);
    expect(signed).toContain(locale === "en" ? enLabel : zhLabel);
    expect(signed).toContain(locale === "en" ? enHelp : zhHelp);
    expect(submitButton(signed)).not.toContain("disabled");
    expect(submitButton(step3(id, ""))).toContain("disabled");
    if (locale === "en") expect(signed.replaceAll(/王測試|李虛構/g, "")).not.toMatch(CJK);
  });

  it("shows a note instead of the invite card for a single-party document", () => {
    const params = Object.assign(Promise.resolve({ id: "demo" }), { status: "fulfilled", value: { id: "demo" } });
    const detail = (templateId: string) => {
      route.pathname = `${prefix}/contracts/demo`;
      states.queue = [{
        contract: { id: "demo", templateId, values: NAMES, signingStatus: "AWAITING_RECIPIENT", senderName: "王測試", recipientName: "李虛構", createdAt: "2026-12-26T00:00:00Z" },
        milestones: [], case: null,
      }];
      return renderToStaticMarkup(createElement(ContractViewPage, { params }));
    };
    const note = locale === "en" ? "the other party does not need to sign" : "不需要對方簽名";
    expect(detail("dunning")).not.toContain("invite-signature-title");
    expect(detail("dunning")).toContain(note);
    expect(detail("freelance")).toContain("invite-signature-title");
    expect(detail("freelance")).not.toContain(note);
  });

  it("offers the PDF of a saved single-party document", () => {
    const params = Object.assign(Promise.resolve({ id: "demo" }), { status: "fulfilled", value: { id: "demo" } });
    const detail = (templateId: string, signUrl: string, signUrlError?: string) => {
      route.pathname = `${prefix}/contracts/demo`;
      // data, error, loading, actionError, busy, showMs, showAttach, signUrl, signUrlLoading, signUrlError
      states.queue = [{
        contract: { id: "demo", templateId, values: NAMES, signingStatus: "AWAITING_RECIPIENT", senderName: "王測試", recipientName: "李虛構", createdAt: "2026-12-26T00:00:00Z" },
        milestones: [], case: null,
      }, undefined, false, undefined, undefined, undefined, undefined, signUrl, false, signUrlError];
      return renderToStaticMarkup(createElement(ContractViewPage, { params }));
    };
    const link = "https://docgen.example/contracts/demo/sign?token=fake%2B1";
    const href = 'href="/api/contracts/demo/pdf?token=fake%2B1"';
    for (const id of ["dunning", "cert-mail"]) {
      const page = detail(id, link);
      expect(page).toContain(href);
      expect(page).toContain(locale === "en" ? "Download PDF" : "下載 PDF");
      expect(page).not.toContain("/sign?token=");
      expect(detail(id, "")).not.toContain("/pdf?token=");
      expect(detail(id, "", "HTTP 500")).toContain(locale === "en" ? "The PDF is not available right now" : "暫時無法取得 PDF");
    }
    expect(detail("freelance", link)).not.toContain(href);
  });

  it("lists single-party documents as completed and leaves them out of the awaiting count", () => {
    route.pathname = `${prefix}/contracts`;
    const row = (id: string, templateId: string, signingStatus = "AWAITING_RECIPIENT") =>
      ({ id, templateId, values: NAMES, client: "王測試", recipientName: "李虛構", recipientEmail: null, signingStatus, createdAt: "2026-12-26T00:00:00Z", case: null, milestones: [] });
    states.queue = [[row("1", "dunning"), row("2", "cert-mail"), row("3", "freelance"), row("4", "dunning", "UNSIGNED")]];
    const html = renderToStaticMarkup(createElement(ContractsListPage));
    const done = locale === "en" ? "Completed (single-party document)" : "已完成（單方文件）";
    expect(html.split(done)).toHaveLength(3);
    expect([...html.matchAll(/dg-contracts-stat__value">(\d+)</g)].map((m) => m[1])).toEqual(["4", "1", "0"]);
  });
});
