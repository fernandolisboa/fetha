// A choice kept in this browser, shared by whatever on the page reads it.
export function createBrowserSetting(key: string) {
  const listeners = new Set<() => void>();
  // Holds the choice for this tab when the browser refuses to store it.
  let unsaved: string | null = null;

  function store(value: string | null): void {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
      unsaved = null;
    } catch {
      unsaved = value ?? "";
    }
    for (const listener of listeners) listener();
  }

  return {
    // "" when nothing is chosen.
    snapshot(): string {
      if (unsaved !== null) return unsaved;
      try {
        return window.localStorage.getItem(key) ?? "";
      } catch {
        return "";
      }
    },
    set(value: string): void {
      store(value);
    },
    clear(): void {
      store(null);
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      window.addEventListener("storage", listener);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", listener);
      };
    },
  };
}
