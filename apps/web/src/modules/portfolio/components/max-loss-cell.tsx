import type { Centavos } from "@fetha/contracts";

import { maxLossFigure } from "../max-loss";

export function MaxLossCell({ maxLossCentavos }: { maxLossCentavos: Centavos | null }) {
  const { text, color } = maxLossFigure(maxLossCentavos ?? "unbounded");
  return <span style={{ color }}>{text}</span>;
}
