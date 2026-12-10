import type { CompanySector } from "../../schema";

// A holding files its subsidiaries' sector behind this prefix, with or
// without spaces around the hyphen.
const HOLDING_PREFIX = /^Emp\. Adm\. Part\.\s*-\s*/;

// The CVM's `Setor_Atividade` labels Greenblatt's exclusions cover
// (docs/adr/0087).
const FINANCIAL = new Set([
  "Bancos",
  "Intermediação Financeira",
  "Seguradoras e Corretoras",
  "Previdência Privada",
  "Crédito Imobiliário",
  "Arrendamento Mercantil",
  "Factoring",
  "Securitização de Recebíveis",
  "Bolsas de Valores/Mercadorias e Futuros",
]);
const UTILITY = new Set(["Energia Elétrica", "Saneamento, Serv. Água e Gás"]);

export function classifySector(activity: string | null): CompanySector {
  const label = (activity ?? "").normalize("NFC").trim().replace(HOLDING_PREFIX, "");
  if (FINANCIAL.has(label)) {
    return "financial";
  }
  return UTILITY.has(label) ? "utility" : "other";
}
