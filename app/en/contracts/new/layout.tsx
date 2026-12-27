import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SHARE_IMAGES } from "@/lib/share-image";

const title = "Create a new contract · DocGen TW";
const description =
  "Choose a contract type, enter details and read the full contract in a live preview. Sign and submit, and the other party will receive a signing link. The contract is generated in Traditional Chinese, which is the governing language.";

// page.tsx is a client component and cannot export metadata, so it lives here.
export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/en/contracts/new",
    languages: { "zh-Hant": "/contracts/new", en: "/en/contracts/new" },
  },
  openGraph: {
    ...SHARE_IMAGES.en,
    title,
    description,
    url: "/en/contracts/new",
    siteName: "DocGen TW",
    locale: "en_US",
  },
};

export default function NewContractLayoutEn({ children }: { children: ReactNode }) {
  return children;
}
