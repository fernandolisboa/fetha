import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { getMyOperationSummary, getMyPortfolio, OperationPage } from "@/modules/portfolio";
import { requirePageUser } from "@/modules/auth";
import { t as shellStrings } from "@/modules/shell";

import { bookingContext } from "../../_components/booking-context";
import { heldOperationSlots } from "../../_components/held-operation-slots";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.portfolio}` };
export const maxDuration = 120;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser();
  const { id } = await params;
  const summary = await getMyOperationSummary(id);
  if (!summary) notFound();
  // The whole portfolio, so the figures are the ones the Carteira's table shows.
  const model = await getMyPortfolio(summary.portfolio.id);
  const row = model?.operations.find(({ operation }) => operation.id === id);
  if (!model || !row) notFound();
  const [slots, booking] = await Promise.all([
    heldOperationSlots(model, { operationId: id, analysisVariant: "default" }),
    bookingContext(model),
  ]);

  return (
    <OperationPage
      summary={summary}
      model={model}
      row={row}
      decisionSlot={slots.decision}
      analysisSlot={slots.analysis}
      chatSlot={slots.chat}
      today={booking.today}
      rollSessionDefault={booking.rollSessionDefault}
      paperSession={booking.paperSession}
    />
  );
}
