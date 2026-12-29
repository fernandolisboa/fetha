"use client";

import { ErrorScreen } from "@/modules/shell/client";

import { themeFontVariables } from "./fonts";
import "./globals.css";

// Replaces the root layout, so the user's theme and layout are unknown here: the defaults apply.
export default function GlobalError(props: { error: unknown; retry: () => void }) {
  return (
    <html lang="pt-BR" className={`${themeFontVariables} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <title>Fetha</title>
        <main className="flex flex-1 flex-col">
          <ErrorScreen {...props} />
        </main>
      </body>
    </html>
  );
}
