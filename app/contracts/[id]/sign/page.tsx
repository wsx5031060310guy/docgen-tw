import type { Metadata } from "next";
import SignClient from "@/app/contracts/[id]/sign/SignClient";
import { buildSignFetchPayload } from "@/lib/sign-fetch";
import { DEFAULT_LOCALE } from "@/lib/i18n/dict";
import { findSignContract, readToken, signMetadata, type SignPageProps } from "@/app/contracts/[id]/sign/sign-metadata";

export const dynamic = "force-dynamic";

export function generateMetadata(props: SignPageProps): Promise<Metadata> {
  return signMetadata(props, DEFAULT_LOCALE);
}

export default async function SignPage({ params, searchParams }: SignPageProps) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const token = readToken(query.token);

  if (!token) {
    return <SignClient id={id} token="" initial={{ error: "missing token", status: 400 }} />;
  }

  const contract = await findSignContract(id, token);
  const initial = contract
    ? buildSignFetchPayload(contract)
    : { error: "invalid token or contract" as const, status: 404 as const };

  return <SignClient id={id} token={token} initial={initial} />;
}
