import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "https://docgen-tw.vercel.app").replace(/\/$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/templates/", "/disclaimer", "/contracts/new", "/check", "/en"],
        // robots.txt has no character classes. The longer "/contracts/new" rule wins over "/contracts/".
        disallow: ["/admin", "/api/", "/cases/", "/contracts/"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
