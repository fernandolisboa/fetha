import { Panel } from "@/modules/shell/client";

import { t } from "../strings";
import { techniqueCount, techniqueGroups } from "../techniques";
import { TechniqueGroupSection } from "./technique-group-section";

const strings = t.techniques;

export function TechniquesView() {
  const { computed, total } = techniqueCount();
  return (
    <div className="flex flex-col gap-[14px]">
      <p className="max-w-[90ch] text-[13px] text-pretty">{strings.intro(computed, total)}</p>
      {techniqueGroups().map((group) => (
        <TechniqueGroupSection key={group.id} group={group} />
      ))}
      <Panel title={strings.note.title}>
        {strings.note.paragraphs.map((paragraph) => (
          <p key={paragraph} className="text-muted-foreground max-w-[56ch] text-[13px] text-pretty">
            {paragraph}
          </p>
        ))}
      </Panel>
    </div>
  );
}
