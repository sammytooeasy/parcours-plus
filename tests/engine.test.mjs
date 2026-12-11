import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../js/engine.js", import.meta.url), "utf8");
function loadEngine() {
  const ctx = { PP: {} };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.PP.engine;
}

// Small synthetic fixture (test-only).
const row = (id, o) => ({ cod_aff_form: id, ville_etab: "Lyon", dep: "69", dep_lib: "Rhône", region_etab_aff: "Auvergne-Rhône-Alpes",
  g_olocalisation_des_formations: { lat: 45.76, lon: 4.84 }, lien_form_psup: "https://example.org/" + id,
  pct_sansmention: 20, pct_ab: 30, pct_b: 30, pct_tb: 15, pct_tbf: 5, ...o });
const FIX = [
  row("1", { fili: "CPGE", fil_lib_voe_acc: "ECG - Mathématiques appliquées", g_ea_lib_vx: "Lycée A", taux_acces_ens: 20, pct_sansmention: 0, pct_ab: 5, pct_b: 25, pct_tb: 40, pct_tbf: 30 }),
  row("2", { fili: "CPGE", fil_lib_voe_acc: "ECG - Mathématiques approfondies", g_ea_lib_vx: "Lycée B", taux_acces_ens: 45 }),
  row("3", { fili: "Licence", fil_lib_voe_acc: "Economie et gestion", g_ea_lib_vx: "Université Lyon 2", taux_acces_ens: 95 }),
  row("4", { fili: "Licence", fil_lib_voe_acc: "Economie", g_ea_lib_vx: "Université Lyon 3", taux_acces_ens: 60 }),
  row("5", { fili: "Licence", fil_lib_voe_acc: "Gestion", g_ea_lib_vx: "Université Paris", ville_etab: "Paris", dep: "75", dep_lib: "Paris", region_etab_aff: "Ile-de-France", taux_acces_ens: 34, g_olocalisation_des_formations: { lat: 48.85, lon: 2.35 } })
];

test("analyseReport parses grades deterministically", () => {
  const E = loadEngine();
  const r = E.analyseReport("Mathematics: 15.5\nEnglish: 14\nnot a grade line\nPhilosophy = 12,5\nSport: 25");
  assert.deepEqual([...r.subjects.map(s => s.subject)], ["Mathematics", "English", "Philosophy"]);
  assert.equal(r.maths, 15.5);
  assert.equal(r.average, 14);
  assert.equal(r.method, "Deterministic text parsing (no AI)");
  const s = E.analyseReport(E.SYNTHETIC_REPORT);
  assert.equal(s.subjects.length, 8);
  assert.match(E.SYNTHETIC_REPORT, /SYNTHETIC/);
  assert.equal(E.analyseReport("").average, null);
});

test("routes for HEC Paris have a primary route ending at dream", () => {
  const E = loadEngine();
  const rs = E.routes("com", "HEC Paris");
  const p = rs.find(r => r.kind === "primary");
  assert.equal(p.key, "prepa-ecg");
  assert.equal(p.endsAtDream, true);
  assert.equal(p.nodes[0].id, "now");
  assert.equal(p.nodes.at(-1).id, "dream");
  assert.ok(rs.every(r => r.nodes[0].id === "now"));
  assert.ok(rs.every(r => r.endsAtDream === (r.nodes.at(-1).id === "dream")));
  const ast = rs.find(r => r.key === "licence-ast");
  assert.ok(ast.nodes.some(n => /180 ECTS/.test(n.prerequisites)));
  const ing = E.routes("ing", "MINES Paris");
  assert.ok(ing.find(r => r.key === "licence-gei").nodes.some(n => n.source && /Notice-GEI-UNIV-2026-V4/.test(n.source.url)));
  assert.equal(ing.find(r => r.key === "postbac-eng").nodes.find(n => n.stage === "Passerelle").verified, false);
});

test("reroute picks an alternative ending at dream, null when all unavailable", () => {
  const E = loadEngine();
  const rs = E.routes("com", "HEC Paris");
  const r = E.reroute(rs, ["prepa-ecg"]);
  assert.equal(r.route.key, "licence-ast");
  assert.equal(r.route.nodes.at(-1).id, "dream");
  assert.ok(r.steps.length > 1);
  const fb = E.reroute(rs, ["prepa-ecg", "licence-ast"]);
  assert.equal(fb.route.kind, "fallback");
  const none = E.reroute(rs, rs.map(x => x.key));
  assert.equal(none.route, null);
});

test("strategy returns at most 10 choices with valid tiers and reasons", () => {
  const E = loadEngine();
  E.useData(FIX);
  const out = E.strategy({ domain: "com", school: "HEC Paris", routeKey: "prepa-ecg", average: 15, maths: 15, places: ["Lyon (city)"] });
  const valid = new Set(Object.keys(E.TIERS));
  assert.ok(out.choices.length > 0 && out.choices.length <= 10);
  for (const c of out.choices) {
    assert.ok(valid.has(c.tier), c.tier);
    assert.ok(c.reasons.length >= 1 && c.reasons.length <= 3);
  }
  assert.ok(out.choices.some(c => c.tier === "last-resort" && c.id === "3"));
  assert.ok(out.choices.every(c => c.city === "Lyon"), "location filter applied");
  assert.ok(out.notes.some(n => /not a probability/.test(n)));
});

test("explorer: matches, distance, csv, abroadList, safetyNet", () => {
  const E = loadEngine();
  E.useData(FIX);
  assert.equal(E.matches({ q: "gestion" }).length, 2);
  assert.equal(E.matches({ sort: "open" })[0].cod_aff_form, "3");
  assert.ok(E.distance(FIX[4], "Lyon") > 350);
  assert.match(E.csv(), /^﻿g_ea_lib_vx;/);
  const a = E.abroadList({ countries: ["ch"], domain: "ing", today: new Date(2026, 11, 10) });
  assert.equal(a.length, 1);
  assert.equal(a[0].tag.kind, "tbv");
  const sn = E.safetyNet({ domain: "com", school: "HEC Paris", average: 14 });
  assert.ok(sn.sections.length >= 5);
});

function engineWithFetch(fetchImpl) {
  const ctx = { PP: {}, fetch: fetchImpl, AbortController, URLSearchParams, setTimeout, clearTimeout };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.PP.engine;
}
const ok = rows => ({ ok: true, status: 200, json: async () => rows });

test("load: slow live API falls back to the labelled snapshot", async () => {
  const E = engineWithFetch((url, init) => url.startsWith("data/")
    ? Promise.resolve(ok(FIX))
    : new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted")))));
  await E.load({ timeoutMs: 50, snapshotUrl: "data/x.json" });
  assert.equal(E.SOURCE, "snapshot");
  assert.equal(E.ready, true);
  assert.equal(E.DATA.length, FIX.length);
});

test("load: live API is used when it answers in time", async () => {
  const E = engineWithFetch(url => Promise.resolve(ok(url.startsWith("data/") ? [] : FIX)));
  await E.load({ timeoutMs: 1000, snapshotUrl: "data/x.json" });
  assert.equal(E.SOURCE, "live");
  assert.equal(E.DATA.length, FIX.length);
});

test("load: without a snapshot the live error is reported, not hidden", async () => {
  const E = engineWithFetch(() => Promise.resolve({ ok: false, status: 503, json: async () => null }));
  await assert.rejects(() => E.load({}), /HTTP 503/);
});
