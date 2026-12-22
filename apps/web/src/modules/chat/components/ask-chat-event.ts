const ASK_CHAT_EVENT = "fetha:ask-chat";

interface AskChatDetail {
  question: string;
}

export function askChat(question: string): void {
  window.dispatchEvent(new CustomEvent<AskChatDetail>(ASK_CHAT_EVENT, { detail: { question } }));
}

export function onAskChat(listener: (question: string) => void): () => void {
  const handle = (event: Event) => {
    listener((event as CustomEvent<AskChatDetail>).detail.question);
  };
  window.addEventListener(ASK_CHAT_EVENT, handle);
  return () => {
    window.removeEventListener(ASK_CHAT_EVENT, handle);
  };
}
