import { createBrowserSetting } from "@/lib/browser-setting";

import { chatEfforts, DEFAULT_CHAT_EFFORT, type ChatEffort } from "./types";

const setting = createBrowserSetting("fetha.chat.effort");

export function effortSnapshot(): ChatEffort {
  const stored = setting.snapshot();
  return chatEfforts.find((effort) => effort === stored) ?? DEFAULT_CHAT_EFFORT;
}

export function setEffort(effort: ChatEffort): void {
  setting.set(effort);
}

export function subscribeToEffort(listener: () => void): () => void {
  return setting.subscribe(listener);
}
