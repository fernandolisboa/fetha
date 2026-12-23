import type { RelativeStrengthGroup } from "@fetha/engine";

import { recordSentences } from "../sentences";
import { t } from "../strings";

export function RecordSection({ group }: { group: RelativeStrengthGroup | null }) {
  return (
    <div className="border-line-soft flex flex-col gap-2 border-t pt-3">
      <h3 className="text-muted-foreground text-xs font-medium">{t.record.title}</h3>
      {recordSentences(group).map((sentence) => (
        <p key={sentence} className="max-w-[72ch] text-xs text-pretty">
          {sentence}
        </p>
      ))}
      <p className="text-muted-foreground max-w-[72ch] text-xs">{t.record.measured}</p>
    </div>
  );
}
