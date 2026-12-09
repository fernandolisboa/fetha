import { t } from "../strings";

// A backdated fill or study (docs/adr/0091): the paper hue, since it is a simulated ledger and
// never a risk, with a dashed border so it reads apart from the "Simulada" chip beside it.
export function RetroactiveMarker() {
  return (
    <span
      data-testid="retroactive-marker"
      className="inline-flex items-center rounded-[3px] border border-dashed px-1.5 py-0.5 font-sans text-[11px] font-medium tracking-wide uppercase"
      style={{ color: "var(--paper)", borderColor: "var(--paper)" }}
    >
      {t.retroactive}
    </span>
  );
}
