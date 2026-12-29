import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { getMyOperationSummary, getMyPortfolio } from "@/modules/portfolio";
import { requirePageUser } from "@/modules/auth";
import { t as shellStrings } from "@/modules/shell";

import { OperationDetail, OperationHeader } from "./_components/operation-detail";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.portfolio}` };
export const maxDuration = 120;

export default async function OperationPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser();
  const { id } = await params;
  const summary = await getMyOperationSummary(id);
  if (!summary) notFound();
  // The whole portfolio, so the figures are the ones the Carteira's table shows.
  const model = await getMyPortfolio(summary.portfolio.id);
  const row = model?.operations.find(({ operation }) => operation.id === id);
  if (!model || !row) notFound();

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <OperationHeader summary={summary} model={model} row={row} />
      <OperationDetail model={model} row={row} />
    </div>
  );
}
