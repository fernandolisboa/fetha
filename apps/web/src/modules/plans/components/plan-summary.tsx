import { StructureLessonLink } from "@/modules/learning/client";

export function PlanSummary({
  summary,
  structureName,
  lessonHref,
}: {
  summary: string;
  structureName: string;
  lessonHref: string | null;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[15px] text-pretty">{summary}</p>
      <StructureLessonLink href={lessonHref} name={structureName} />
    </div>
  );
}
