import Link from "next/link";
import type { Centavos } from "@fetha/contracts";

import { formatBRL } from "@/lib/format/brl";
import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";

import { t } from "../strings";

export function DeclaredCapitalValue({ declaredCapital }: { declaredCapital: Centavos | null }) {
  if (declaredCapital === null) {
    return (
      <Link href="/configuracoes/risco" className={cn(standaloneLink, "text-primary font-mono")}>
        {t.rail.capitalNotDeclared}
      </Link>
    );
  }
  return (
    <span className="text-foreground font-mono tabular-nums">{formatBRL(declaredCapital)}</span>
  );
}
