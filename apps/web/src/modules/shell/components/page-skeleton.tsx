import { Skeleton } from "@/components/ui/skeleton";

import { t } from "../strings";

export function PageSkeleton() {
  return (
    <div role="status" className="px-5 py-8">
      <span className="sr-only">{t.loading}</span>
      <div aria-hidden className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-64 max-w-full" />
        </div>
        <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1fr)_320px]">
          <Skeleton className="h-80" />
          <div className="flex flex-col gap-[14px]">
            <Skeleton className="h-36" />
            <Skeleton className="h-36" />
          </div>
        </div>
      </div>
    </div>
  );
}
