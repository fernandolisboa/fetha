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
    document.addEventListener("visibilitychange", renewWhenVisible);
    return () => {
      document.removeEventListener("visibilitychange", renewWhenVisible);
    };
  }, []);

  return null;
}
