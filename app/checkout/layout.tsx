import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SHARE_IMAGES } from "@/lib/share-image";

const title = "選擇付費方案 · DocGen TW";
const description =
  "Free 方案每月可建 3 份合約。需要更多時可選擇付費方案，皆以藍新金流結帳、不自動續約。";

// page.tsx is a client component and cannot export metadata, so it lives here.
export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/checkout",
    languages: { "zh-Hant": "/checkout", en: "/en/checkout" },
  },
  openGraph: {
    ...SHARE_IMAGES["zh-TW"],
    title,
    description,
    url: "/checkout",
    siteName: "DocGen TW",
    locale: "zh_TW",
  },
};

export default function CheckoutLayout({ children }: { children: ReactNode }) {
  return children;
}
