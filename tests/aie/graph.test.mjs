import { test } from "node:test";
import assert from "node:assert/strict";
import { aie, realGraph, json } from "./helpers.mjs";
const J = x => JSON.parse(JSON.stringify(x)); // les tableaux du contexte vm n'ont pas le même prototype

// Graphe de test minimal (fixture) : terminale -> bac+1 -> ... avec deux voies vers inst:x et une voie non vérifiée.
const edge = (id, from, to, o = {}) => ({ id, from, to, kind: "opportunity", status: "VERIFIED", academic_year: "2027-2028", opportunity_id: id.split("|")[0], ...o });
const prog = (a, b) => ({ id: `progression|${a}|${b}`, from: `level:${a}`, to: `level:${b}`, kind: "progression", status: "STRUCTURAL" });
const FIX = {
  nodes: ["terminale", "bac+1", "bac+2", "bac+3"].map(l => ({ id: `level:${l}`, type: "level" })).concat([
    { id: "inst:x", type: "institution" }, { id: "programme:x:p", type: "programme" }, { id: "programme:x:q", type: "programme" }, { id: "inst:y", type: "institution" }, { id: "programme:y:p", type: "programme" }]),
  edges: [prog("terminale", "bac+1"), prog("bac+1", "bac+2"), prog("bac+2", "bac+3"),
    edge("opp-a|bac+3", "level:bac+3", "programme:x:p"), edge("opp-b|bac+2", "level:bac+2", "programme:x:q"),
    { id: "part_of|p", from: "programme:x:p", to: "inst:x", kind: "part_of", status: "STRUCTURAL" }, { id: "part_of|q", from: "programme:x:q", to: "inst:x", kind: "part_of", status: "STRUCTURAL" },
    edge("opp-c|terminale", "level:terminale", "programme:y:p", { status: "DISCOVERED" }),
    { id: "part_of|yp", from: "programme:y:p", to: "inst:y", kind: "part_of", status: "STRUCTURAL" }]
};

test("k plus courts chemins : meilleur chemin d'abord, alternatives distinctes", () => {
  const g = aie.graph.create(FIX);
  const ps = g.paths("level:terminale", "inst:x", { k: 3 });
  assert.equal(ps.length, 2);
  assert.deepEqual(J(ps[0].opportunities), ["opp-b"]); // via bac+2 (plus court)
  assert.deepEqual(J(ps[1].opportunities), ["opp-a"]);
  assert.ok(ps[0].cost <= ps[1].cost);
  assert.ok(ps.every(p => p.verified));
  assert.equal(g.alternatives("level:terminale", "inst:x").length, 1);
});

test("onlyVerified (défaut) exclut les arêtes non vérifiées ; false les autorise", () => {
  const g = aie.graph.create(FIX);
  assert.equal(g.paths("level:terminale", "inst:y").length, 0);
  const ps = g.paths("level:terminale", "inst:y", { onlyVerified: false });
  assert.equal(ps.length, 1);
  assert.equal(ps[0].verified, false);
});

test("sens inverse : points d'entrée depuis la cible", () => {
  const g = aie.graph.create(FIX);
  const ep = g.entryPoints("inst:x");
  assert.deepEqual(J(ep.map(e => e.level)), ["terminale", "bac+1", "bac+2", "bac+3"]);
  assert.deepEqual(J(g.directEntryLevels("inst:x")), ["bac+2", "bac+3"]);
  assert.deepEqual(J(g.directEntryLevels("inst:y")), []);
  assert.deepEqual(J(g.directEntryLevels("inst:y", { onlyVerified: false })), ["terminale"]);
});

test("références courtes et nœud inconnu", () => {
  const g = aie.graph.create(FIX);
  assert.equal(g.resolve("x"), "inst:x");
  assert.equal(g.resolve("bac+2"), "level:bac+2");
  assert.deepEqual(J(g.paths("level:terminale", "inst:inconnu")), []);
});

test("graphe réel : cohérence structurelle et chemins vérifiés", () => {
  const doc = json("kb/graph/graph.json");
  const ids = new Set(doc.nodes.map(n => n.id));
  assert.ok(doc.edges.every(e => ids.has(e.from) && ids.has(e.to)), "aucune arête orpheline");
  assert.equal(new Set(doc.edges.map(e => e.id)).size, doc.edges.length);
  assert.ok(doc.edges.some(e => e.kind === "parcoursup" && e.from === "level:terminale"));
  assert.equal(doc.report.summary.dangling_institutions, 0);
  const g = realGraph();
  const s = g.stats();
  assert.equal(s.nodes, doc.nodes.length);
  // chaque arête VERIFIED d'opportunité porte une année et au moins une source
  const bad = doc.edges.filter(e => e.kind === "opportunity" && e.status === "VERIFIED" && (!e.academic_year || !(e.source_ids || []).length));
  assert.deepEqual(J(bad.map(e => e.id)), []);
  const epfl = g.paths("level:terminale", "inst:inst-epfl");
  if (g.has("inst:inst-epfl")) assert.ok(epfl.length >= 1 && epfl[0].verified);
});
