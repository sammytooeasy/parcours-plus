// Tests de js/orientation.js sur la vraie copie de l'open data (data/formations-2025.json).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function load() {
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("js/engine.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync("js/orientation.js", "utf8"), ctx);
  const O = ctx.PP.orientation;
  O.useFormations(JSON.parse(fs.readFileSync("data/formations-2025.json", "utf8")));
  return O;
}
const O = load();

test("toutes les formations sont chargées, avec un lien vers leur fiche", () => {
  assert.ok(O.DATA.length > 14000);
  assert.ok(O.ACADEMIES.includes("Lyon") && O.ACADEMIES.length >= 25);
  assert.match(O.DATA[0].lien_form_psup, /^https:\/\/dossierappel\.parcoursup\.fr\//);
});

test("10 vœux, classés, dans la zone et les types demandés", () => {
  const r = O.recommend({ domaines: ["droit"], types: ["licence"], zone: "academie", academie: "Lyon", moyenne: 13, strategie: "equilibre" });
  assert.equal(r.choices.length, 10);
  assert.ok(r.choices.every(c => c.academie === "Lyon"));
  assert.ok(r.choices.every(c => /Licence/.test(c.type)));
  assert.ok(r.choices.every(c => ["ambitious", "aligned", "lower-risk", "last-resort"].includes(c.tier)));
  assert.equal(new Set(r.choices.map(c => c.id)).size, 10, "pas de doublon");
  assert.ok(r.notes.some(n => /pas une probabilité/.test(n)));
});

test("la stratégie change le mélange de vœux", () => {
  const base = { domaines: ["eco"], types: [], zone: "france", moyenne: 14 };
  const count = s => O.recommend({ ...base, strategie: s }).choices.filter(c => c.tier === "ambitious").length;
  assert.ok(count("ambitieux") > count("prudent"));
});

test("toutes les catégories trouvent des formations", () => {
  for (const d of O.DOMAINES) assert.ok(O.candidates({ domaines: [d.key], zone: "france" }).length > 0, d.key);
  for (const t of O.TYPES) assert.ok(O.candidates({ types: [t.key], zone: "france" }).length > 0, t.key);
});

test("la description libre est lue par mots-clés, sans IA", () => {
  assert.deepEqual([...O.domainsFromText("Je veux devenir avocate en droit des affaires")], ["droit"]);
  assert.deepEqual([...O.domainsFromText("")], []);
});

test("chaque conseil factuel a une source, chaque date du calendrier aussi", () => {
  for (const c of Object.values(O.CONSEILS)) for (const it of c.items) if (it.kind === "fait") assert.ok(it.source && /^https:\/\//.test(it.source.url), it.titre);
  for (const d of O.CALENDRIER) assert.ok(d.source && /^\d{4}-\d{2}-\d{2}$/.test(d.date));
  const keys = O.conseilsFor({ domaines: ["eco"], types: ["licence", "prepa"] }).map(c => c.key);
  assert.deepEqual([...keys], ["licence-ast", "prepa-ecg", "prepa-echec", "refus"]);
});

test("les domaines ne se mélangent pas (droit, information-communication)", () => {
  const eco = O.candidates({ domaines: ["eco"], types: ["licence"], zone: "france" });
  assert.ok(!eco.some(d => /^Droit$/.test(d.fil_lib_voe_acc) && !/econom|gestion|financ/.test(d._txt)), "une licence de droit seule n'est pas en économie");
  const info = O.candidates({ domaines: ["info"], zone: "france" });
  assert.ok(!info.some(d => /^Information communication/.test(d.fil_lib_voe_acc) && !/numerique/.test(d._txt)), "information-communication n'est pas de l'informatique");
  assert.ok(info.some(d => /^Informatique/.test(d.fil_lib_voe_acc)));
  assert.ok(O.candidates({ domaines: ["eco"], types: ["prepa"], zone: "france" }).some(d => /^ECG/.test(d.fil_lib_voe_acc)));
});

test("un seul vœu par établissement quand il y a assez de choix, et des filières variées", () => {
  const r = O.recommend({ domaines: ["eco", "droit"], types: ["licence", "prepa"], zone: "region", academie: "Lyon", moyenne: 15.2, strategie: "equilibre" });
  assert.equal(r.choices.length, 10);
  assert.equal(new Set(r.choices.map(c => c.name + c.city)).size, 10);
  assert.ok(new Set(r.choices.map(c => c.type)).size >= 2, "au moins deux filières");
});
