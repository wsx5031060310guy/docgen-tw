import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SHARE_IMAGES } from "@/lib/share-image";

const title = "Quick contract risk check · DocGen TW";
const description =
  "Paste a contract, see red flags in 30 seconds. Keyword and heuristic rules for Taiwan law, including the Civil Code §205 interest cap, excessive penalties and unlimited confidentiality. Free, no signup.";

// page.tsx is a client component and cannot export metadata, so it lives here.
export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/en/check",
    languages: { "zh-Hant": "/check", en: "/en/check" },
  },
  openGraph: {
    ...SHARE_IMAGES.en,
    title,
    description,
    url: "/en/check",
    siteName: "DocGen TW",
    locale: "en_US",
  },
};

export default function CheckLayoutEn({ children }: { children: ReactNode }) {
  return children;
}
