import type { Metadata } from "next";
import { signMetadata, type SignPageProps } from "@/app/contracts/[id]/sign/sign-metadata";

export { default } from "@/app/contracts/[id]/sign/page";

export const dynamic = "force-dynamic";

export function generateMetadata(props: SignPageProps): Promise<Metadata> {
  return signMetadata(props, "en");
}
