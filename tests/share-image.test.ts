import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import type { Metadata } from "next";
import { isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { t } from "@/lib/i18n/dict";

vi.mock("next/font/google", () => {
  const font = () => ({ variable: "" });
  return { JetBrains_Mono: font, Noto_Sans_TC: font, Noto_Serif_TC: font };
});
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/contract-store", () => ({
  findContractByToken: async (_id: string, token: string) =>
    token === "good"
      ? { templateId: "loan", values: { doc_title: "機密合約", lender_name: "王小明", amount: "987654" } }
      : undefined,
}));

// Keep the element each route hands to ImageResponse, and still render it for real.
const rendered = vi.hoisted(() => [] as unknown[]);
vi.mock("next/og", async (importActual) => {
  const actual = await importActual<typeof import("next/og")>();
  return {
    ...actual,
    ImageResponse: class extends actual.ImageResponse {
      constructor(...args: ConstructorParameters<typeof actual.ImageResponse>) {
        super(...args);
        rendered.push(args[0]);
      }
    },
  };
});

const APP = path.resolve(__dirname, "../app");
const IMAGES = [
  { file: "opengraph-image.tsx", url: "/opengraph-image" },
  { file: "en/opengraph-image.tsx", url: "/en/opengraph-image" },
];

type Host = { type: string; style: Record<string, unknown>; children: (Host | string)[] };

// Expands components, fragments and arrays the way satori sees them.
function flatten(node: ReactNode): (Host | string)[] {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (Array.isArray(node)) return node.flatMap(flatten);
  if (!isValidElement<{ children?: ReactNode; style?: Record<string, unknown> }>(node)) return [String(node)];
  const { type, props } = node;
  if (typeof type === "function") return flatten((type as (p: unknown) => ReactNode)(props));
  if (typeof type !== "string") return flatten(props.children);
  return [{ type, style: props.style ?? {}, children: flatten(props.children) }];
}

const hosts = (nodes: (Host | string)[]): Host[] =>
  nodes.flatMap((node) => (typeof node === "string" ? [] : [node, ...hosts(node.children)]));
const texts = (nodes: (Host | string)[]): string[] =>
  nodes.flatMap((node) => (typeof node === "string" ? [node] : texts(node.children)));
const missingDisplay = (nodes: (Host | string)[]) =>
  hosts(nodes).filter(
    (host) =>
      host.type === "div" &&
      host.children.length > 1 &&
      !["flex", "contents", "none"].includes(String(host.style.display)),
  );

// Decodes the 8-bit RGBA PNG that next/og writes; returns [r, g, b, a] at x, y.
function pixels(png: Buffer) {
  expect([png[24], png[25], png[28]]).toEqual([8, 6, 0]);
  const stride = png.readUInt32BE(16) * 4;
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") idat.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(stride * png.readUInt32BE(20));
  for (let i = 0; i < out.length; i++) {
    const x = i % stride;
    const row = (i - x) / stride;
    const a = x >= 4 ? out[i - 4] : 0;
    const b = row ? out[i - stride] : 0;
    const c = row && x >= 4 ? out[i - stride - 4] : 0;
    const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
    const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    out[i] = raw[row * (stride + 1) + 1 + x] + [0, a, b, (a + b) >> 1, paeth][raw[row * (stride + 1)]];
  }
  return (x: number, y: number) => [...out.subarray(y * stride + x * 4, y * stride + x * 4 + 4)];
}

async function renderImage(file: string) {
  const route = (await import(path.join(APP, file))) as { default: () => Promise<Response> };
  rendered.length = 0;
  const response = await route.default();
  const png = Buffer.from(await response.arrayBuffer());
  return { response, png, tree: flatten(rendered[0] as ReactNode) };
}

