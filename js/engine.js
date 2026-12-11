/* Parcours+ engine: logic and data only, no DOM access. Classic script; also loads in Node (tests).
 * Independent guidance tool. Not affiliated with Parcoursup or the French government.
 * Contract: docs/CONTRACT.md (PP.engine). */
(function (G) {
  "use strict";
  const PP = (G.PP = G.PP || {});

  const API = "https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/fr-esr-parcoursup/exports/json";
  const QUERY = {
    select: "fili,fil_lib_voe_acc,g_ea_lib_vx,ville_etab,dep,dep_lib,region_etab_aff,capa_fin,taux_acces_ens,pct_sansmention,pct_ab,pct_b,pct_tb,pct_tbf,lien_form_psup,g_olocalisation_des_formations,cod_aff_form,detail_forma",
    where: 'form_lib_voe_acc="Classe préparatoire économique et commerciale" or form_lib_voe_acc="Classe préparatoire scientifique" or fil_lib_voe_acc="Formation d\'ingénieur Bac + 5" or fili="Licence" or fili="Licence_Las" or fili="PASS"'
  };
  const TBV = "To be verified";
  const GEI_NOTICE = { label: "GEI-UNIV 2026 official notice", url: "https://www.geiuniv.com/wp-content/uploads/2026/02/Notice-GEI-UNIV-2026-V4.pdf" };
  const OPEN_DATA = { label: "Parcoursup open data, 2025 session", url: "https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-parcoursup/" };

  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const city = d => String(d.ville_etab ?? "").replace(/\s+\d+(er|e|ème)\s+Arrondissement/i, "").trim();
  // Published bands are rounded and can sum to 101%; cap so we never display more than 100%.
  const strength = d => Math.min(100, (d.pct_b || 0) + (d.pct_tb || 0) + (d.pct_tbf || 0));

  const E = {
    ready: false, SOURCE: null, DATA: [], LIC: [], PLACES: new Map(), CITIES: new Map(),
    DOMAINS: { com: "Business school", ing: "Engineering school" }
  };

  /* ---------- Data loading ---------- */
  function useData(rows) {
    E.DATA = Array.isArray(rows) ? rows : [];
    E.LIC = E.DATA.filter(d => ["Licence", "Licence_Las", "PASS"].includes(d.fili));
    E.PLACES.clear(); E.CITIES.clear();
    const pos = {};
    E.DATA.forEach(d => {
      const c = city(d);
      E.PLACES.set(`${c} (city)`, x => city(x) === c);
      E.PLACES.set(`${d.dep_lib} (département ${d.dep})`, x => x.dep === d.dep);
      E.PLACES.set(`${d.region_etab_aff} (region)`, x => x.region_etab_aff === d.region_etab_aff);
      const g = d.g_olocalisation_des_formations;
      if (g) (pos[c] ??= []).push(g);
    });
    Object.entries(pos).forEach(([n, a]) => E.CITIES.set(n, {
      lat: a.reduce((t, g) => t + g.lat, 0) / a.length,
      lon: a.reduce((t, g) => t + g.lon, 0) / a.length
    }));
    E.ready = true;
  }
  // Live official API first. If it fails or is slower than timeoutMs, use the saved copy of the same
  // query (data/parcoursup-2025.json, downloaded 10/12/2026) and say so: E.SOURCE tells the UI which one is shown.
  const SNAPSHOT = { url: "data/parcoursup-2025.json", saved: "10/12/2026" };
  async function fetchRows(url, ms) {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const t = ctl && ms ? setTimeout(() => ctl.abort(), ms) : null;
    try {
      const r = await G.fetch(url, ctl ? { signal: ctl.signal } : undefined);
      if (!r.ok) throw new Error(`Parcoursup open data request failed (HTTP ${r.status})`);
      const rows = await r.json();
      if (!Array.isArray(rows)) throw new Error("Parcoursup open data returned an unexpected format");
      return rows;
    } finally { if (t) clearTimeout(t); }
  }
  async function load(opts = {}) {
    try {
      useData(await fetchRows(API + "?" + new URLSearchParams(QUERY), opts.timeoutMs));
      E.SOURCE = "live";
    } catch (liveErr) {
      if (!opts.snapshotUrl) throw liveErr;
      if (G.console) G.console.warn("Live open data unavailable, using the saved copy:", liveErr && liveErr.message);
      useData(await fetchRows(opts.snapshotUrl));
      E.SOURCE = "snapshot";
    }
  }

  /* ---------- Places, distance, explorer ---------- */
  function inPlaces(d, places) {
    const list = (places || []).filter(k => E.PLACES.has(k));
    return !list.length || list.some(k => E.PLACES.get(k)(d));
  }
  function distance(d, home) {
    const h = E.CITIES.get(home), g = d && d.g_olocalisation_des_formations;
    if (!h || !g) return null;
    const R = Math.PI / 180;
    const a = Math.sin((g.lat - h.lat) * R / 2) ** 2 + Math.cos(h.lat * R) * Math.cos(g.lat * R) * Math.sin((g.lon - h.lon) * R / 2) ** 2;
    return Math.round(12742 * Math.asin(Math.sqrt(a)));
  }
  function matches({ q = "", sort = "", home = "", places = [] } = {}) {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const list = E.LIC.filter(d => inPlaces(d, places) &&
      words.every(w => norm(`${d.fil_lib_voe_acc} ${d.detail_forma || ""} ${d.g_ea_lib_vx} ${d.ville_etab}`).includes(w)));
    const name = (a, b) => String(a.g_ea_lib_vx).localeCompare(b.g_ea_lib_vx, "fr") || String(a.fil_lib_voe_acc).localeCompare(b.fil_lib_voe_acc, "fr");
    const by = { open: d => -(d.taux_acces_ens ?? -1), hard: d => d.taux_acces_ens ?? 999, near: d => distance(d, home) ?? 99999 }[sort];
    return list.sort((a, b) => by ? by(a) - by(b) || name(a, b) : name(a, b));
  }
  function csv() {
    const cols = ["g_ea_lib_vx", "ville_etab", "dep", "region_etab_aff", "fili", "fil_lib_voe_acc", "detail_forma", "capa_fin", "taux_acces_ens", "lien_form_psup"];
    const cell = v => `"${String(v ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    return "﻿" + [cols.join(";"), ...E.LIC.map(d => cols.map(c => cell(d[c])).join(";"))].join("\r\n");
  }

  /* ---------- Studying abroad (dates checked 10/12/2026; date:null = no confirmed date) ---------- */
  const ALL = ["com", "ing", "sante", "droit"];
  const COUNTRIES = { uk: "United Kingdom", nl: "Netherlands", be: "Belgium", ch: "Switzerland", qc: "Quebec" };
  const ABROAD = [
    { key: "uk-ucas", c: "uk", fr: false, d: ALL, date: "2027-01-13", title: "UCAS: most courses", info: "Submit before 18:00 UK time. French applicants usually pay international fees: check the price on the course page. Also plan for a student visa.", url: "https://www.ucas.com/advisers/help-and-training/toolkits/2027-cycle-toolkit" },
    { key: "uk-oxbridge", c: "uk", fr: false, d: ["com", "ing", "sante", "droit"], date: "2026-10-15", title: "Oxford, Cambridge, medicine, dentistry, veterinary science", info: "The deadline for 2027 entry has already passed.", url: "https://imperial.ac.uk/study/apply/undergraduate/process/deadlines/" },
    { key: "nl-fixus", c: "nl", fr: false, d: ALL, date: "2027-01-15", title: "Studielink: courses with limited places (numerus fixus)", info: "At most 2 courses of this type. 2027-28 fees for an EU student: €2,771 per year.", url: "https://vu.nl/en/education/more-about/how-do-i-apply-for-a-degree-programme-that-uses-a-selection-procedure-numerus-fixus" },
    { key: "nl-other", c: "nl", fr: false, d: ALL, date: "2027-05-01", title: "Studielink: other bachelor's degrees (often)", info: "The date depends on the university and the course. EU fees 2027-28: €2,771 per year.", url: "https://www.rug.nl/education/application-enrolment-tuition-fees/admission/procedures/application-informatie/application-deadlines/bachelor-application-deadlines" },
    { key: "ch-unil", c: "ch", fr: true, d: ["com", "droit"], date: "2027-04-30", title: "University of Lausanne (UNIL, including HEC Lausanne)", info: "Bachelor's degrees. CHF 580 per semester. Grade requirements for your bac: to be verified.", url: "https://www.unil.ch/unil/fr/home/menuinst/etudier/bachelors/management.html" },
    { key: "ch-epfl", c: "ch", fr: true, d: ["ing"], date: null, title: "EPFL", info: "Deadline, requirements and number of places for 2027: to be verified.", url: "https://www.epfl.ch/education/admission/" },
    { key: "qc-udem", c: "qc", fr: true, d: ALL, date: "2027-02-01", title: "Université de Montréal: bachelor's degrees (baccalauréats)", info: "Preferential fees for French students, two to three times cheaper than for other international students. Other universities set their own dates.", url: "https://admission.umontreal.ca/admission/vous-etes/etudiant-international/france/" },
    { key: "be-open", c: "be", fr: true, d: ALL, date: null, title: "Wallonia-Brussels Federation: courses without quotas", info: "Each institution sets its own date, sometimes well before 30 September. Apply early for recognition (equivalence) of your diploma too. Cost: to be verified.", url: "https://www.bruxelles-j.be/etudier-se-former/enseignement-superieur/inscription-dans-lenseignement-superieur/" },
    { key: "be-health", c: "be", fr: true, d: ["sante"], date: null, title: "Health: courses with a non-resident quota", info: "Medicine and dentistry: entrance exam, 15% non-residents. Physiotherapy, speech therapy, veterinary science: access also limited. 2027 dates: to be verified.", url: "https://www.enseignement.be/parcours-dapprentissage/enseignement-superieur/inscription/conditions-dacces-specifiques" }
  ];
  function abroadList({ countries = Object.keys(COUNTRIES), domain = "", frenchOnly = false, today = new Date() } = {}) {
    const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const days = x => x.date ? Math.round((Date.parse(x.date) - t) / 864e5) : null;
    // Upcoming by date, then dates to be verified, then past dates.
    const key = x => { const n = days(x); return n === null ? 1e5 : n < 0 ? 2e5 : n; };
    return ABROAD.filter(x => countries.includes(x.c) && (!domain || x.d.includes(domain)) && (!frenchOnly || x.fr))
      .sort((a, b) => key(a) - key(b))
      .map(x => {
        const n = days(x);
        const tag = n === null ? { kind: "tbv", text: TBV } : n < 0 ? { kind: "past", text: "Passed" }
          : { kind: n <= 45 ? "soon" : "ok", text: n ? `${n} days left` : "Today" };
        return { when: x.date ? x.date.split("-").reverse().join("/") : TBV, country: COUNTRIES[x.c], title: x.title, info: x.info, url: x.url, tag };
      });
  }

  /* ---------- Schools and GEI-UNIV criteria (official 2026 notice) ---------- */
  const GEI = {
    "École polytechnique": "Bac obtained less than 3 years ago, licence completed in 3 years, age limit, physical fitness. School-specific written exams.",
    "École des Ponts": "Under 22, 'Bien' honours every year.",
    "MINES Paris": "'Bien' or 'Très bien' honours every year.",
    "ISAE-SUPAERO": "At least 'Assez bien' honours every year.",
    "Télécom Paris": "'Assez bien' honours in the final year. Mechanics licence not accepted.",
    "ENSAE Paris": "'Assez bien' honours every year, and an average of at least 14 in at least one year.",
    "ENSTA Paris": "Bac obtained less than 3 years ago, licence completed in 3 years, age limit, physical fitness. School-specific written exams.",
    "MINES Saint-Étienne": "'Bien' honours, or top third of the year group.",
    "MINES Nancy": "At least 'Bien' honours every year.",
    "IMT Atlantique": "At least 'Assez bien' honours.",
    "ESPCI Paris": "'Bien' honours, physics or chemistry profile.",
    "Chimie ParisTech": "'Bien' honours, strongly chemistry-based profile.",
    "SupOptique": "At least 'Assez bien' honours every year.",
    "Arts et Métiers": "Licence completed in 3 years. At most 2 applications.",
    "ESTP": "Licence completed in 3 years. At most 2 applications."
  };
  const SCHOOLS = { com: ["HEC Paris", "ESSEC", "ESCP", "EDHEC", "emlyon"], ing: Object.keys(GEI) };

  /* ---------- Routes ---------- */
  const NOW = () => ({ id: "now", stage: "Today", title: "Terminale (final year of lycée)", duration: null, prerequisites: "Bac in progress", mechanism: "Apply through Parcoursup (the national higher-education admissions platform).", source: null, verified: true });
  const DREAM = (school, prerequisites, mechanism, source, verified) => ({ id: "dream", stage: "Goal", title: school, duration: null, prerequisites, mechanism, source, verified });
  const node = (id, stage, title, duration, prerequisites, mechanism, source = null, verified = true) =>
    ({ id, stage, title, duration, prerequisites, mechanism, source, verified });
  const route = (key, label, kind, summary, nodes, endsAtDream) => ({ key, label, kind, summary, nodes, endsAtDream });
  const unil = () => ABROAD.find(x => x.key === "ch-unil");
  const epfl = () => ABROAD.find(x => x.key === "ch-epfl");

  function routes(domain, school) {
    if (domain === "ing") {
      const crit = GEI[school];
      return [
        route("prepa-sci", "Prépa scientifique then concours", "primary",
          `Two years of prépa scientifique (preparatory classes for engineering-school entrance exams), then the concours that lead to ${school}.`, [
            NOW(),
            node("prepa-sci-1", "Bac+1 and bac+2", "Prépa scientifique (MPSI, PCSI, MP2I, PTSI or BCPST)", "2 years", "Track chosen according to your Terminale specialities.", "Admission through Parcoursup.", OPEN_DATA),
            node("prepa-sci-2", "End of bac+2", "Concours (competitive entrance exams)", null, "Completed second year of prépa.", `You sit the concours leading to ${school} and other schools.`),
            DREAM(school, "Ranking in the concours.", "Admission through the concours.", null, true)
          ], true),
        route("postbac-eng", "Post-bac engineering school then a bridge", "alternative",
          `Enter an engineering school straight after the bac, then look for a passerelle (bridge) towards ${school}.`, [
            NOW(),
            node("postbac-eng-1", "Terminale", "Post-bac engineering school via Parcoursup", null, "Often through a common entrance exam (Geipi Polytech, Puissance Alpha, Avenir, Advance).", "Admission through Parcoursup. Some common entrance exams charge registration fees.", OPEN_DATA),
            node("postbac-eng-2", "Bac+1 to bac+5", "Engineering degree (diplôme d'ingénieur)", null, "Pass each year.", "You obtain the degree of the school you entered."),
            node("postbac-eng-3", "Passerelle", `Bridge towards ${school}`, null, TBV, `Look into ${school}'s admissions sur titre (entry based on qualifications) or double degrees. ${TBV}.`, null, false),
            DREAM(school, TBV, "Passerelle or double degree, if offered.", null, false)
          ], true),
        route("licence-gei", "University licence then GEI-UNIV", "alternative",
          `A university licence (three-year bachelor's degree) in a science subject, then the GEI-UNIV competition for university students.`, [
            NOW(),
            node("licence-gei-1", "L1 and L2", "Licence in maths, physics, computer science or engineering science (SPI)", "2 years", "Aim for honours from L1: several schools look at every year.", "Admission through Parcoursup.", OPEN_DATA),
            node("licence-gei-2", "L3", "GEI-UNIV application", "1 year", crit ? `${school}: ${crit}` : TBV, "GEI-UNIV: shared admission process for licence students applying to engineering schools.", GEI_NOTICE, !!crit),
            node("licence-gei-3", "End of L3", "Written and oral exams", null, "Licence in progress.", "Maths-physics and specialist multiple-choice tests, then oral exams (except schools with their own exams).", GEI_NOTICE),
            DREAM(school, crit || TBV, "Admission through GEI-UNIV.", GEI_NOTICE, !!crit)
          ], true),
        route("fallback-other-school", "Best school obtained via the same concours", "fallback",
          "Join the best school you obtain through the concours, or repeat the second year of prépa (5/2).", [
            NOW(),
            node("fallback-other-school-1", "Bac+1 and bac+2", "Prépa scientifique", "2 years", "Track chosen according to your specialities.", "Admission through Parcoursup.", OPEN_DATA),
            node("fallback-other-school-2", "End of bac+2", "Best school obtained, or repeat second year (5/2)", null, "Concours results.", "The '5/2' is a second attempt at the second year of prépa and the concours.")
          ], false),
        route("fallback-master", "University master's degree", "fallback",
          "Another GEI-UNIV school, or a master's degree at university after the licence.", [
            NOW(),
            node("fallback-master-1", "L1 to L3", "Licence in a science subject", "3 years", "Pass each year.", "Admission through Parcoursup.", OPEN_DATA),
            node("fallback-master-2", "After L3", "Another GEI-UNIV school or a university master's degree", null, TBV, "Apply to master's programmes or to other GEI-UNIV schools.", GEI_NOTICE, false)
          ], false),
        route("intl-epfl", "EPFL (Switzerland)", "international",
          "Bachelor's study at EPFL. Deadline, requirements and number of places for 2027 are to be verified.", [
            NOW(),
            node("intl-epfl-1", "After the bac", "EPFL", null, TBV, epfl().info, { label: "EPFL admissions", url: epfl().url }, false)
          ], false)
      ];
    }
    const hec = school === "HEC Paris";
    return [
      route("prepa-ecg", "Prépa ECG then concours", "primary",
        `Two years of prépa ECG (two-year preparatory class for business-school entrance exams), then the concours for ${school}.`, [
          NOW(),
          node("prepa-ecg-1", "Bac+1 and bac+2", "Prépa ECG", "2 years", "Take the maths option that matches your real level.", "Admission through Parcoursup.", OPEN_DATA),
          node("prepa-ecg-2", "End of bac+2", "Concours (competitive entrance exams)", null, "Completed second year of prépa.", `You sit ${school} and other schools at the same time.`),
          DREAM(school, "Ranking in the concours.", "Admission through the concours.", null, true)
        ], true),
      route("licence-ast", "University licence then admission sur titre", "alternative",
        `A licence (three-year university bachelor's degree) in economics or management, then admission sur titre (entry based on qualifications) at bac+3.`, [
          NOW(),
          node("licence-ast-1", "L1", "Licence in economics or management", "1 year", "Aim for the top of the year group from the first semester.", "Admission through Parcoursup.", OPEN_DATA),
          node("licence-ast-2", "End of L1", "Checkpoint", null, "Not near the top of the year group? Widen your target schools straight away.", "Self-assessment on your L1 results."),
          node("licence-ast-3", "L2", "Build your application", "1 year", "English, the aptitude test required by the school, a first internship.", "Preparation for admission sur titre."),
          node("licence-ast-4", "L3", "Admission sur titre application", "1 year",
            hec ? "Requires a bac+3 (180 ECTS credits); entry into M1 (first year of master's)." : `Admission sur titre after a bac+3. Exact conditions: ${TBV} on the school's website.`,
            "Application to the school's admission sur titre.", null, hec),
          DREAM(school, hec ? "Bac+3 (180 ECTS)." : TBV, "Admission sur titre.", null, hec)
        ], true),
      route("fallback-other-school", "Best school obtained via the same concours", "fallback",
        `Not ${school}? Join the best school you obtain, or repeat the second year of prépa (cube).`, [
          NOW(),
          node("fallback-other-school-1", "Bac+1 and bac+2", "Prépa ECG", "2 years", "Take the maths option that matches your real level.", "Admission through Parcoursup.", OPEN_DATA),
          node("fallback-other-school-2", "End of bac+2", "Best school obtained, or repeat second year (cube)", null, "Concours results.", "The 'cube' is a second attempt at the second year of prépa and the concours.")
        ], false),
      route("fallback-master", "University master's degree", "fallback",
        "Other schools through admission sur titre, or a master's degree at university.", [
          NOW(),
          node("fallback-master-1", "L1 to L3", "Licence in economics or management", "3 years", "Pass each year.", "Admission through Parcoursup.", OPEN_DATA),
          node("fallback-master-2", "After L3", "Other schools via admission sur titre, or a university master's degree", null, TBV, "Apply to master's programmes or other schools' admissions sur titre.", null, false)
        ], false),
      route("intl-unil", "HEC Lausanne bachelor's at UNIL (Switzerland)", "international",
        "Bachelor's degree at the University of Lausanne (UNIL), including HEC Lausanne. Dates checked 10/12/2026.", [
          NOW(),
          node("intl-unil-1", "After the bac", unil().title, null, "Grade requirements for your bac: to be verified.", `${unil().info} Deadline 30/04/2027 (checked 10/12/2026).`, { label: "UNIL bachelor's admissions", url: unil().url }, true)
        ], false)
    ];
  }

  function reroute(list, unavailableKeys = []) {
    const off = new Set(unavailableKeys || []);
    const avail = (list || []).filter(r => !off.has(r.key));
    const pick = avail.find(r => r.endsAtDream) || avail.find(r => r.kind === "fallback") || null;
    if (!pick) return { route: null, steps: ["No route remains. Reset the simulation or broaden your goal."] };
    const steps = [];
    const gone = (list || []).filter(r => off.has(r.key)).map(r => r.label);
    if (gone.length) steps.push(`Marked unavailable (simulated): ${gone.join(", ")}.`);
    steps.push(pick.endsAtDream ? `Alternative still reaching your goal: ${pick.label}.` : `No route to your goal remains. Fallback: ${pick.label}.`);
    pick.nodes.filter(n => n.id !== "now").forEach(n => {
      steps.push(`${n.stage}: ${n.title}${n.duration ? ` (${n.duration})` : ""}. ${n.prerequisites}`);
    });
    if (pick.nodes.some(n => !n.verified)) steps.push(`Some conditions on this route are not documented in our sources: ${TBV}.`);
    return { route: pick, steps };
  }

  /* ---------- Tiers (simple rule, never a probability) ---------- */
  // Share of admitted students below your level (+ half of your band), from 0 to 1.
  function position(d, avg) {
    if (avg == null || !Number.isFinite(avg)) return null;
    const b = [d.pct_sansmention, d.pct_ab, d.pct_b, d.pct_tb, d.pct_tbf].map(x => x || 0);
    const total = b.reduce((a, x) => a + x, 0);
    if (!total) return null;
    const i = avg < 12 ? 0 : avg < 14 ? 1 : avg < 16 ? 2 : avg < 18 ? 3 : 4;
    return (b.slice(0, i).reduce((a, x) => a + x, 0) + b[i] / 2) / total;
  }
  function level(d, avg) {
    const p = position(d, avg), t = d.taux_acces_ens;
    if (d.fili === "Licence" && t >= 90) return "S";
    if (p === null) return "A";
    if ((p >= .6 && t >= 40) || (p >= .35 && t >= 85)) return "S";
    if (p >= .3 && t >= 15) return "C";
    return "A";
  }
  // 3 ambitious, 4 aligned, 3 lower-risk; strongest programmes first.
  function portfolio(list, avg) {
    const by = { A: [], C: [], S: [] };
    list.slice().sort((a, b) => strength(b) - strength(a)).forEach(d => by[level(d, avg)].push(d));
    const out = [], used = new Set();
    for (const [lv, n] of [["A", 3], ["C", 4], ["S", 3]]) {
      let k = 0;
      for (const d of by[lv]) {
        const key = d.g_ea_lib_vx + d.ville_etab;
        if (used.has(key)) continue;
        used.add(key); out.push([d, lv]);
        if (++k === n) break;
      }
    }
    return out;
  }
  const TIERS = {
    ambitious: { label: "Ambitious", desc: "Most admitted students had stronger bac honours than your average suggests, or the access rate is low." },
    aligned: { label: "Profile-aligned", desc: "Your average sits within the range of recently admitted students." },
    "lower-risk": { label: "Lower-risk", desc: "Your average sits above most admitted students and the access rate is high." },
    "last-resort": { label: "Last resort", desc: "Non-selective licence with an access rate of 90% or more. Applicants from the local académie (education region) have priority." }
  };
  const TIER_OF = { A: "ambitious", C: "aligned", S: "lower-risk" };

  function pathOf(routeKey) {
    if (/^(prepa-|fallback-other-school)/.test(routeKey || "")) return "prepa";
    if (routeKey === "postbac-eng") return "ecole";
    return "fac";
  }
  function pools(domain, places, maths) {
    const pool = E.DATA.filter(d => inPlaces(d, places) && d.taux_acces_ens != null);
    const lab = d => String(d.fil_lib_voe_acc || "");
    const lic = pool.filter(d => d.fili === "Licence" && (domain === "com"
      ? /[eé]conomie|gestion/i.test(lab(d)) && !/^Administration/.test(lab(d))
      : /^(Mathématiques(?! et informatique appliquées)|Informatique|Physique|Sciences pour l'ing)/.test(lab(d))));
    const prepas = pool.filter(d => d.fili === "CPGE" && (domain === "com"
      ? /^ECG/.test(lab(d)) && ((maths ?? 0) >= 14 || lab(d).includes("appliquées"))
      : /^(MPSI|PCSI|MP2I|PTSI|BCPST)/.test(lab(d))));
    const ecoles = pool.filter(d => d.fil_lib_voe_acc === "Formation d'ingénieur Bac + 5");
    return { pool, lic, prepas, ecoles };
  }
  function reasons(d, tier, avg, places) {
    const out = [];
    if (tier === "last-resort") out.push("Non-selective licence (access rate of 90% or more)");
    out.push(d.taux_acces_ens == null ? "Access rate not published" : `Access rate ${d.taux_acces_ens}% in 2025`);
    const p = position(d, avg);
    if (p === null) out.push(avg == null ? "Add your average to compare with admitted students" : "Bac honours of admitted students not published");
    else if (p >= .6) out.push("Your average sits above most admitted students' bac honours band");
    else if (p >= .3) out.push("Your average sits within the admitted students' bac honours range");
    else out.push(`${Math.round(strength(d))}% of admitted students had a 'Bien' honours or better`);
    if ((places || []).some(k => E.PLACES.has(k)) && inPlaces(d, places)) out.push("Matches your chosen location");
    return out.slice(0, 3);
  }
  function toChoice(d, tier, avg, places) {
    const g = d.g_olocalisation_des_formations;
    return {
      id: String(d.cod_aff_form ?? ""), name: d.g_ea_lib_vx, city: d.ville_etab,
      programme: d.fil_lib_voe_acc + (d.detail_forma ? ` (${d.detail_forma})` : ""),
      tier, reasons: reasons(d, tier, avg, places), accessRate: d.taux_acces_ens ?? null,
      url: d.lien_form_psup || null, lat: g ? g.lat : null, lon: g ? g.lon : null
    };
  }
  function strategy({ domain = "com", school = "", routeKey = "", average = null, maths = null, places = [] } = {}) {
    const avg = Number.isFinite(average) ? average : null;
    const path = pathOf(routeKey);
    const { pool, lic, prepas, ecoles } = pools(domain, places, maths);
    const main = path === "prepa" ? prepas : path === "ecole" ? ecoles : lic;
    let picks = path === "fac" ? portfolio(lic, avg)
      : [...portfolio(main, avg).slice(0, 8), ...portfolio(lic, avg).filter(x => x[1] === "S").slice(0, 2)];
    const isLast = d => d.fili === "Licence" && d.taux_acces_ens >= 90;
    let last = picks.find(([d]) => isLast(d));
    if (!last) {
      const used = new Set(picks.map(([d]) => d.cod_aff_form));
      const cand = [...lic, ...pool.filter(d => d.fili === "Licence")].find(d => isLast(d) && !used.has(d.cod_aff_form));
      if (cand) { picks = picks.slice(0, 9); picks.push([cand, "L"]); }
    } else last[1] = "L";
    const choices = picks.slice(0, 10).map(([d, lv]) => toChoice(d, lv === "L" ? "last-resort" : TIER_OF[lv], avg, places));
    const notes = [];
    notes.push(path === "fac"
      ? `Here: ${domain === "com" ? "economics and management" : "science"} licences.`
      : `Here: ${path === "prepa" ? "prépas" : "post-bac engineering schools"}, plus lower-risk licences.`);
    if (path === "ecole") notes.push("Common entrance exams group several schools, and some charge registration fees.");
    if (domain === "com" && path === "prepa" && !((maths ?? 0) >= 14)) notes.push("With a maths grade below 14 (or none entered), only prépa ECG with the applied maths option are listed.");
    if (avg == null) notes.push("Add your average to place each choice in a tier; without it, choices default to ambitious.");
    if (routeKey && routeKey.startsWith("intl-")) notes.push("International routes are applied for outside Parcoursup; these French choices keep a safety net.");
    if (!choices.length) notes.push("No programme found in these locations. Add locations or clear them to search all of France.");
    else if (!choices.some(c => c.tier === "lower-risk" || c.tier === "last-resort")) notes.push("No lower-risk choice here. Add locations before confirming.");
    notes.push("Up to 10 wishes, unranked. Some programmes are grouped into multiple wishes: check the count on Parcoursup.");
    notes.push("These tiers compare your average with admitted students' bac honours. They are not a probability of admission.");
    return { choices, notes };
  }
  // Hidden gems: strong intake and open access (optional explorer helper from the original).
  function gems({ domain = "com", routeKey = "", average = null, maths = null, places = [] } = {}) {
    const path = pathOf(routeKey), { lic, prepas, ecoles } = pools(domain, places, maths);
    const main = path === "prepa" ? prepas : path === "ecole" ? ecoles : lic;
    return main.filter(d => strength(d) >= 50 && d.taux_acces_ens >= 50).sort((a, b) => strength(b) - strength(a)).slice(0, 6)
      .map(d => toChoice(d, TIER_OF[level(d, average)], average, places));
  }

  /* ---------- Safety net ---------- */
  function safetyNet({ domain = "com", school = "", average = null } = {}) {
    const ing = domain === "ing";
    const it = (title, detail, url = null, verified = true) => ({ title, detail, url, verified });
    const others = SCHOOLS[ing ? "ing" : "com"].filter(s => s !== school);
    const intl = ABROAD.filter(x => x.d.includes(ing ? "ing" : "com") && x.fr)
      .map(x => it(`${x.title} (${COUNTRIES[x.c]})`, `${x.info} Deadline: ${x.date ? x.date.split("-").reverse().join("/") : TBV}. Checked 10/12/2026.`, x.url, x.date !== null));
    return {
      title: `Safety net for ${school || "your goal"}`,
      intro: "If your dream school does not work out, these documented options keep your project alive. Nothing here is a probability of admission.",
      sections: [
        { title: "Other schools", items: [it(ing ? "Best school obtained via the same concours" : "Best school obtained via the same concours", `Other schools reachable the same way: ${others.join(", ")}.`)] },
        { title: "University degrees", items: [
          it(ing ? "Licence in maths, physics, computer science or engineering science" : "Licence in economics or management", "Three-year university bachelor's degree, then a master's degree.", OPEN_DATA.url),
          it("Non-selective licence as a last resort", "Licences with an access rate of 90% or more. Applicants from the local académie have priority.", OPEN_DATA.url)
        ] },
        { title: "Parallel admissions", items: ing
          ? [it("GEI-UNIV", GEI[school] ? `${school}: ${GEI[school]}` : `Criteria: ${TBV}.`, GEI_NOTICE.url, !!GEI[school])]
          : [it("Admission sur titre (entry based on qualifications)", school === "HEC Paris" ? "Requires a bac+3 (180 ECTS); entry into M1." : `After a bac+3. Exact conditions: ${TBV}.`, null, school === "HEC Paris")] },
        { title: "Alternative prépa routes", items: [it(ing ? "Repeat the second year (5/2)" : "Repeat the second year (cube)", "A second attempt at the second year of prépa and the concours.")] },
        { title: "International", items: intl },
        { title: "Reorientation", items: [it("Change course after L1", `Possible conditions and dates: ${TBV}.`, null, false)] }
      ]
    };
  }

  /* ---------- School report parsing (deterministic, no AI) ---------- */
  const SYNTHETIC_REPORT = [
    "SYNTHETIC EXAMPLE: not a real student's report",
    "Terminale générale, 2026-27, first term",
    "Mathematics: 15.5",
    "Economics & Social Sciences (SES): 14",
    "History-Geography: 13.5",
    "Philosophy: 13",
    "English: 16",
    "Spanish: 14.5",
    "Physics-Chemistry: 13.5",
    "Sport: 15"
  ].join("\n");
  function analyseReport(text) {
    const subjects = [];
    const re = /^\s*([^\d:=\n][^:=\n]*?)\s*[:=]\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:\/\s*20)?\s*$/;
    String(text ?? "").split(/\r?\n/).forEach(line => {
      const m = line.match(re);
      if (!m) return;
      const grade = parseFloat(m[2].replace(",", "."));
      if (!(grade >= 0 && grade <= 20)) return;
      subjects.push({ subject: m[1].trim(), grade });
    });
    const average = subjects.length ? Math.round(subjects.reduce((a, s) => a + s.grade, 0) / subjects.length * 100) / 100 : null;
    const m = subjects.find(s => /^math/i.test(norm(s.subject)));
    return { subjects, average, maths: m ? m.grade : null, method: "Deterministic text parsing (no AI)" };
  }

  const SOURCE_NOTE = "Source: Parcoursup open data, 2025 session (French Ministry of Higher Education, Licence Ouverte / Open Licence). The ambitious / profile-aligned / lower-risk tiers compare your average with the bac honours of admitted students. GEI-UNIV criteria come from the 2026 notice (https://www.geiuniv.com/wp-content/uploads/2026/02/Notice-GEI-UNIV-2026-V4.pdf) and may change. This is not a probability of admission: programmes also look at teachers' comments, your specialities and your cover letter. In non-selective licences, applicants from the local académie have priority. Parcours+ is independent and not affiliated with Parcoursup or the French government.";

  Object.assign(E, {
    API, QUERY, SNAPSHOT, load, useData, inPlaces, distance, matches, csv, ABROAD, COUNTRIES, abroadList,
    GEI, SCHOOLS, routes, reroute, position, level, portfolio, TIERS, strategy, gems, safetyNet,
    SYNTHETIC_REPORT, analyseReport, SOURCE_NOTE
  });
  PP.engine = E;
})(typeof window !== "undefined" ? window : globalThis);
