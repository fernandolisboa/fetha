import { figuresIn, type DecimalString } from "@fetha/contracts";

const keysOf = (text: string): string[] => figuresIn(text).flatMap((figure) => figure.keys);

// Whether the investor wrote this value, in any of its readings, in one of `questions`
// (docs/adr/0097 section 4).
export function writtenFigures(questions: readonly string[]): (price: DecimalString) => boolean {
  const written = new Set(questions.flatMap(keysOf));
  return (price) => keysOf(price.replace(".", ",")).some((key) => written.has(key));
}
