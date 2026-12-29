"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { createSessionRenewal } from "../session-renewal";

const renew = createSessionRenewal();

export function SessionRenewal() {
  const pathname = usePathname();

  useEffect(() => {
    void renew();
  }, [pathname]);

  useEffect(() => {
    const renewWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void renew();
      }
    };
    const renewOnUse = () => {
      void renew();
    };
    // A query-string navigation or a Server Action leaves the pathname as it was.
    document.addEventListener("visibilitychange", renewWhenVisible);
    window.addEventListener("focus", renewOnUse);
    window.addEventListener("pointerdown", renewOnUse, { passive: true });
    return () => {
      document.removeEventListener("visibilitychange", renewWhenVisible);
      window.removeEventListener("focus", renewOnUse);
      window.removeEventListener("pointerdown", renewOnUse);
    };
  }, []);

  return null;
}
