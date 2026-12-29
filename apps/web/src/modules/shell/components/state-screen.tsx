import type { ReactNode } from "react";

export function StateScreen({
  title,
  sentence,
  actions,
  detail,
}: {
  title: string;
  sentence: string;
  actions: ReactNode;
  detail?: string;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-16 text-center">
      <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
      <p className="text-muted-foreground max-w-md text-sm text-pretty">{sentence}</p>
      <div className="flex flex-wrap justify-center gap-2">{actions}</div>
      {detail ? <p className="text-faint font-mono text-[11px] break-all">{detail}</p> : null}
    </div>
  );
}
