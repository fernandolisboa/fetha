import type { ReactNode } from "react";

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

// Non-breaking, so a line never ends between "R$" and its number.
function inline(text: string): ReactNode[] {
  return text
    .replace(/R\$ (?=[-−]?\d)/g, "R$\u00a0")
    .split(/\*\*([^*\n]+)\*\*/)
    .map((part, index) =>
      index % 2 === 1 ? (
        <strong key={index} className="font-semibold">
          {part}
        </strong>
      ) : (
        part
      ),
    );
}

// The reply is model output: it only ever becomes text nodes inside these few elements, never
// HTML and never a link.
export function ReplyText({ text }: { text: string }) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 text-pretty wrap-anywhere tabular-nums">
      {blocksOf(text).map((block, index) =>
        block.kind === "list" ? (
          <ul key={index} className="flex list-disc flex-col gap-1 pl-4">
            {block.lines.map((line, position) => (
              <li key={position}>{inline(line)}</li>
            ))}
          </ul>
        ) : (
          <p key={index} className="whitespace-pre-line">
            {inline(block.lines.join("\n"))}
          </p>
        ),
      )}
    </div>
  );
}
