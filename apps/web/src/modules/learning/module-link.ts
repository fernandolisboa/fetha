import type { TopicId } from "@fetha/contracts";

const FOREX_MODULE_HREF = "/forex";
const FOREX_MODULE_LESSONS: ReadonlySet<string> = new Set([
  "what-is-forex",
  "forex-strategy-evidence",
]);

export function moduleHrefForTopic(topic: TopicId): string | null {
  return topic === "forex" ? FOREX_MODULE_HREF : null;
}

export function moduleHrefForLesson(lessonId: string): string | null {
  return FOREX_MODULE_LESSONS.has(lessonId) ? FOREX_MODULE_HREF : null;
}
