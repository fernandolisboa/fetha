"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { currentSection } from "../section";
import { t } from "../strings";

export type SectionName = keyof typeof t.sectionNav.sections;

// Below the sticky header and this bar, and above the lower part of the screen.
const READING_BAND = "-96px 0px -55% 0px";

export function SectionNav({
  sections,
  className,
}: {
  sections: readonly { id: string; name: SectionName }[];
  className?: string;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const ids = sections.map((section) => section.id).join(" ");
  const [current, setCurrent] = useState(sections[0]?.id ?? "");

  useEffect(() => {
    const order = ids.split(" ");
    const onScreen = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) onScreen.add(entry.target.id);
          else onScreen.delete(entry.target.id);
        }
        setCurrent((previous) => currentSection(order, onScreen, previous));
      },
      { rootMargin: READING_BAND },
    );
    for (const id of order) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => {
      observer.disconnect();
    };
  }, [ids]);

  useEffect(() => {
    const list = listRef.current;
    const link = list?.querySelector<HTMLElement>("[aria-current]");
    if (list && link) list.scrollTo({ left: link.offsetLeft - list.clientWidth / 3 });
  }, [current]);

  return (
    <nav
      aria-label={t.sectionNav.label}
      data-section-nav
      className={cn(
        "bg-background border-border sticky top-[env(safe-area-inset-top)] z-20 -mx-5 border-b md:top-[calc(var(--shell-header-height)+env(safe-area-inset-top))]",
        className,
      )}
    >
      <ul
        ref={listRef}
        className="relative flex overflow-x-auto [mask-image:linear-gradient(to_right,black_calc(100%-32px),transparent)] pr-8 pl-3"
      >
        {sections.map(({ id, name }) => (
          <li key={id} className="shrink-0">
            <a
              href={`#${id}`}
              aria-current={id === current ? "location" : undefined}
              onClick={() => {
                setCurrent(id);
              }}
              className={cn(
                "flex min-h-11 items-center border-b-2 px-2 text-xs whitespace-nowrap",
                id === current
                  ? "border-primary text-foreground"
                  : "text-muted-foreground border-transparent",
              )}
            >
              {t.sectionNav.sections[name]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
