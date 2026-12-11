import { test } from "node:test";
import assert from "node:assert/strict";
import { aie, realFormations, realRules, realGraph } from "./helpers.mjs";

const DATA = realFormations(), RULES = realRules(), GRAPH = realGraph();
const profile = (o = {}) => ({ average: 15, academie: "Paris", region: "Ile-de-France", zone: "france", lat: 48.85, lon: 2.35, mobility: "medium", strategy: "equilibre", ...o });
const run = (target, p = {}, opt = {}) => aie.optimizer.optimise({ formations: DATA, rules: RULES, graph: GRAPH, target, profile: profile(p), options: opt });
const N = RULES.limit("voeux-principaux-max");

// Cibles demandées : le domaine de chaque voeu doit rester cohérent, au plus N vœux, aucun doublon, règles respectées.
const TARGETS = {
  "HEC Paris": /ecg|ect|commerce|gestion|econom|management|comptab|dcg|banque|finance|marketing/,
  "ESSEC": /ecg|ect|commerce|gestion|econom|management|comptab|dcg|banque|finance|marketing/,
  "ESCP": /ecg|ect|commerce|gestion|econom|management|comptab|dcg|banque|finance|marketing/,
  "Polytechnique": /mpsi|pcsi|ptsi|mp2i|tsi|bcpst|tpc|mpi|ingenieur|mathemat|physique|chimie|mecanique|electr|genie|industri|materiaux|energie|informatique|numerique|sciences|cmi/,
  "ENS Paris-Saclay": /mpsi|pcsi|ptsi|mp2i|tsi|bcpst|tpc|ecg|normale|ingenieur|mathemat|physique|chimie|mecanique|electr|genie|informatique|biolog|vivant|econom|gestion|sciences|cmi|\bcpge\b/,
  "ENS Ulm": /lettres|b\/l|mpsi|pcsi|bcpst|mp2i|litter|histoire|philosoph|langue|sociolog|geograph|psycholog|mathemat|physique|chimie|ingenieur|sciences|normale|politi|biolog/,
  "Dauphine": /dauphine|ecg|ect|commerce|gestion|econom|management|comptab|finance|droit|informatique|politi|mathemat/,
  "Sciences Po": /politi|sciences po|iep|institut d.etudes|lettres|b\/l|droit|histoire|econom|gestion|sociolog|shs|relations/,
  "médecine": /pass|las|sante|medec|pharma|odonto|maieut|biolog|vivant|chimie|economie|histoire|langu|informatique|sciences|droit|psychologie|staps|activites|mathemat|physique|gestion/,
  "droit": /droit|juridi|notari|politi|econom|gestion/,
  "informatique": /informatique|numerique|reseaux|donnees|cyber|mp2i|multimedia|mathemat|physique|ingenieur|genie|electr|sciences/,
  "mathématiques": /mathemat|mpsi|mp2i|mpi|informatique|physique|ingenieur|sciences|numerique|donnees|statistique|cmi/,
  "architecture": /architect|paysage|art|design|dn made/
};

for (const [t, re] of Object.entries(TARGETS)) {
  test(`cible « ${t} » : vœux cohérents, plafond des règles, aucun doublon`, () => {
    const r = run(t);
    assert.equal(r.ok, true, r.error);
    assert.ok(r.wishes.length > 0 && r.wishes.length <= N, `${r.wishes.length} vœux`);
    assert.equal(new Set(r.wishes.map(w => w.id)).size, r.wishes.length);
    assert.equal(r.rulesCheck.ok, true);
    for (const w of r.wishes) {
      const txt = (w.name + " " + w.programme + " " + w.type).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      assert.match(txt, re, `vœu hors domaine pour ${t} : ${w.name} / ${w.programme}`);
      assert.ok(["ambition", "coeur", "alternative", "filet"].includes(w.category));
    }
    assert.equal(r.score.isAdmissionProbability, false);
    assert.match(r.notes.join(" "), /pas une probabilité/);
    assert.match(r.freshness.note, /2027/);
  });
}

test("déterminisme : mêmes entrées, même sortie", () => {
  const a = JSON.stringify(run("HEC Paris").wishes.map(w => [w.id, w.relevanceScore, w.category]));
  const b = JSON.stringify(run("HEC Paris").wishes.map(w => [w.id, w.relevanceScore, w.category]));
  assert.equal(a, b);
});

test("filet de sécurité toujours dans le domaine de la cible (régression : licence de théologie pour HEC)", () => {
  for (const t of ["HEC Paris", "ESSEC", "ESCP", "Dauphine"]) {
    const r = run(t, { average: 11 });
    for (const w of r.wishes) assert.doesNotMatch((w.name + w.programme).toLowerCase(), /theolog/);
    const filets = r.wishes.filter(w => w.category === "filet");
    for (const f of filets) assert.match((f.programme + " " + f.type).toLowerCase(), /ecg|ect|commerce|gestion|econom|management|comptab|dcg|banque|finance|marketing|droit|politi|informatique|mathemat/);
  }
});

// Fixture synthétique : zone A sans licence de droit sûre mais avec une licence de théologie non sélective ; licence de droit sûre en zone B.
const row = (id, o) => ({ cod_aff_form: id, g_ea_lib_vx: "Univ " + id, ville_etab: "V" + id, acad_mies: "A", region_etab_aff: "RA", fili: "Licence", form_lib_voe_acc: "Licence - Droit",
  fil_lib_voe_acc: "Droit", detail_forma: null, select_form: "formation sélective", taux_acces_ens: 10, pct_sansmention: 5, pct_ab: 20, pct_b: 35, pct_tb: 30, pct_tbf: 10, lat: 45, lon: 4, ...o });
