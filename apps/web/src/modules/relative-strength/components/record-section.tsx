import type { RelativeStrengthGroup } from "@fetha/engine";

import { Fold } from "@/components/fold";

import { recordSentences } from "../sentences";
import { t } from "../strings";

function Sentences({ sentences }: { sentences: string[] }) {
  return (
    <>
      {sentences.map((sentence) => (
        <p key={sentence} className="max-w-[72ch] text-xs text-pretty">
          {sentence}
        </p>
      ))}
      <p className="text-muted-foreground max-w-[72ch] text-xs">{t.record.measured}</p>
    </>
  );
}

export function RecordSection({
  group,
  folded = false,
}: {
  group: RelativeStrengthGroup | null;
  folded?: boolean;
}) {
  const sentences = recordSentences(group);
  if (!folded) {
    return (
      <div className="border-line-soft flex flex-col gap-2 border-t pt-3">
        <h3 className="text-muted-foreground text-xs font-medium">{t.record.title}</h3>
        <Sentences sentences={sentences} />
      </div>
    );
  }
  const [groups, oneStock = "", ...rest] = sentences;
  return (
    <div className="border-line-soft flex flex-col gap-1 border-t pt-3">
      <p className="text-xs text-pretty">{oneStock}</p>
      <Fold title={t.record.title} contentClassName="flex flex-col gap-2">
        <Sentences sentences={groups ? [groups, ...rest] : rest} />
      </Fold>
    </div>
  );
}
