import { figuresIn, type DecimalString } from "@fetha/contracts";

const PT_BR_THOUSANDS = /^\d{1,3}(\.\d{3})+$/;

const keysOf = (text: string): string[] => figuresIn(text).flatMap((figure) => figure.keys);

// A price the investor typed in the thousands form is read only as thousands: "135.000" is not
// 135, though the reply check accepts either reading.
const writtenKeys = (text: string): string[] =>
  figuresIn(text).flatMap((figure) =>
    PT_BR_THOUSANDS.test(figure.text) ? keysOf(figure.text.replaceAll(".", "")) : figure.keys,
  );

// Whether the investor wrote this value, in any of its readings, in one of `questions`
// (docs/adr/0097 section 4).
export function writtenFigures(questions: readonly string[]): (price: DecimalString) => boolean {
  const written = new Set(questions.flatMap(writtenKeys));
  return (price) => keysOf(price.replace(".", ",")).some((key) => written.has(key));
}
