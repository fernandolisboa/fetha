"use client";

import { ErrorScreen } from "@/modules/shell/client";

export default function RootError(props: { error: unknown; retry: () => void }) {
  return (
    <main className="flex flex-1 flex-col">
      <ErrorScreen {...props} />
    </main>
  );
}
