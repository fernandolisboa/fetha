"use client";

import { useSyncExternalStore } from "react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import {
  chartModes,
  chartModeSnapshot,
  serverChartModeSnapshot,
  setChartMode,
  subscribeToChartMode,
  type ChartMode,
} from "../chart-mode";
import { t } from "../strings";
import { toolbarTabsList, toolbarTabsTrigger } from "./toolbar-tabs";

export function useChartMode(): ChartMode {
  return useSyncExternalStore(subscribeToChartMode, chartModeSnapshot, serverChartModeSnapshot);
}

export function ChartModeToggle({ mode }: { mode: ChartMode }) {
  return (
    <Tabs
      value={mode}
      onValueChange={(value) => {
        const next = chartModes.find((candidate) => candidate === value);
        if (next) setChartMode(next);
      }}
    >
      <TabsList variant="line" className={toolbarTabsList} aria-label={t.instrument.chartModeLabel}>
        {chartModes.map((option) => (
          <TabsTrigger key={option} value={option} className={toolbarTabsTrigger}>
            {t.instrument.chartModes[option]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
