type Close = () => void;

let closeOpenPanel: Close | null = null;
let mountedPanels = 0;

export function takeOverPanel(close: Close): void {
  const previous = closeOpenPanel;
  closeOpenPanel = close;
  if (previous !== close) previous?.();
}

// globals.css reads the attribute to make the page give up the panel's width. It is counted, so
// the panel closing after another opened does not take it away.
export function holdPageForPanel(root: HTMLElement): () => void {
  mountedPanels += 1;
  root.dataset.chatOpen = "";
  return () => {
    mountedPanels -= 1;
    if (mountedPanels === 0) delete root.dataset.chatOpen;
  };
}
