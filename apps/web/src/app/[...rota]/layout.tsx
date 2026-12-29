import type { Metadata } from "next";
import type { ReactNode } from "react";

import { getSession } from "@/modules/auth";
import { t } from "@/modules/shell";

import { SignedInShell } from "../_shell/signed-in-shell";

export const metadata: Metadata = { title: `Fetha · ${t.notFoundScreen.documentTitle}` };

export default async function UnknownAddressLayout({ children }: { children: ReactNode }) {
  if (!(await getSession())) {
    return <main className="flex flex-1 flex-col">{children}</main>;
  }
  return <SignedInShell>{children}</SignedInShell>;
}
