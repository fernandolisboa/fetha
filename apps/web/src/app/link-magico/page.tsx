import type { Metadata } from "next";

import { AuthShell, parseReturnPath, RETURN_PATH_PARAM, MagicLinkForm, t } from "@/modules/auth";

export const metadata: Metadata = { title: `Fetha · ${t.magicLink.title}` };

export default async function MagicLinkPage({
  searchParams,
}: {
  searchParams: Promise<{ [RETURN_PATH_PARAM]?: string | string[] }>;
}) {
  const returnPath = parseReturnPath((await searchParams)[RETURN_PATH_PARAM]);

  return (
    <AuthShell title={t.magicLink.title} subtitle={t.magicLink.subtitle}>
      <MagicLinkForm returnPath={returnPath} />
    </AuthShell>
  );
}
