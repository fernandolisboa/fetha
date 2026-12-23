export const lessonsViews = ["jornada", "temas", "estruturas", "tecnicas"] as const;
export type LessonsView = (typeof lessonsViews)[number];

export const VIEW_PATH: Record<LessonsView, string> = {
  jornada: "/aprender",
  temas: "/aprender?ver=temas",
  estruturas: "/aprender?ver=estruturas",
  tecnicas: "/aprender?ver=tecnicas",
};

export function lessonsViewOf(ver: string | string[] | undefined): LessonsView {
  return lessonsViews.find((view) => view === ver) ?? "jornada";
}
