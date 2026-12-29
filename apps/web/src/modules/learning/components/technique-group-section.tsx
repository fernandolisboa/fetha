import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { techniqueState, type Technique } from "@fetha/contracts";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Panel } from "@/modules/shell/client";

import { t } from "../strings";
import type { TechniqueGroup } from "../techniques";

const strings = t.techniques;
const cell = "py-2.5 align-top text-[13px] whitespace-normal";
const prose = "max-w-[56ch] text-pretty";
const linkAction = cn(standaloneLink, "text-primary text-xs");

function InFetha({ technique }: { technique: Technique }) {
  const state = techniqueState(technique);
  if (state === "planned") return <Badge variant="outline">{t.comingSoon}</Badge>;
  if (state === "not_computed") {
    return <span className="text-muted-foreground">{strings.notComputed}</span>;
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-1">
        {technique.coverage.map((market) => (
          <Badge key={market} variant="secondary">
            {strings.markets[market]}
          </Badge>
        ))}
      </div>
      <p className={`${prose} text-muted-foreground`}>{technique.where?.pt}</p>
    </div>
  );
}

function Evidence({ technique }: { technique: Technique }) {
  const links = technique.sources.length > 0 || technique.lessonId !== undefined;
  return (
    <div className="flex flex-col gap-1">
      <p className={prose}>{technique.evidence.pt}</p>
      {links && (
        <div className="flex flex-wrap gap-x-4">
          {technique.sources.map((source) => (
            <a
              key={source.url}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={strings.opensAnotherSite(source.label)}
              className={linkAction}
            >
              {source.label}
              <ExternalLink aria-hidden className="size-3 shrink-0" />
            </a>
          ))}
          {technique.lessonId && (
            <Link
              href={`/aprender/${technique.lessonId}`}
              aria-label={strings.seeLessonOf(technique.name.pt)}
              className={linkAction}
            >
              {strings.seeLesson}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

export function TechniqueGroupSection({ group }: { group: TechniqueGroup }) {
  const { columns } = strings;
  return (
    <Panel title={group.title.pt}>
      <Table stacked className="table-fixed" aria-label={group.title.pt}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[18%]">{columns.technique}</TableHead>
            <TableHead className="w-[30%]">{columns.howItWorks}</TableHead>
            <TableHead className="w-[22%]">{columns.inFetha}</TableHead>
            <TableHead className="w-[30%] whitespace-normal">{columns.evidence}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {group.techniques.map((technique) => (
            <TableRow key={technique.id}>
              <TableCell className={`${cell} font-medium`} data-stack="title">
                {technique.name.pt}
              </TableCell>
              <TableCell className={cell} data-label={columns.howItWorks} data-stack="full">
                <p className={prose}>{technique.howItWorks.pt}</p>
              </TableCell>
              <TableCell className={cell} data-label={columns.inFetha} data-stack="full">
                <InFetha technique={technique} />
              </TableCell>
              <TableCell className={cell} data-label={columns.evidence} data-stack="full">
                <Evidence technique={technique} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}
