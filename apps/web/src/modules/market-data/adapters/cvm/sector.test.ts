import { describe, expect, it } from "vitest";

import { classifySector } from "./sector";

describe("classifySector", () => {
  it.each([
    "Bancos",
    "Intermediação Financeira",
    "Seguradoras e Corretoras",
    "Previdência Privada",
    "Crédito Imobiliário",
    "Arrendamento Mercantil",
    "Factoring",
    "Securitização de Recebíveis",
    "Bolsas de Valores/Mercadorias e Futuros",
  ])("classes %s as financial", (activity) => {
    expect(classifySector(activity)).toBe("financial");
  });

  it.each(["Energia Elétrica", "Saneamento, Serv. Água e Gás"])(
    "classes %s as a utility",
    (activity) => {
      expect(classifySector(activity)).toBe("utility");
    },
  );

  it.each([
    ["Emp. Adm. Part. - Bancos", "financial"],
    ["Emp. Adm. Part. - Crédito Imobiliário", "financial"],
    ["Emp. Adm. Part.-Seguradoras e Corretoras", "financial"],
    ["Emp. Adm. Part. - Energia Elétrica", "utility"],
    ["Emp. Adm. Part.- Saneamento, Serv. Água e Gás", "utility"],
    ["Emp. Adm. Part. - Sem Setor Principal", "other"],
    ["Emp. Adm. Part. - Petróleo e Gás", "other"],
  ])("drops the holding prefix of %s", (activity, sector) => {
    expect(classifySector(activity)).toBe(sector);
  });

  it.each([
    "Petróleo e Gás",
    "Serviços Transporte e Logística",
    "Telecomunicações",
    "Energia Elétrica e Gás",
    "",
    "   ",
  ])("classes %j as other", (activity) => {
    expect(classifySector(activity)).toBe("other");
  });

  it("classes a missing label as other", () => {
    expect(classifySector(null)).toBe("other");
  });

  it("reads a label whose accents are decomposed or padded the same", () => {
    expect(classifySector("  Energia Elétrica ")).toBe("utility");
  });
});
