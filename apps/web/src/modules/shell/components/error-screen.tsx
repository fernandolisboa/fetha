"use client";

import { Button, buttonVariants } from "@/components/ui/button";

import { StateScreen } from "./state-screen";
import { t } from "../strings";

// The message is never shown: it can carry server or database text.
function digestOf(error: unknown): string | null {
  return error instanceof Error && "digest" in error && typeof error.digest === "string"
    ? error.digest
    : null;
}

export function ErrorScreen({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = digestOf(error);

  return (
    <StateScreen
      role="alert"
      title={t.errorScreen.title}
      sentence={t.errorScreen.sentence}
      actions={
        <>
          <Button
            onClick={() => {
              retry();
            }}
          >
            {t.errorScreen.retry}
          </Button>
          {/* A document load: the boundary clears only when the pathname changes, so a client
              navigation would leave an error on "/" in place, and an expired session would never
              reach the layout's redirect. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className={buttonVariants({ variant: "outline" })}>
            {t.errorScreen.home}
          </a>
        </>
      }
      detail={digest ? t.errorScreen.digest(digest) : undefined}
    />
  );
}
