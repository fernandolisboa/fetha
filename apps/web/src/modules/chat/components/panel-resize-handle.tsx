"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { t } from "../strings";
import { defaultPanelWidth, fitPanelWidth, MIN_PANEL_WIDTH, widestPanel } from "./panel-width";
import {
  panelWidthSnapshot,
  resetPanelWidth,
  setPanelWidth,
  subscribeToPanelWidth,
} from "./panel-width-setting";

const KEY_STEP = 24;

interface Drag {
  pointerId: number;
  x: number;
  from: number;
  width: number;
}

function subscribeToViewport(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => {
    window.removeEventListener("resize", onChange);
  };
}

export function PanelResizeHandle() {
  const viewport = useSyncExternalStore(
    subscribeToViewport,
    () => window.innerWidth,
    () => 0,
  );
  const stored = useSyncExternalStore(subscribeToPanelWidth, panelWidthSnapshot, () => null);
  const [dragged, setDragged] = useState<number | null>(null);
  const drag = useRef<Drag | null>(null);
  const width = fitPanelWidth(dragged ?? stored ?? defaultPanelWidth(viewport), viewport);

  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--chat-panel-width", `${String(width)}px`);
  }, [width]);

  function end(pointerId: number, { keep }: { keep: boolean }) {
    const ended = drag.current;
    if (ended?.pointerId !== pointerId) return;
    drag.current = null;
    if (keep && ended.width !== ended.from) setPanelWidth(ended.width);
    setDragged(null);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, x: event.clientX, from: width, width };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const moving = drag.current;
    if (moving?.pointerId !== event.pointerId) return;
    moving.width = fitPanelWidth(moving.from + moving.x - event.clientX, viewport);
    setDragged(moving.width);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Alt+Left and the like stay with the browser: the handle keeps the focus after a drag.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const targets: Partial<Record<string, number>> = {
      ArrowLeft: width + KEY_STEP,
      ArrowRight: width - KEY_STEP,
      Home: MIN_PANEL_WIDTH,
      End: widestPanel(viewport),
    };
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = fitPanelWidth(target, viewport);
    if (next !== width) setPanelWidth(next);
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t.panelWidth}
      aria-valuenow={width}
      aria-valuemin={MIN_PANEL_WIDTH}
      aria-valuemax={widestPanel(viewport)}
      aria-valuetext={t.pixels(width)}
      tabIndex={0}
      className="group focus-visible:ring-ring absolute inset-y-0 left-0 z-10 hidden w-2 cursor-col-resize touch-none items-center justify-center outline-none select-none focus-visible:ring-2 focus-visible:ring-inset md:flex pointer-coarse:w-4"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => {
        end(event.pointerId, { keep: true });
      }}
      onPointerCancel={(event) => {
        end(event.pointerId, { keep: false });
      }}
      onLostPointerCapture={(event) => {
        end(event.pointerId, { keep: false });
      }}
      onKeyDown={onKeyDown}
      onDoubleClick={resetPanelWidth}
    >
      <span
        aria-hidden
        className={`h-8 w-0.5 rounded-full group-hover:bg-(--accent) group-focus-visible:bg-(--accent) ${
          dragged === null ? "bg-(--faint)" : "bg-(--accent)"
        }`}
      />
    </div>
  );
}
