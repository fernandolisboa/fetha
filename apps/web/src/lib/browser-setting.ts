// One choice kept in this browser, shaped for useSyncExternalStore.
export function browserSetting(key: string) {
  const listeners = new Set<() => void>();
  // Holds the choice for this tab when the browser refuses to store it.
  let unsaved: string | null = null;

  return {
    read: (): string => {
      if (unsaved !== null) return unsaved;
      try {
        return window.localStorage.getItem(key) ?? "";
      } catch {
        return "";
      }
    },
    write: (value: string): void => {
      try {
        window.localStorage.setItem(key, value);
        unsaved = null;
      } catch {
        unsaved = value;
      }
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      window.addEventListener("storage", listener);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", listener);
      };
    },
  };
}
