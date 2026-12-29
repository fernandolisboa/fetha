import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { t } from "../strings";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";

export function ModuleLink({ href }: { href: string }) {
  return (
    <Link href={href} className={cn(standaloneLink, "text-primary gap-1.5 self-start text-[13px]")}>
      {t.openForexModule}
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );
}
