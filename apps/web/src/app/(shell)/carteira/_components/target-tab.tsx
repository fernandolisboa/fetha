import {
  formFromTarget,
  getMyRebalanceTarget,
  RebalanceHistory,
  type PortfolioReadModel,
} from "@/modules/portfolio";
import { RebalanceTargetPanel } from "@/modules/portfolio/client";

export async function TargetTab({ model }: { model: PortfolioReadModel }) {
  const rebalance = await getMyRebalanceTarget(model.portfolio.id);
  return (
    <>
      <RebalanceTargetPanel
        key={model.portfolio.id}
        portfolioId={model.portfolio.id}
        initial={rebalance?.target ? formFromTarget(rebalance.target) : null}
        readOnly={model.portfolio.archivedAt !== null}
      />
      {rebalance && rebalance.history.length > 0 && (
        <RebalanceHistory history={rebalance.history} />
      )}
    </>
  );
}
