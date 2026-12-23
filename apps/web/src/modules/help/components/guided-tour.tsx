"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { dismissAssetTourAction, dismissTourAction } from "@/modules/preferences/client";

import { assetTourSteps } from "../asset-tour-steps";
import { t } from "../strings";
import { hasRoomBeside, scrollToTarget, viewportInsets, type Insets } from "../tour-placement";
import { tourSteps, type TourStep, type TourTarget } from "../tour-steps";

interface TourControls {
  start: () => void;
}

const TourContext = createContext<TourControls | null>(null);

const SPOTLIGHT_PADDING = 4;

// Lets the first screen after sign-in finish its redirect and paint before
// the tour dims it.
const AUTO_START_DELAY_MS = 600;

// A target counts only when it takes up space and fits the viewport's width
// (scrollIntoView handles the vertical axis): the rail is display:none under
// 768px and the tab bar from 768px up, the header's account menu can sit
// past the right edge on a phone, and a step whose element is missing (the
// watchlist's add button on another page) falls back to a centered card
// whose buttons stay reachable.
function isOnScreen(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.right <= window.innerWidth;
}

interface FoundTarget {
  element: HTMLElement;
  side: TourTarget["side"];
  insets: Insets;
}

function findTarget(step: TourStep): FoundTarget | null {
  for (const { selector, side } of step.targets) {
    const element = document.querySelector<HTMLElement>(selector);
    if (element && isOnScreen(element)) {
      return { element, side, insets: viewportInsets() };
    }
  }
  return null;
}

function viewportCenter() {
  return {
    getBoundingClientRect: () =>
      new DOMRect(window.innerWidth / 2, window.innerHeight / 2 - 120, 0, 0),
  };
}

function useTargetRect(target: HTMLElement | null): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!target) return;
    const update = () => {
      setRect(target.getBoundingClientRect());
    };
    const frame = requestAnimationFrame(update);
    const observer = new ResizeObserver(update);
    observer.observe(target);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [target]);

  return target ? rect : null;
}

