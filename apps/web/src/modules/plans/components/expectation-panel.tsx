import type { Ticker } from "@fetha/contracts";

import type { OperationChatButton } from "@/components/operation-chat-button";
import { getCurrentRiskProfile } from "@/modules/portfolio";
import { recipeCards, riskOptions } from "@/modules/recipes";

import { ExpectationChooser } from "./expectation-chooser";

export async function ExpectationPanel({
  ticker,
  hasOptions,
  ChatButton,
}: {
  ticker: Ticker;
  hasOptions: boolean | null;
  ChatButton?: OperationChatButton;
}) {
  const riskProfile = await getCurrentRiskProfile();
  return (
    <ExpectationChooser
      key={ticker}
      ticker={ticker}
      hasOptions={hasOptions}
      cards={recipeCards()}
      riskOptions={riskProfile ? riskOptions(riskProfile.declaredCapital) : null}
      ChatButton={ChatButton}
    />
  );
}
