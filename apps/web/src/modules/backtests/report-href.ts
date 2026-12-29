export function reportHref(strategyId: string, runId: string): string {
  return `/estrategias/${strategyId}/backtests/${runId}`;
}
