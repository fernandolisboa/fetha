"use client";

import { useState, useTransition } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";
import { dismissFirstStepsAction } from "@/modules/preferences/client";

import { t } from "./strings";

export function DismissFirstSteps() {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {failed && <ErrorNotice>{t.dismissError}</ErrorNotice>}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={() => {
          setFailed(false);
          startTransition(async () => {
            try {
              const result = await dismissFirstStepsAction();
              setFailed(result.status !== "ok");
            } catch {
              setFailed(true);
            }
          });
        }}
      >
        {t.dismiss}
      </Button>
    </div>
  );
}
