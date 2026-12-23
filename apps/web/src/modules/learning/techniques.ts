import {
  techniqueCatalogSchema,
  techniqueState,
  type Technique,
  type TechniqueGroupEntry,
} from "@fetha/contracts";

import techniquesJson from "./content/techniques.json";

const catalog = techniqueCatalogSchema.parse(techniquesJson);

export type TechniqueGroup = TechniqueGroupEntry & { techniques: Technique[] };

export function techniqueGroups(): TechniqueGroup[] {
  return catalog.groups.map((group) => ({
    ...group,
    techniques: catalog.techniques.filter((technique) => technique.group === group.id),
  }));
}

export function techniqueCount(): { total: number; computed: number } {
  return {
    total: catalog.techniques.length,
    computed: catalog.techniques.filter((technique) => techniqueState(technique) === "computed")
      .length,
  };
}
