import { strToU8, zipSync } from "fflate";

// Stock purchases on 15/09/2026, as B3's "Negociação" sheet lists them.
export function sheetOfPurchases(
  ticker: string,
  ...purchases: readonly [quantity: number, price: number][]
): File {
  const header = [
    "Data do Negocio",
    "Tipo de Movimentacao",
    "Mercado",
    "Instituicao",
    "Codigo de Negociacao",
    "Quantidade",
    "Preco",
  ];
  const textCell = (value: string) => `<c t="inlineStr"><is><t>${value}</t></is></c>`;
  const rows = [
    header.map(textCell).join(""),
    ...purchases.map(
      ([quantity, price]) =>
        ["15/09/2026", "Compra", "Mercado a Vista", "XP", ticker].map(textCell).join("") +
        `<c><v>${String(quantity)}</v></c><c><v>${String(price)}</v></c>`,
    ),
  ];
  const bytes = zipSync({
    "xl/workbook.xml": strToU8(
      '<workbook><sheets><sheet name="a" r:id="rId1"/></sheets></workbook>',
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet><sheetData>${rows.map((row) => `<row>${row}</row>`).join("")}</sheetData></worksheet>`,
    ),
  });
  return new File([new Uint8Array(bytes)], "negociacao.xlsx");
}
