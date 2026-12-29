import type { Metadata } from "next";

import { AuthShell, parseReturnPath, RETURN_PATH_PARAM, SignInForm, t } from "@/modules/auth";

export const metadata: Metadata = { title: `Fetha · ${t.signIn.title}` };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ [RETURN_PATH_PARAM]?: string | string[] }>;
}) {
  const returnPath = parseReturnPath((await searchParams)[RETURN_PATH_PARAM]);

  return (
    <AuthShell title={t.signIn.title} subtitle={t.signIn.subtitle}>
      <SignInForm returnPath={returnPath} />
    </AuthShell>
  );
}
