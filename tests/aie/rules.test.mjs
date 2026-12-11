import { test } from "node:test";
import assert from "node:assert/strict";
import { aie, realRules, json } from "./helpers.mjs";

const J = x => JSON.parse(JSON.stringify(x));
const wishes = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: "f" + i, track: "formation", filiere: "Licence", ...extra }));
// Règles de test (valeurs fictives, uniquement pour exercer le code : le code n'en connaît aucune).
const R = (id, value, status = "VERIFIED", extra = {}) => ({ id, category: "voeux", value, status, source_id: "src-test", locator: "p.1", applies_to: "tous", ...extra });
const FIX = aie.rules.create({ campaign: 2027, rules: [R("voeux-principaux-max", 4), R("apprentissage-voeux-max", 2), R("pc-voeux-max", 3),
  R("voeux-sous-voeux-cap-total", 5), R("voeux-sous-voeux-cap-par-voeu", 3), R("voeux-multiples-paramedical-max", 1),
  R("voeux-licences-pas-multiples", null), R("voeux-sous-voeux-hors-plafond", null, "VERIFIED", { applies_to: "IFSI, concours communs" })] });

test("plafond de vœux principaux lu dans le fichier, avec source", () => {
  assert.equal(FIX.validate({ wishes: wishes(4) }).ok, true);
  const r = FIX.validate({ wishes: wishes(5) });
  assert.equal(r.ok, false);
  assert.equal(r.violations[0].rule_id, "voeux-principaux-max");
  assert.equal(r.violations[0].limit, 4);
  assert.equal(r.violations[0].source_id, "src-test");
});

test("apprentissage compté en plus ; phase complémentaire a son propre plafond", () => {
  const w = wishes(4).concat([{ id: "a1", track: "apprentissage" }, { id: "a2", track: "apprentissage" }]);
  assert.equal(FIX.validate({ wishes: w }).ok, true);
  assert.equal(FIX.validate({ wishes: w.concat([{ id: "a3", track: "apprentissage" }]) }).violations[0].rule_id, "apprentissage-voeux-max");
  assert.equal(FIX.validate({ phase: "complementaire", wishes: wishes(3) }).ok, true);
  assert.equal(FIX.validate({ phase: "complementaire", wishes: wishes(4) }).violations[0].rule_id, "pc-voeux-max");
});

test("sous-vœux : plafond total, par vœu, hors plafond, licences, paramédical, doublons", () => {
  const multi = (id, n, o = {}) => ({ id, track: "formation", filiere: "BTS", multiple: true, subWishes: n, ...o });
  assert.equal(FIX.validate({ wishes: [multi("a", 3), multi("b", 2)] }).ok, true);
  assert.ok(J(FIX.validate({ wishes: [multi("a", 3), multi("b", 3)] }).violations).some(v => v.rule_id === "voeux-sous-voeux-cap-total"));
  assert.ok(J(FIX.validate({ wishes: [multi("a", 4)] }).violations).some(v => v.rule_id === "voeux-sous-voeux-cap-par-voeu"));
  // hors plafond (drapeau ou filière listée) : non décompté
  assert.equal(FIX.validate({ wishes: [multi("a", 3), multi("b", 40, { horsPlafond: true })] }).counts.subWishes, 3);
  assert.equal(FIX.validate({ wishes: [multi("a", 3), multi("b", 2, { filiere: "IFSI" })] }).counts.subWishes, 3);
  assert.ok(J(FIX.validate({ wishes: [multi("l", 2, { filiere: "Licence" })] }).violations).some(v => v.rule_id === "voeux-licences-pas-multiples"));
  assert.ok(J(FIX.validate({ wishes: [multi("p1", 1, { filiere: "IFSI" }), multi("p2", 1, { filiere: "IFSI" })] }).violations).some(v => v.rule_id === "voeux-multiples-paramedical-max"));
  const d = FIX.validate({ wishes: [{ id: "x" }, { id: "x" }] });
  assert.equal(d.violations[0].rule_id, "integrite-doublon");
});

test("une règle non VERIFIED n'est jamais appliquée : elle est signalée dans unchecked", () => {
  const r = aie.rules.create({ rules: [R("voeux-principaux-max", 2, "UNVERIFIED"), R("pc-voeux-max", 2, "OUTDATED")] });
  const v = r.validate({ wishes: wishes(30) });
  assert.equal(v.ok, true);
  assert.equal(J(v.unchecked).find(u => u.rule_id === "voeux-principaux-max").reason.includes("UNVERIFIED"), true);
  assert.equal(r.limit("voeux-principaux-max"), null);
  assert.equal(aie.rules.create(null).validate({ wishes: wishes(30) }).ok, true); // sans fichier : rien d'inventé
  assert.ok(aie.rules.create(null).validate({ wishes: [] }).unchecked.length > 0);
});

test("fichier réel kb/rules/parcoursup-2027.json : plafond principal = valeur du fichier", () => {
  const doc = json("kb/rules/parcoursup-2027.json");
  const rules = realRules();
  const rule = doc.rules.find(r => r.id === "voeux-principaux-max");
  if (rule && rule.status === "VERIFIED") {
    assert.equal(rules.limit("voeux-principaux-max"), rule.value);
    assert.equal(rules.validate({ wishes: wishes(rule.value) }).ok, true);
    const v = rules.validate({ wishes: wishes(rule.value + 1) });
    assert.equal(v.ok, false);
    assert.ok(v.violations[0].source_id);
  }
  // Toute règle non VERIFIED du fichier est ignorée par limit()
  for (const r of doc.rules) if (r.status !== "VERIFIED") assert.equal(rules.limit(r.id), null);
  assert.ok(rules.summary().count === doc.rules.length);
});

test("calendrier : règles VERIFIED datées à une date donnée", () => {
  const doc = json("kb/rules/parcoursup-2027.json");
  const dated = doc.rules.find(r => r.status === "VERIFIED" && r.date);
  if (dated) assert.ok(J(realRules().calendarAt(dated.date)).some(r => r.id === dated.id));
});
