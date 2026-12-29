"use client";

import { useState } from "react";

// A dialog that either owns its open state and renders its trigger, or is opened by a caller
// that holds the state and takes the focus back: a dialog cannot live inside a menu popup, which
// unmounts with it.
export interface ControlledDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  finalFocus?: () => HTMLElement | boolean;
}

export function useDialogOpen({ open, onOpenChange }: ControlledDialogProps) {
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = open !== undefined;
  return {
    controlled,
    open: open ?? ownOpen,
    setOpen: (next: boolean) => {
      setOwnOpen(next);
      onOpenChange?.(next);
    },
  };
}
