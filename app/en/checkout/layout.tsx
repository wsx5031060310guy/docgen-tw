import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SHARE_IMAGES } from "@/lib/share-image";

const title = "Choose a plan · DocGen TW";
const description =
  "The Free plan includes 3 contracts per month. For more, choose a paid plan. Payments are processed by NewebPay and plans do not renew automatically.";

// page.tsx is a client component and cannot export metadata, so it lives here.
export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/en/checkout",
    languages: { "zh-Hant": "/checkout", en: "/en/checkout" },
  },
  openGraph: {
    ...SHARE_IMAGES.en,
    title,
    description,
    url: "/en/checkout",
    siteName: "DocGen TW",
    locale: "en_US",
  },
};

export default function CheckoutLayoutEn({ children }: { children: ReactNode }) {
  return children;
}
