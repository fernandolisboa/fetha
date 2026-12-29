import type { ReactNode } from "react";

import { SignedInShell } from "../_shell/signed-in-shell";

export default function ShellLayout({ children }: { children: ReactNode }) {
  return <SignedInShell>{children}</SignedInShell>;
}