describe("share images", () => {
  it("the display check catches a div with a <br /> and no display", () => {
    const br = { type: "br", style: {}, children: [] };
    expect(missingDisplay([{ type: "div", style: {}, children: ["a", br] }])).toHaveLength(1);
    expect(missingDisplay([{ type: "div", style: { display: "flex" }, children: ["a", br] }])).toHaveLength(0);
  });

  it.each(IMAGES)("$file sets display on every div with several children", async ({ file }) => {
    const { tree } = await renderImage(file);
    expect(hosts(tree).filter((host) => host.type === "div" && host.children.length > 1).length).toBeGreaterThan(0);
    expect(missingDisplay(tree)).toEqual([]);
  });

  it.each(IMAGES)("$file renders a 1200×630 PNG over 10 KB", async ({ file }) => {
    const { response, png } = await renderImage(file);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(png.length).toBeGreaterThan(10 * 1024);
  });

  it.each(IMAGES)("$file keeps the text inside the margins", async ({ file }) => {
    const { png } = await renderImage(file);
    const at = pixels(png);
    const cream = [0xfa, 0xf8, 0xf3, 255].join();
    const inked = (x0: number, x1: number, y0: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (at(x, y).join() !== cream) return true;
      return false;
    };
    expect(inked(80, 1120, 200, 500)).toBe(true);
    // Left, right, above the logo, between logo and headline, and above the bottom bar.
    expect([inked(0, 76, 0, 614), inked(1124, 1200, 0, 614), inked(0, 1200, 0, 56)]).toEqual([false, false, false]);
    expect([inked(0, 1200, 160, 180), inked(0, 1200, 566, 614)]).toEqual([false, false]);
  });

  it("only uses sentences that are already on the home pages", async () => {
    const home = readFileSync(path.join(APP, "page.tsx"), "utf8");
    const zh = texts((await renderImage("opengraph-image.tsx")).tree).join("");
    expect(zh).toContain("DocGen");
    for (const sentence of ["建立可信合約，附完整法條依據。", "完成後可送交雙方電子簽署，留存 IP、時間戳與簽名雜湊。"]) {
      expect(zh).toContain(sentence);
      expect(home).toContain(sentence);
    }

    const en = texts((await renderImage("en/opengraph-image.tsx")).tree).join(" ");
    expect(en).toContain(`${t("en", "home.headline_pre")} ${t("en", "home.headline_italic")}${t("en", "home.headline_post")}`);
    expect(en).toContain(t("en", "home.tag"));
    expect(`${zh}${en}`).not.toMatch(/NT\$|\d+\s*(份|種|元)/);
  });
});

type Segment = {
  metadata?: Metadata;
  generateMetadata?: (props: { params: Promise<{ id: string }>; searchParams: Promise<object> }) => Promise<Metadata>;
};

async function ownMetadata(file: string, query: object = {}): Promise<Metadata> {
  const segment = (await import(path.join(APP, file))) as Segment;
  return segment.generateMetadata
    ? segment.generateMetadata({ params: Promise.resolve({ id: "nda" }), searchParams: Promise.resolve(query) })
    : segment.metadata ?? {};
}

// A segment that sets `openGraph` or `twitter` replaces the parent's whole object, images included.
// Only segments holding an opengraph-image file are exempt: Next adds that file's image by itself.
const OVERRIDING = readdirSync(APP, { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|\/)(layout|page)\.tsx$/.test(file))
  .filter((file) => !existsSync(path.join(APP, path.dirname(file), "opengraph-image.tsx")))
  .filter((file) => /\b(openGraph|twitter)\s*:/.test(readFileSync(path.join(APP, file), "utf8")));

describe("pages that set their own share metadata", () => {
  it("covers both locales", () => {
    expect(OVERRIDING).toEqual(
      expect.arrayContaining(["check/layout.tsx", "en/check/layout.tsx", "templates/[id]/page.tsx", "en/templates/[id]/page.tsx"]),
    );
  });

  it.each(OVERRIDING)("%s keeps the share image of its language", async (file) => {
    const { openGraph, twitter } = await ownMetadata(file);
    const { url } = IMAGES[file.startsWith("en/") ? 1 : 0];
    expect(openGraph?.images).toMatchObject([{ url, width: 1200, height: 630 }]);
    // Next copies openGraph.images to twitter:image only while `twitter` has no images of its own.
    expect(twitter).toBeUndefined();
  });
});

describe("contract pages", () => {
  it.each(["contracts/[id]/sign/page.tsx", "en/contracts/[id]/sign/page.tsx"])(
    "%s never puts contract data in the share tags",
    async (file) => {
      const missing = await ownMetadata(file, { token: "does-not-exist" });
      expect(missing).toEqual({ title: expect.stringMatching(/^(合約不存在|Contract not found) · DocGen TW$/), robots: { index: false } });

      const found = await ownMetadata(file, { token: "good" });
      expect(Object.keys(found).sort()).toEqual(["robots", "title"]);
      expect(JSON.stringify(found)).not.toMatch(/王小明|987654/);
    },
  );

  it("have no image of their own", () => {
    for (const dir of ["contracts", "en/contracts", "cases", "en/cases", "shared"]) {
      const files = existsSync(path.join(APP, dir)) ? readdirSync(path.join(APP, dir), { recursive: true, encoding: "utf8" }) : [];
      expect(files.filter((file) => /(opengraph|twitter)-image/.test(file))).toEqual([]);
    }
  });
});
