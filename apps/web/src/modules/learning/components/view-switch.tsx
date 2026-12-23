"use client";

import { useRouter } from "next/navigation";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { t } from "../strings";
import { lessonsViewOf, lessonsViews, VIEW_PATH, type LessonsView } from "../view-links";

export function ViewSwitch({ view }: { view: LessonsView }) {
  const router = useRouter();

  return (
    <Tabs
      value={view}
      onValueChange={(value: string) => {
        router.push(VIEW_PATH[lessonsViewOf(value)]);
      }}
    >
      <TabsList variant="line" aria-label={t.viewBy.label}>
        {lessonsViews.map((item) => (
          <TabsTrigger key={item} value={item}>
            {t.viewBy[item]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
