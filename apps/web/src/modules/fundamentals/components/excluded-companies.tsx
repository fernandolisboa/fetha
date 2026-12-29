import { ChevronDown } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { buttonVariants } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatCNPJ } from "@/lib/format/cnpj";

import type { ExclusionGroup } from "../ranking-view";
import { t } from "../strings";

export function ExcludedCompanies({ groups, count }: { groups: ExclusionGroup[]; count: number }) {
  if (count === 0) return null;
  return (
    <Collapsible className="flex flex-col gap-3" data-testid="fundamentals-excluded">
      <CollapsibleTrigger
        className={buttonVariants({
          variant: "ghost",
          size: "sm",
          className: "group/excluded -ml-2 self-start",
        })}
      >
        {t.excluded.title(count)}
        <ChevronDown
          aria-hidden="true"
          className="size-4 transition-transform group-data-[panel-open]/excluded:rotate-180 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col">
          {groups.map((group) => {
            const reason = t.excluded.reasons[group.reason];
            return (
              <section
                key={group.reason}
                aria-label={reason.label}
                className="border-line-soft grid gap-2 border-t py-3 first:border-t-0 first:pt-0 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] lg:gap-6"
              >
                <div className="flex flex-col gap-1">
                  <h3 className="text-[13px] font-medium">
                    {reason.label}{" "}
                    <span className="text-muted-foreground font-mono tabular-nums">
                      {group.companies.length}
                    </span>
                  </h3>
                  <p className="text-muted-foreground text-xs">{reason.sentence}</p>
                </div>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-6 gap-y-1 text-xs">
                  {group.companies.map((company) => (
                    <li key={company.company} className="flex min-w-0 items-baseline gap-2">
                      {company.ticker && (
                        <Link
                          href={`/ativos/${company.ticker}`}
                          className={cn(standaloneLink, "font-mono uppercase")}
                        >
                          {company.ticker}
                        </Link>
                      )}
                      <span className="text-muted-foreground truncate">
                        {company.companyName ?? formatCNPJ(company.company)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
