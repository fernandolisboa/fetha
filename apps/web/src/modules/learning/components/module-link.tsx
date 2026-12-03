import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { t } from "../strings";

export function ModuleLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="text-primary inline-flex items-center gap-1.5 self-start text-[13px] underline-offset-4 hover:underline max-md:min-h-11"
    >
      {t.openForexModule}
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );
}
