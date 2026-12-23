import { chatDraftSchema } from "./request-schema";
import {
  chatMarketSubjectKinds,
  chatStoredSubjectKinds,
  type ChatOperationDraft,
  type ChatSubject,
} from "./types";

export function subjectColumns(subject: ChatSubject): {
  subjectKind: ChatSubject["kind"];
  subjectTicker: string;
  subjectId: string | null;
  subjectDraft: ChatOperationDraft | null;
} {
  return {
    subjectKind: subject.kind,
    subjectTicker: subject.ticker,
    subjectId: "id" in subject ? subject.id : null,
    subjectDraft: subject.kind === "draft_operation" ? subject.draft : null,
  };
}

export function subjectOfRow(row: {
  subjectKind: string;
  subjectTicker: string;
  subjectId: string | null;
  subjectDraft: unknown;
}): ChatSubject {
  const ticker = row.subjectTicker;
  const market = chatMarketSubjectKinds.find((kind) => kind === row.subjectKind);
  if (market) return { kind: market, ticker };
  const stored = chatStoredSubjectKinds.find((kind) => kind === row.subjectKind);
  if (stored && row.subjectId !== null) return { kind: stored, ticker, id: row.subjectId };
  const draft = chatDraftSchema.safeParse(row.subjectDraft);
  // A row that cannot be read becomes a draft with no legs: it lists, and answers that it is gone.
  return {
    kind: "draft_operation",
    ticker,
    draft: draft.success ? draft.data : { legs: [], recipeId: null },
  };
}
