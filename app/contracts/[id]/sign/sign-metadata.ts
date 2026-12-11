import type { Metadata } from "next";
import { cache } from "react";
import { findContractByToken } from "@/lib/contract-store";
import { contractTitle } from "@/lib/templates";
import type { Locale } from "@/lib/i18n/dict";
import { contractSignStrings } from "@/lib/i18n/pages/contract-sign";

// Shared by /contracts/[id]/sign and /en/contracts/[id]/sign. The locale is passed
// in by each route because the request headers carry no pathname to read it from.
export const findSignContract = cache(findContractByToken);

export type SignPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
};

export function readToken(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : value?.[0] ?? "";
}

export async function signMetadata({ params, searchParams }: SignPageProps, locale: Locale): Promise<Metadata> {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const t = contractSignStrings[locale];
  const token = readToken(query.token);
  const contract = token ? await findSignContract(id, token) : undefined;

  return {
    title: contract
      ? `${contractTitle(contract.templateId, contract.values)} · ${t.metadataSuffix}`
      : t.metadataNotFound,
    robots: { index: false },
  };
}
