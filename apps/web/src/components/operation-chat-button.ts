import type { ContemplatedLeg } from "@fetha/contracts";
import type { ComponentType } from "react";

// The chat button a page hands to the builder or the plan screen, which do not import chat.
export type OperationChatButton = ComponentType<{
  subject: {
    kind: "draft_operation";
    ticker: string;
    draft: { legs: ContemplatedLeg[]; recipeId: string | null };
  };
  // Tells apart the buttons of a list: what names this object besides its subject.
  label?: string;
  size?: "default" | "sm";
}>;