const FIXROWS = [row("1", {}), row("2", { taux_acces_ens: 20 }), row("3", { taux_acces_ens: 30 }),
  row("4", { fil_lib_voe_acc: "Théologie", form_lib_voe_acc: "Licence - Théologie", select_form: "formation non sélective", taux_acces_ens: 99 }),
  row("5", { acad_mies: "B", region_etab_aff: "RB", taux_acces_ens: 95, select_form: "formation non sélective" })];
const FIXDATA = (() => { const cols = Object.keys(FIXROWS[0]); return { cols, rows: FIXROWS.map(r => cols.map(c => r[c])) }; })();

test("zone restreinte sans filet : avertissement, jamais un filet hors domaine ; l'élargissement géographique ajoute un filet DU DOMAINE", () => {
  const base = { formations: FIXDATA, rules: RULES, target: "droit", profile: { average: 15, zone: "academie", academie: "A", region: "RA" } };
  const narrow = aie.optimizer.optimise({ ...base, options: { nWishes: 3 } });
  assert.equal(narrow.safety.found, false);
  assert.ok(narrow.warnings.some(x => /filet de sécurité/.test(x)));
  assert.ok(narrow.warnings.some(x => /élargir la géographie/.test(x)));
  assert.ok(!narrow.wishes.some(w => /théolog/i.test(w.programme)), "pas de théologie");
  assert.ok(!narrow.wishes.some(w => w.id === "5"));
  const wide = aie.optimizer.optimise({ ...base, options: { nWishes: 3, widenSafetyGeography: true } });
  assert.equal(wide.safety.found, true);
  assert.equal(wide.safety.widenedGeography, true);
  assert.ok(wide.wishes.some(w => w.id === "5" && w.category === "filet"));
  assert.ok(!wide.wishes.some(w => /théolog/i.test(w.programme)));
});

test("sans moyenne : composante d'adéquation retirée, aucun nombre inventé", () => {
  const r = run("droit", { average: null });
  assert.equal(r.ok, true);
  assert.ok(r.score.unavailableComponents.includes("fit"));
  assert.ok(r.wishes.every(w => w.components.fit === null));
  assert.match(r.notes.join(" "), /Sans moyenne/);
});

test("budget : composante indisponible tant que l'open data n'a pas de coût", () => {
  assert.ok(run("droit").score.unavailableComponents.includes("budget"));
  const d = DATA.slice(0, 3000).map(x => ({ ...x, cost_eur: x.fili === "Licence" ? 400 : 9000 }));
  const r = aie.optimizer.optimise({ formations: d, rules: RULES, target: "droit", profile: profile({ budgetMax: 1000 }) });
  assert.ok(!r.score.unavailableComponents.includes("budget"));
});

test("nombre de vœux : vient des règles VERIFIED ; sinon erreur explicite (pas de valeur par défaut)", () => {
  const none = aie.optimizer.optimise({ formations: DATA, rules: aie.rules.create(null), target: "droit", profile: profile() });
  assert.equal(none.ok, false);
  assert.match(none.error, /voeux-principaux-max/);
  const three = aie.optimizer.optimise({ formations: DATA, rules: aie.rules.create(null), target: "droit", profile: profile(), options: { nWishes: 3 } });
  assert.equal(three.wishes.length, 3);
});

test("diversification : au plus un vœu par établissement quand la liste peut être pleine", () => {
  const r = run("droit");
  const names = r.wishes.map(w => w.name);
  assert.equal(new Set(names).size, names.length);
});

test("cible à l'étranger : voies vérifiées du graphe exposées, note hors Parcoursup", () => {
  const r = run({ key: "international", label: "EPFL", institutionIds: ["inst-epfl"], domains: ["ingenierie"], adjacent: [], feeders: [], abroad: true });
  assert.equal(r.ok, true);
  assert.match(r.notes.join(" "), /hors Parcoursup/);
  assert.ok(r.pathways.length >= 1, "au moins une voie vérifiée vers inst-epfl");
  assert.ok(r.pathways.every(p => p.verified));
  assert.ok(["current", "reconfirm"].includes(r.pathways[0].freshness));
});

test("fraîcheur : un fait vérifié pour une année antérieure est signalé « à reconfirmer pour 2027 »", () => {
  const old = aie.graph.create({
    nodes: [{ id: "level:terminale" }, { id: "inst:z" }, { id: "programme:z:p" }],
    edges: [{ id: "o|terminale", from: "level:terminale", to: "programme:z:p", kind: "opportunity", status: "VERIFIED", academic_year: "2026-2027", opportunity_id: "o", title: "Voie Z", freshness: "reconfirm", freshness_note: "vérifié pour 2026-2027, à reconfirmer pour 2027" },
      { id: "part_of|p", from: "programme:z:p", to: "inst:z", kind: "part_of", status: "STRUCTURAL" }]
  });
  const p = old.paths("level:terminale", "inst:z")[0];
  assert.equal(p.freshness, "reconfirm");
  assert.match(p.freshnessNotes[0], /à reconfirmer pour 2027/);
});

test("cible inconnue : erreur claire", () => {
  assert.equal(run("zzz inconnue").ok, false);
});

test("HEC Paris : voie vérifiée du graphe réel exposée avec sa fraîcheur", () => {
  const r = run("HEC Paris");
  if (GRAPH.has("inst:inst-hec-paris") && GRAPH.directEntryLevels("inst-hec-paris").length) {
    assert.ok(r.pathways.length >= 1);
    assert.ok(r.pathways.every(p => p.verified && ["current", "reconfirm"].includes(p.freshness)));
  }
});
