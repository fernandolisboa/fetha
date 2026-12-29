import type { Metadata } from "next";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { AuthShell, t } from "@/modules/auth";

export const metadata: Metadata = { title: `Fetha · ${t.magicLink.errorTitle}` };

export default function MagicLinkErrorPage() {
  return (
    <AuthShell title={t.magicLink.errorTitle}>
      <p className="text-sm">{t.magicLink.errorBody}</p>
      <Link href="/link-magico" className={cn(standaloneLink, "mt-4 text-sm underline")}>
        {t.magicLink.requestAgainLink}
      </Link>
    </AuthShell>
  );
}
