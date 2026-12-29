"use client";

import { useEffect } from "react";

import { recordAssetOpenedAction } from "../actions";

export function AssetOpenedRecorder() {
  useEffect(() => {
    void recordAssetOpenedAction().catch(() => undefined);
  }, []);

  return null;
}
