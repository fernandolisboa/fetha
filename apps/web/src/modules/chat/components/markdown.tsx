import { Fragment, type ReactNode } from "react";

import type { ChatWebSource } from "../types";
import { WebSourceLink } from "./web-source-link";

type Block = { kind: "paragraph" | "list"; lines: string[] };

function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let separated = true;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") {
      separated = true;
      continue;
    }
    const item = /^\s*- (.*)$/.exec(line)?.[1];
    const kind = item === undefined ? "paragraph" : "list";
    const last = blocks.at(-1);
    if (!separated && last?.kind === kind) {
      last.lines.push(item ?? line);
    } else {
      blocks.push({ kind, lines: [item ?? line] });
    }
    separated = false;
  }
  return blocks;
}

const SOURCE_MARKER = /\[(w\d+(?:\s*,\s*w\d+)*)\]/;

function cited(text: string, sources: ChatWebSource[]): ReactNode[] {
  return text.split(SOURCE_MARKER).map((part, index) => {
    if (index % 2 === 0) return part;
    const found = part.split(",").flatMap((id) => sources.find((s) => s.id === id.trim()) ?? []);
    return found.map((source, position) => (
      <Fragment key={`${String(index)}-${source.id}-${String(position)}`}>
        {position > 0 ? " " : null}
        <WebSourceLink source={source} label={source.site} className="text-xs whitespace-nowrap" />
      </Fragment>
    ));
  });
}

// Non-breaking, so a line never ends between "R$" and its number.
function inline(text: string, sources: ChatWebSource[]): ReactNode[] {
  return text
    .replace(/R\$ (?=[-−]?\d)/g, "R$\u00a0")
    .split(/\*\*([^*\n]+)\*\*/)
    .map((part, index) =>
      index % 2 === 1 ? (
        <strong key={index} className="font-semibold">
          {cited(part, sources)}
        </strong>
      ) : (
        <Fragment key={index}>{cited(part, sources)}</Fragment>
      ),
    );
}

// The reply is model output: it only ever becomes text nodes inside these few elements, never
// HTML. A link's address comes from the stored source a marker names, never from the text.
export function ReplyText({ text, sources }: { text: string; sources: ChatWebSource[] }) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 text-pretty wrap-anywhere tabular-nums">
      {blocksOf(text).map((block, index) =>
        block.kind === "list" ? (
          <ul key={index} className="flex list-disc flex-col gap-1 pl-4">
            {block.lines.map((line, position) => (
              <li key={position}>{inline(line, sources)}</li>
            ))}
          </ul>
        ) : (
          <p key={index} className="whitespace-pre-line">
            {inline(block.lines.join("\n"), sources)}
          </p>
        ),
      )}
    </div>
  );
}
