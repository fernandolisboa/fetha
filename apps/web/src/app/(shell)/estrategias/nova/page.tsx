import type { Metadata } from "next";

import { requirePageUser } from "@/modules/auth";
import { EmptyState, PageHeader, t as shellStrings } from "@/modules/shell";
import { getStructures, t } from "@/modules/strategies";
import { StrategyEditorForm } from "@/modules/strategies/client";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.strategies}` };

export default async function NewStrategyPage() {
  await requirePageUser();
  const structures = await getStructures();

  if (structures.length === 0) {
    return <EmptyState {...shellStrings.emptyStates.structures} />;
  }

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <PageHeader overline={t.editor.createOverline} headline={t.list.newStrategy} />
      <StrategyEditorForm structures={structures} />
    </div>
  );
}
