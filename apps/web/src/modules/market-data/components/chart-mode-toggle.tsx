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
      <TabsList variant="line" aria-label={t.instrument.chartModeLabel}>
        {chartModes.map((option) => (
          <TabsTrigger key={option} value={option} className="min-w-11">
            {t.instrument.chartModes[option]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
