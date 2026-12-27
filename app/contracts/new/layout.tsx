import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SHARE_IMAGES } from "@/lib/share-image";

const title = "建立新合約 · DocGen TW";
const description =
  "選擇合約類型、填寫資訊，邊填邊看完整合約的即時預覽；簽名送出後，另一方會收到簽署連結。";

// page.tsx is a client component and cannot export metadata, so it lives here.
export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/contracts/new",
    languages: { "zh-Hant": "/contracts/new", en: "/en/contracts/new" },
  },
  openGraph: {
    ...SHARE_IMAGES["zh-TW"],
    title,
    description,
    url: "/contracts/new",
    siteName: "DocGen TW",
    locale: "zh_TW",
  },
};

export default function NewContractLayout({ children }: { children: ReactNode }) {
  return children;
}
