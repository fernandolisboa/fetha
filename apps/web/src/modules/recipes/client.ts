// A client-safe entry point into `recipes` (ticket #380): `./index.ts` re-exports server
// components that pull in `next/headers`, which a client component can never import even
// transitively.
export { exitText } from "./rule-text";
export { RecipePicker } from "./components/recipe-picker";
export type { RecipeCard, RiskOption } from "./cards";
