// Chargement des modules js/aie/*.js dans un contexte vm (comme tests/engine.test.mjs), avec les données réelles du dépôt.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../../", import.meta.url);
export const read = p => readFileSync(new URL(p, root), "utf8");
export const json = p => JSON.parse(read(p));

export function loadAIE() {
  const ctx = { PP: {} };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ["targets", "graph", "rules", "optimizer"]) vm.runInContext(read(`js/aie/${f}.js`), ctx, { filename: `${f}.js` });
  return ctx.PP.aie;
}
export const aie = loadAIE();
export const realFormations = () => aie.optimizer.useFormations(json("data/formations-2025.json"));
export const realRules = () => aie.rules.create(json("kb/rules/parcoursup-2027.json"));
export const realGraph = () => aie.graph.create(json("kb/graph/graph.json"));
