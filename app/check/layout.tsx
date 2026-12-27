import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SHARE_IMAGES } from "@/lib/share-image";

const title = "合約風險快檢 · DocGen TW";
const description =
  "把現有合約丟進來，30 秒看出紅旗條款。規則式檢查年息超過民法 §205 上限、違約金過高、永久保密等台灣法律常見高風險寫法。免費、免註冊。";

// page.tsx is a client component and cannot export metadata, so it lives here.
export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/check",
    languages: { "zh-Hant": "/check", en: "/en/check" },
  },
  openGraph: {
    ...SHARE_IMAGES["zh-TW"],
    title,
    description,
    url: "/check",
    siteName: "DocGen TW",
    locale: "zh_TW",
  },
};

export default function CheckLayout({ children }: { children: ReactNode }) {
  return children;
}
