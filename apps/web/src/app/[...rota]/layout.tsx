import type { Metadata } from "next";
import type { ReactNode } from "react";

import { isNonDocumentPath } from "@/lib/security-headers";
import { getSession } from "@/modules/auth";
import { t } from "@/modules/shell";

import { SignedInShell } from "../_shell/signed-in-shell";

export const metadata: Metadata = { title: `Fetha · ${t.notFoundScreen.documentTitle}` };

export default async function UnknownAddressLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ rota: string[] }>;
}) {
  // The proxy sets no script policy on the excluded prefixes (docs/adr/0035), so nothing of the
  // user's may render there.
  if (isNonDocumentPath((await params).rota) || !(await getSession())) {
    return <main className="flex flex-1 flex-col">{children}</main>;
  }
  return <SignedInShell>{children}</SignedInShell>;
}
