import { ExternalLink } from "lucide-react";

import { Fold } from "@/components/fold";
import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/lib/format/date-time";

import { sessionDateToDisplayDate } from "../close-freshness";
import type { CompanyFilingsView } from "../company-filing-queries";
import type { CompanyFilingRow } from "../repositories/company-filing-repository";
import { t } from "../strings";

const labels = t.companyFilings;

function displayDate(isoDate: string): string {
  return formatDate(sessionDateToDisplayDate(isoDate));
}

function headlineOf(filing: CompanyFilingRow): string {
  return filing.subject || filing.kind || labels.category[filing.category];
}

const RECENT_FILINGS = 5;

function FilingsTable({ filings }: { filings: CompanyFilingRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-28">{labels.deliveredOn}</TableHead>
          <TableHead className="hidden w-48 sm:table-cell">{labels.categoryColumn}</TableHead>
          <TableHead>{labels.subject}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {filings.map((filing) => (
          <TableRow key={filing.protocol}>
            <TableCell className="align-top font-mono tabular-nums">
              {displayDate(filing.deliveredOn)}
            </TableCell>
            <TableCell className="hidden align-top sm:table-cell">
              {labels.category[filing.category]}
            </TableCell>
            <TableCell className="align-top whitespace-normal">
              <a
                href={filing.documentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(standaloneLink, "hover:text-primary items-start py-1")}
                aria-label={labels.openDocument(headlineOf(filing))}
              >
                <span className="line-clamp-2">{headlineOf(filing)}</span>
                <ExternalLink aria-hidden className="mt-0.5 size-3 shrink-0" />
              </a>
              {headlineOf(filing) !== labels.category[filing.category] && (
                <p className="text-muted-foreground line-clamp-1 text-xs sm:hidden">
                  {labels.category[filing.category]}
                </p>
              )}
              {filing.kind && filing.subject && (
                <p className="text-muted-foreground line-clamp-1 hidden text-xs sm:block">
                  {filing.kind}
                </p>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function CompanyFilingsList({ view }: { view: CompanyFilingsView }) {
  if (!view.loaded) {
    return <p className="text-muted-foreground text-[13px]">{labels.notLoaded}</p>;
  }
  if (!view.mapped) {
    return <p className="text-muted-foreground text-[13px]">{labels.notACompany}</p>;
  }
  if (view.filings.length === 0) {
    return <p className="text-muted-foreground text-[13px]">{labels.empty}</p>;
  }
  const recent = view.filings.slice(0, RECENT_FILINGS);
  const older = view.filings.slice(RECENT_FILINGS);
  return (
    <div className="flex flex-col gap-2">
      <FilingsTable filings={recent} />
      {older.length > 0 && (
        <Fold title={labels.more(older.length)}>
          <FilingsTable filings={older} />
        </Fold>
      )}
    </div>
  );
}
