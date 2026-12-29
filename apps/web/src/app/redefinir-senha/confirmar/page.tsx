import type { Metadata } from "next";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { AuthShell, ResetPasswordForm, t } from "@/modules/auth";

export const metadata: Metadata = { title: `Fetha · ${t.passwordReset.confirmTitle}` };

export default async function ConfirmPasswordResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const { token, error } = await searchParams;

  if (error || !token) {
    return (
      <AuthShell title={t.passwordReset.invalidLinkTitle}>
        <p className="text-sm">{t.passwordReset.invalidLinkBody}</p>
        <Link href="/redefinir-senha" className={cn(standaloneLink, "mt-4 text-sm underline")}>
          {t.passwordReset.requestAgainLink}
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t.passwordReset.confirmTitle}>
      <ResetPasswordForm token={token} />
    </AuthShell>
  );
}
