import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { getDb } from "@/db/client";
import { AuthShell, getSession, hasPassword, t } from "@/modules/auth";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}): Promise<Metadata> {
  const { error } = await searchParams;
  const { errorTitle, successTitle } = t.verificationResult;
  return { title: `Fetha · ${error ? errorTitle : successTitle}` };
}

export default async function VerificationResultPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const copy = t.verificationResult;

  if (!error) {
    const currentUser = await getSession();
    if (currentUser && !(await hasPassword(getDb(), currentUser))) {
      redirect("/definir-senha");
    }
  }

  return (
    <AuthShell title={error ? copy.errorTitle : copy.successTitle}>
      <p className="text-sm">{error ? copy.errorBody : copy.successBody}</p>
      <Link
        href={error ? "/verificar-email" : "/entrar"}
        className={cn(standaloneLink, "mt-4 text-sm underline")}
      >
        {error ? copy.resendLink : copy.signInLink}
      </Link>
    </AuthShell>
  );
}
