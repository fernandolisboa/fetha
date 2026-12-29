import type { ReactNode } from "react";

import { requirePageUser } from "@/modules/auth";

import { SignedInShell } from "../_shell/signed-in-shell";

export default async function ShellLayout({ children }: { children: ReactNode }) {
  const user = await requirePageUser();
  return <SignedInShell user={user}>{children}</SignedInShell>;
}
