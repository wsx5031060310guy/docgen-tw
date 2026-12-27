import { existsSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { describe, expect, it, vi } from "vitest";
import robots from "../app/robots";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_APP_URL = "https://docgen-tw.vercel.app";
});
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "" });
  return { JetBrains_Mono: font, Noto_Sans_TC: font, Noto_Serif_TC: font };
});
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/contract-store", () => ({
  findContractByToken: async (_id: string, token: string) =>
    token === "good" ? { templateId: "loan", values: {} } : undefined,
}));

const SITE = "https://docgen-tw.vercel.app";
const HAN = /[㐀-鿿]/;

type Segment = {
  metadata?: Metadata;
  generateMetadata?: (props: { params: Promise<{ id: string }>; searchParams: Promise<object> }) => Promise<Metadata>;
};

function absolute(value: unknown, pathname: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  const url = new URL(value === "./" ? pathname : String(value), SITE);
  return url.pathname === "/" ? url.origin : url.href;
}

// Next merges layouts then page, shallowly: a later segment replaces a whole key such as
// `openGraph` or `alternates`. "./" is resolved against the current path.
async function metadataOf(route: string, id = "", query: object = {}) {
  const app = path.resolve(__dirname, "../app");
  const parts = route.split("/").filter(Boolean);
  const files = [app, ...parts.map((_, i) => path.join(app, ...parts.slice(0, i + 1)))].map((dir) => `${dir}/layout.tsx`);
  files.push(path.join(app, ...parts, "page.tsx"));

  const merged: Metadata = {};
  for (const file of files.filter((candidate) => existsSync(candidate))) {
    const segment = (await import(file)) as Segment;
    const own = segment.generateMetadata
      ? await segment.generateMetadata({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })
      : segment.metadata;
    Object.assign(merged, own);
  }

  const pathname = route.replace("[id]", id) || "/";
  const og = merged.openGraph as { title?: string; description?: string; url?: string; locale?: string } | undefined;
  const languages = Object.entries(merged.alternates?.languages ?? {});
  return {
    title: merged.title,
    description: merged.description,
    robots: merged.robots,
    canonical: absolute(merged.alternates?.canonical, pathname),
    languages: Object.fromEntries(languages.map(([lang, url]) => [lang, absolute(url, pathname)])),
    og: { ...og, url: absolute(og?.url, pathname) },
  };
}

const PAIRS = ["/check", "/contracts/new", "/checkout"];
const SIX = PAIRS.flatMap((zh) => [
  { route: zh, zh },
  { route: `/en${zh}`, zh },
]);

describe("check, new contract and checkout pages", () => {
  it("have distinct titles and descriptions that also differ from both home pages", async () => {
    const all = await Promise.all(["", "/en", ...SIX.map((page) => page.route)].map((route) => metadataOf(route)));
    expect(new Set(all.map((page) => page.title)).size).toBe(8);
    expect(new Set(all.map((page) => page.description)).size).toBe(8);
    expect(new Set(all.map((page) => page.og.title)).size).toBe(8);
  });

  it.each(SIX)("$route points to itself and to its counterpart", async ({ route, zh }) => {
    const page = await metadataOf(route);
    expect(page.canonical).toBe(SITE + route);
    expect(page.og.url).toBe(SITE + route);
    expect(page.og.title).toBe(page.title);
    expect(page.og.description).toBe(page.description);
    expect(page.languages).toEqual({ "zh-Hant": SITE + zh, en: `${SITE}/en${zh}` });
    expect(page.og.locale).toBe(route === zh ? "zh_TW" : "en_US");
    if (route !== zh) expect(`${page.title}${page.description}`).not.toMatch(HAN);
  });
});

describe("shared layouts", () => {
  it.each(["/en", "/en/disclaimer", "/en/contracts", "/en/cases", "/en/settings"])(
    "%s has an English share title and its own og:url",
    async (route) => {
      const page = await metadataOf(route);
      expect(page.og.title).not.toMatch(HAN);
      expect(page.og.url).toBe(SITE + route);
    },
  );

  it.each(["/en/contracts", "/en/cases", "/en/settings"])("%s does not claim the home pages as its pair", async (route) => {
    expect((await metadataOf(route)).languages).toEqual({});
  });

  it("keeps /en paired with the Chinese home page", async () => {
    expect((await metadataOf("/en")).languages).toEqual({ "zh-Hant": SITE, en: `${SITE}/en` });
  });

  it.each(["", "/en"])("contract pages under %s/contracts/[id] do not inherit the new-contract metadata", async (prefix) => {
    const created = await metadataOf(`${prefix}/contracts/new`);
    for (const route of [`${prefix}/contracts/[id]`, `${prefix}/contracts/[id]/sign`]) {
      const page = await metadataOf(route, "abc123");
      expect(page.title).not.toBe(created.title);
      expect(page.canonical).toBe(SITE + route.replace("[id]", "abc123"));
      expect(page.languages).toEqual({});
    }
  });
});

describe("pages that must stay the same", () => {
  it.each([
    ["", "", "DocGen TW · 台灣法律合約自動產生平台", SITE],
    ["/en", "", "DocGen TW · Taiwan-law contracts, auto-drafted and e-signed", `${SITE}/en`],
    ["/templates/[id]", "loan", "消費借貸契約 線上產生 + 電子簽署 · DocGen TW", `${SITE}/templates/loan`],
    ["/en/templates/[id]", "loan", "Loan Agreement · Taiwan-law contract template · DocGen TW", `${SITE}/en/templates/loan`],
    ["/disclaimer", "", "法律免責 / 律師轉介 · DocGen TW", `${SITE}/disclaimer`],
  ])("%s %s keeps its title and canonical", async (route, id, title, canonical) => {
    expect(await metadataOf(route, id)).toMatchObject({ title, canonical });
  });

  it.each([
    ["/contracts/[id]/sign", {}],
    ["/contracts/[id]/sign", { token: "good" }],
    ["/en/contracts/[id]/sign", {}],
    ["/en/contracts/[id]/sign", { token: "good" }],
    ["/shared/check/[id]", {}],
  ])("%s %j stays noindex", async (route, query) => {
    expect((await metadataOf(route, "abc123", query)).robots).toEqual({ index: false });
  });
});

// Robots Exclusion Protocol: only "*" and a trailing "$" are special, the longest match wins, ties allow.
function isAllowed(pathname: string): boolean {
  const [rule] = [robots().rules].flat();
  const longest = (patterns: string | string[] | undefined) =>
    Math.max(
      -1,
      ...[patterns ?? []].flat().filter((pattern) => {
        const source = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$");
        return new RegExp(`^${source}`).test(pathname);
      }).map((pattern) => pattern.length),
    );
  return longest(rule.allow) >= longest(rule.disallow);
}

describe("robots.txt", () => {
  it.each(["/", "/contracts/new", "/contracts/new?tpl=loan", "/check", "/checkout", "/templates/loan", "/en", "/en/check", "/en/contracts/new"])(
    "allows %s",
    (pathname) => expect(isAllowed(pathname)).toBe(true),
  );

  it.each(["/contracts/nope123", "/contracts/cmabc0123/sign", "/contracts/CM9/versions", "/admin", "/api/", "/api/check", "/cases/abc"])(
    "blocks %s",
    (pathname) => expect(isAllowed(pathname)).toBe(false),
  );
});
