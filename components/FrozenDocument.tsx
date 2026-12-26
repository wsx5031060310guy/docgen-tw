"use client";
import { createContext } from "react";
import type { FrozenDocument } from "@/lib/frozen-document";

/** 合約建立時固定下來的條文；沒有 provider（建立合約時的即時預覽）就是 null。 */
export const FrozenDocumentContext = createContext<FrozenDocument | null>(null);

export function FrozenDocumentProvider({ document, children }: {
  document: FrozenDocument | null;
  children: React.ReactNode;
}) {
  return <FrozenDocumentContext.Provider value={document}>{children}</FrozenDocumentContext.Provider>;
}
