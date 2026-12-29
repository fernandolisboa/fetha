"use client";

import { useEffect } from "react";

import { dismissFirstStepsAction } from "@/modules/preferences/client";

export function RecordFirstStepsDone() {
  useEffect(() => {
    void dismissFirstStepsAction().catch(() => undefined);
  }, []);

  return null;
}