function Spotlight({ rect }: { rect: DOMRect | null }) {
  return createPortal(
    <div aria-hidden className="fixed inset-0 z-40">
      {rect ? (
        <div
          className="absolute rounded-[var(--radius)] shadow-[0_0_0_9999px_rgb(0_0_0/0.6)] ring-1 ring-[var(--accent)] transition-[top,left,width,height] duration-[180ms] ease-in-out motion-reduce:transition-none"
          style={{
            top: rect.top - SPOTLIGHT_PADDING,
            left: rect.left - SPOTLIGHT_PADDING,
            width: rect.width + SPOTLIGHT_PADDING * 2,
            height: rect.height + SPOTLIGHT_PADDING * 2,
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/60" />
      )}
    </div>,
    document.body,
  );
}

function TourCard({
  steps,
  index,
  onBack,
  onNext,
  onClose,
}: {
  steps: readonly TourStep[];
  index: number;
  onBack: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const step = steps[index];
  // Focused by hand: the popover's own initial focus scrolls the page to wherever the card sits
  // before it is positioned, undoing the scroll to the target.
  const focusNext = useCallback((button: HTMLButtonElement | null) => {
    button?.focus({ preventScroll: true });
  }, []);
  const [cardSize, setCardSize] = useState<{ width: number; height: number } | null>(null);
  const measureCard = useCallback((card: HTMLDivElement | null) => {
    if (card) setCardSize({ width: card.offsetWidth, height: card.offsetHeight });
  }, []);
  // Replay navigates to the watchlist and starts at once; looking again when
  // the route lands finds targets that only exist there.
  const pathname = usePathname();
  const [found, setFound] = useState<FoundTarget | null>(null);
  const target = found?.element ?? null;
  const rect = useTargetRect(target);

  useEffect(() => {
    if (!step) return;
    const frame = requestAnimationFrame(() => {
      const next = findTarget(step);
      if (next) scrollToTarget(next.element, next.insets);
      setFound(next);
    });
    // Crossing 768px swaps the rail for the tab bar (#243): the step must
    // re-anchor on whichever one is now on screen.
    function onResize() {
      if (step) setFound(findTarget(step));
    }
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, [step, pathname]);

  if (!step) return null;

  const isLast = index === steps.length - 1;
  const anchored = target !== null && rect !== null;
  // With no room on any side, the card stays in view over the target instead of leaving the screen.
  const overlaps =
    anchored &&
    found !== null &&
    cardSize !== null &&
    !hasRoomBeside(
      rect,
      cardSize,
      { width: document.documentElement.clientWidth, height: window.innerHeight },
      found.insets,
    );

  return (
    <>
      <Spotlight rect={anchored ? rect : null} />
      <Popover
        open
        modal
        onOpenChange={(open, details) => {
          if (!open && (details.reason === "escape-key" || details.reason === "close-press")) {
            onClose();
          }
        }}
      >
        <PopoverContent
          anchor={anchored ? target : viewportCenter()}
          ref={measureCard}
          side={anchored && found && !overlaps ? found.side : "bottom"}
          sideOffset={anchored ? 12 : 0}
          collisionAvoidance={overlaps ? { side: "shift", align: "shift" } : undefined}
          collisionPadding={{ left: 16, right: 16, ...(found?.insets ?? { top: 16, bottom: 16 }) }}
          initialFocus={false}
          data-tour-card=""
          className="w-[min(20rem,calc(100vw-2rem))] gap-3 rounded-[var(--radius)] p-4"
        >
          <p aria-hidden className="text-muted-foreground font-mono text-[11px] tabular-nums">
            {t.tour.progress(index + 1, steps.length)}
          </p>
          <div className="flex flex-col gap-1">
            <PopoverTitle className="text-[15px] font-semibold">{step.title}</PopoverTitle>
            <PopoverDescription className="text-[13px]">
              <span className="sr-only">{t.tour.progress(index + 1, steps.length)}. </span>
              {step.body}
            </PopoverDescription>
          </div>
          <div className="flex items-center gap-2 pt-1">
            {isLast ? null : (
              <PopoverClose render={<Button type="button" variant="ghost" size="sm" />}>
                {t.tour.skip}
              </PopoverClose>
            )}
            <div className="ml-auto flex gap-2">
              {index > 0 ? (
                <Button type="button" variant="outline" size="sm" onClick={onBack}>
                  {t.tour.back}
                </Button>
              ) : null}
              {isLast ? (
                <PopoverClose render={<Button type="button" size="sm" ref={focusNext} />}>
                  {t.tour.finish}
                </PopoverClose>
              ) : (
                <Button type="button" size="sm" ref={focusNext} onClick={onNext}>
                  {t.tour.next}
                </Button>
              )}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}

interface GuidedTourProps {
  steps: readonly TourStep[];
  autoStart: boolean;
  onDismiss: () => void;
  onStartRef?: (start: () => void) => void;
}

// Shared by the main tour (`TourProvider`) and the asset page's own tour
// (`AssetTour`, ADR-0046 addendum, #304): one step list, one dismissal
// action, the same auto-start, cancel-on-interaction and spotlight/card
// behaviour either way.
function GuidedTour({ steps, autoStart, onDismiss, onStartRef }: GuidedTourProps) {
  const [index, setIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!autoStart) return;
    const timer = setTimeout(() => {
      setIndex(0);
    }, AUTO_START_DELAY_MS);
    // A user already clicking or typing keeps what they started; the modal
    // card would steal focus and close an open combobox. It shows next load.
    const cancel = () => {
      clearTimeout(timer);
    };
    window.addEventListener("pointerdown", cancel, { once: true, capture: true });
    window.addEventListener("keydown", cancel, { once: true, capture: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", cancel, { capture: true });
      window.removeEventListener("keydown", cancel, { capture: true });
    };
  }, [autoStart]);

  const start = useCallback(() => {
    setIndex(0);
  }, []);

  useEffect(() => {
    onStartRef?.(start);
  }, [onStartRef, start]);

  const close = useCallback(() => {
    setIndex(null);
    onDismiss();
  }, [onDismiss]);

  if (index === null) return null;

  return (
    <TourCard
      key={index}
      steps={steps}
      index={index}
      onBack={() => {
        setIndex(Math.max(0, index - 1));
      }}
      onNext={() => {
        setIndex(Math.min(steps.length - 1, index + 1));
      }}
      onClose={close}
    />
  );
}

export function TourProvider({ autoStart, children }: { autoStart: boolean; children: ReactNode }) {
  const startRef = useRef<(() => void) | null>(null);

  const dismiss = useCallback(() => {
    void dismissTourAction().catch(() => undefined);
  }, []);

  const controls = useMemo<TourControls>(
    () => ({
      start: () => {
        startRef.current?.();
      },
    }),
    [],
  );

  return (
    <TourContext value={controls}>
      {children}
      <GuidedTour
        steps={tourSteps}
        autoStart={autoStart}
        onDismiss={dismiss}
        onStartRef={(start) => {
          startRef.current = start;
        }}
      />
    </TourContext>
  );
}

export function ReplayTourButton({ className }: { className?: string }) {
  const controls = use(TourContext);
  const router = useRouter();

  if (!controls) return null;

  return (
    <Button
      type="button"
      variant="outline"
      className={cn(className)}
      onClick={() => {
        router.push("/");
        controls.start();
      }}
    >
      {t.tour.replay}
    </Button>
  );
}

// The asset page's own 3-step tour (ADR-0046 addendum, #304): renders
// nothing visible until `autoStart` is true, 600ms after mount, like the
// main tour. The page decides `autoStart` from preferences (the main tour
// already dismissed, this one not yet) so the two never run together.
export function AssetTour({ autoStart }: { autoStart: boolean }) {
  const dismiss = useCallback(() => {
    void dismissAssetTourAction().catch(() => undefined);
  }, []);

  return <GuidedTour steps={assetTourSteps} autoStart={autoStart} onDismiss={dismiss} />;
}
