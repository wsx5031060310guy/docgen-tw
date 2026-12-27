import type { Metadata } from "next";
import type { ReactNode } from "react";

const title = "DocGen TW · Taiwan-law contracts, auto-drafted and e-signed";
const description =
  "Generate a Taiwan-law contract in 3 minutes with statute citations; both parties e-sign with IP, timestamp and signature hash.";

// No alternates.languages here: every English page would inherit it. Each page declares its own pair.
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "./" },
  openGraph: {
    title,
    description,
    url: "./",
    siteName: "DocGen TW",
    locale: "en_US",
  },
};

export default function EnglishLayout({ children }: { children: ReactNode }) {
  return <div lang="en">{children}</div>;
}
