"use client";

import { useTransition } from "react";

import { Button } from "@/components/ui/button";
import { dismissFirstStepsAction } from "@/modules/preferences/client";

import { t } from "./strings";

export function DismissFirstSteps() {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          await dismissFirstStepsAction();
        });
      }}
    >
      {t.dismiss}
    </Button>
  );
}
