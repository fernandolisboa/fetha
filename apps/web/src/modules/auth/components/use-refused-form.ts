import { useEffect, useRef, useState } from "react";

import type { ActionState } from "../action-state";

// Every refusal is a new state object, so a second identical one moves focus too.
export function useRefusedForm(state: ActionState) {
  const formRef = useRef<HTMLFormElement>(null);
  const refused = state.status === "error" ? state : undefined;
  const [seen, setSeen] = useState({ state, refusals: 0 });
  if (seen.state !== state) {
    setSeen({ state, refusals: seen.refusals + (refused ? 1 : 0) });
  }

  useEffect(() => {
    if (state.status === "error" && state.fieldErrors) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [state]);

  return {
    formRef,
    refusals: seen.refusals,
    fieldErrors: refused?.fieldErrors ?? {},
    values: refused?.values ?? {},
  };
}
