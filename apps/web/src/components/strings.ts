const en = {
  scrollRegion: "Table that scrolls sideways",
};

const ptBR = {
  scrollRegion: "Tabela com rolagem horizontal",
} satisfies typeof en;

export const sharedStrings = { en, ptBR } as const;

export const t = sharedStrings.ptBR;
