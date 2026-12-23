import type { ChatSubject } from "./types";

export function subjectKey(subject: ChatSubject): string {
  switch (subject.kind) {
    case "asset":
    case "option":
    case "exchange_rate":
    case "draft_operation":
      return `${subject.kind}:${subject.ticker}`;
    case "held_operation":
    case "contemplated_operation":
    case "suggestion":
      return `${subject.kind}:${subject.id}`;
  }
}
