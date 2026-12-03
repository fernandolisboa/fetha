"use client";

import { useRouter } from "next/navigation";

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import {
  liquidityFloors,
  rankingHref,
  rankingOrders,
  rankingTops,
  type RankingSettings,
} from "../ranking-settings";
import { t } from "../strings";

const labels = t.ranking.controls;

function oneOf<T extends string>(options: readonly T[], value: unknown): T | null {
  return options.find((option) => option === value) ?? null;
}

export function RankingControls({ settings }: { settings: RankingSettings }) {
  const router = useRouter();
  const go = (next: Partial<RankingSettings>) => {
    router.push(rankingHref({ ...settings, ...next }));
  };

  const topItems = rankingTops.map((value) => ({ value, label: labels.tops[value] }));
  const liquidityItems = liquidityFloors.map((value) => ({
    value,
    label: labels.liquidities[value],
  }));

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <Tabs
        value={settings.order}
        onValueChange={(value) => {
          const order = oneOf(rankingOrders, value);
          if (order) go({ order });
        }}
      >
        <TabsList aria-label={labels.order}>
          {rankingOrders.map((order) => (
            <TabsTrigger key={order} value={order} className="px-3">
              {labels.orders[order]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Select
          items={topItems}
          value={settings.top}
          onValueChange={(value) => {
            const top = oneOf(rankingTops, value);
            if (top) go({ top });
          }}
        >
          <SelectTrigger aria-label={labels.top} size="sm" className="min-w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {topItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground text-xs" id="fundamentals-liquidity-label">
            {labels.liquidity}
          </span>
          <Select
            items={liquidityItems}
            value={settings.liquidity}
            onValueChange={(value) => {
              const liquidity = oneOf(liquidityFloors, value);
              if (liquidity) go({ liquidity });
            }}
          >
            <SelectTrigger
              aria-labelledby="fundamentals-liquidity-label"
              size="sm"
              className="min-w-40"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {liquidityItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Switch
            id="fundamentals-utilities"
            checked={settings.includeUtilities}
            onCheckedChange={(includeUtilities) => {
              go({ includeUtilities });
            }}
          />
          <Label htmlFor="fundamentals-utilities" className="text-muted-foreground text-xs">
            {labels.utilities}
          </Label>
        </div>
      </div>
    </div>
  );
}
