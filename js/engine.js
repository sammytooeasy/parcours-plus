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
  const TBV = "À vérifier";
  const GEI_NOTICE = { label: "Notice officielle GEI-UNIV 2026", url: "https://www.geiuniv.com/wp-content/uploads/2026/02/Notice-GEI-UNIV-2026-V4.pdf" };
  const OPEN_DATA = { label: "Open data Parcoursup, session 2025", url: "https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-parcoursup/" };

  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const city = d => String(d.ville_etab ?? "").replace(/\s+\d+(er|e|ème)\s+Arrondissement/i, "").trim();
  // Published bands are rounded and can sum to 101%; cap so we never display more than 100%.
  const strength = d => Math.min(100, (d.pct_b || 0) + (d.pct_tb || 0) + (d.pct_tbf || 0));

  const E = {
    ready: false, SOURCE: null, DATA: [], LIC: [], PLACES: new Map(), CITIES: new Map(),
    DOMAINS: { com: "École de commerce", ing: "École d'ingénieurs" }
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
  const COUNTRIES = { uk: "Royaume-Uni", nl: "Pays-Bas", be: "Belgique", ch: "Suisse", qc: "Québec" };
  const ABROAD = [
    { key: "uk-ucas", c: "uk", fr: false, d: ALL, date: "2027-01-13", title: "UCAS : la plupart des cursus", info: "À envoyer avant 18 h, heure britannique. Pour un Français, tarif international en général : vérifie le prix sur la page du cursus. Prévois aussi le visa étudiant.", url: "https://www.ucas.com/advisers/help-and-training/toolkits/2027-cycle-toolkit" },
    { key: "uk-oxbridge", c: "uk", fr: false, d: ["com", "ing", "sante", "droit"], date: "2026-10-15", title: "Oxford, Cambridge, médecine, dentaire, vétérinaire", info: "Échéance de la rentrée 2027 déjà passée.", url: "https://imperial.ac.uk/study/apply/undergraduate/process/deadlines/" },
    { key: "nl-fixus", c: "nl", fr: false, d: ALL, date: "2027-01-15", title: "Studielink : cursus à places limitées (numerus fixus)", info: "2 cursus de ce type au maximum. Droits 2027-28 pour un étudiant de l'UE : 2 771 € par an.", url: "https://vu.nl/en/education/more-about/how-do-i-apply-for-a-degree-programme-that-uses-a-selection-procedure-numerus-fixus" },
    { key: "nl-other", c: "nl", fr: false, d: ALL, date: "2027-05-01", title: "Studielink : autres bachelors (souvent)", info: "La date dépend de l'université et du cursus. Droits UE 2027-28 : 2 771 € par an.", url: "https://www.rug.nl/education/application-enrolment-tuition-fees/admission/procedures/application-informatie/application-deadlines/bachelor-application-deadlines" },
    { key: "ch-unil", c: "ch", fr: true, d: ["com", "droit"], date: "2027-04-30", title: "Université de Lausanne (dont HEC Lausanne)", info: "Bachelors. CHF 580 par semestre. Conditions de notes à vérifier selon ton bac.", url: "https://www.unil.ch/unil/fr/home/menuinst/etudier/bachelors/management.html" },
    { key: "ch-epfl", c: "ch", fr: true, d: ["ing"], date: null, title: "EPFL", info: "Date limite, conditions et nombre de places pour 2027 à vérifier.", url: "https://www.epfl.ch/education/admission/" },
    { key: "qc-udem", c: "qc", fr: true, d: ALL, date: "2027-02-01", title: "Université de Montréal : baccalauréats", info: "Tarif préférentiel pour les Français, deux à trois fois moins cher que pour les autres étudiants étrangers. Les autres universités ont leurs propres dates.", url: "https://admission.umontreal.ca/admission/vous-etes/etudiant-international/france/" },
    { key: "be-open", c: "be", fr: true, d: ALL, date: null, title: "Fédération Wallonie-Bruxelles : cursus sans quota", info: "Chaque établissement fixe sa date, parfois bien avant le 30 septembre. Demande aussi l'équivalence de ton diplôme tôt. Coût à vérifier.", url: "https://www.bruxelles-j.be/etudier-se-former/enseignement-superieur/inscription-dans-lenseignement-superieur/" },
    { key: "be-health", c: "be", fr: true, d: ["sante"], date: null, title: "Santé : filières avec quota de non-résidents", info: "Médecine et dentaire : concours, 15 % de non-résidents. Kiné, logopédie, vétérinaire : accès limité aussi. Dates 2027 à vérifier.", url: "https://www.enseignement.be/parcours-dapprentissage/enseignement-superieur/inscription/conditions-dacces-specifiques" }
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
        const tag = n === null ? { kind: "tbv", text: TBV } : n < 0 ? { kind: "past", text: "Passé" }
          : { kind: n <= 45 ? "soon" : "ok", text: n ? `J-${n}` : "Aujourd'hui" };
        return { when: x.date ? x.date.split("-").reverse().join("/") : TBV, country: COUNTRIES[x.c], title: x.title, info: x.info, url: x.url, tag };
      });
  }

  /* ---------- Schools and GEI-UNIV criteria (official 2026 notice) ---------- */
  const GEI = {
    "École polytechnique": "Bac de moins de 3 ans, licence en 3 ans, limite d'âge, aptitude physique. Épreuves écrites propres.",
    "École des Ponts": "Moins de 22 ans, mention Bien chaque année.",
    "MINES Paris": "Mention Bien ou Très bien chaque année.",
    "ISAE-SUPAERO": "Mention Assez bien au minimum chaque année.",
    "Télécom Paris": "Mention Assez bien en dernière année. Licence de mécanique refusée.",
    "ENSAE Paris": "Mention Assez bien chaque année, et 14 de moyenne au moins une année.",
    "ENSTA Paris": "Bac de moins de 3 ans, licence en 3 ans, limite d'âge, aptitude physique. Épreuves écrites propres.",
    "MINES Saint-Étienne": "Mention Bien, ou premier tiers de la promo.",
    "MINES Nancy": "Mention Bien au minimum chaque année.",
    "IMT Atlantique": "Mention Assez bien au minimum.",
    "ESPCI Paris": "Mention Bien, profil physique ou chimie.",
    "Chimie ParisTech": "Mention Bien, profil à forte composante chimie.",
    "SupOptique": "Mention Assez bien au minimum chaque année.",
    "Arts et Métiers": "Licence en 3 ans. 2 candidatures maximum.",
    "ESTP": "Licence en 3 ans. 2 candidatures maximum."
  };
  const SCHOOLS = { com: ["HEC Paris", "ESSEC", "ESCP", "EDHEC", "emlyon"], ing: Object.keys(GEI) };

  /* ---------- Routes ---------- */
  const NOW = () => ({ id: "now", stage: "Aujourd'hui", title: "Terminale", duration: null, prerequisites: "Bac en cours", mechanism: "Tu postules sur Parcoursup.", source: null, verified: true });
  const DREAM = (school, prerequisites, mechanism, source, verified) => ({ id: "dream", stage: "Objectif", title: school, duration: null, prerequisites, mechanism, source, verified });
  const node = (id, stage, title, duration, prerequisites, mechanism, source = null, verified = true) =>
    ({ id, stage, title, duration, prerequisites, mechanism, source, verified });
  const route = (key, label, kind, summary, nodes, endsAtDream) => ({ key, label, kind, summary, nodes, endsAtDream });
  const unil = () => ABROAD.find(x => x.key === "ch-unil");
  const epfl = () => ABROAD.find(x => x.key === "ch-epfl");

  function routes(domain, school) {
    if (domain === "ing") {
      const crit = GEI[school];
      return [
        route("prepa-sci", "Prépa scientifique puis concours", "primary",
          `Deux ans de prépa scientifique, puis les concours qui mènent à ${school}.`, [
            NOW(),
            node("prepa-sci-1", "Bac+1 et bac+2", "Prépa scientifique (MPSI, PCSI, MP2I, PTSI ou BCPST)", "2 ans", "Filière choisie selon tes spécialités de Terminale.", "Admission sur Parcoursup.", OPEN_DATA),
            node("prepa-sci-2", "Fin de bac+2", "Concours", null, "Deuxième année de prépa terminée.", `Tu passes les concours qui mènent à ${school} et à d'autres écoles.`),
            DREAM(school, "Classement aux concours.", "Admission par les concours.", null, true)
          ], true),
        route("postbac-eng", "École post-bac puis passerelle", "alternative",
          `Intégrer une école d'ingénieurs dès le bac, puis chercher une passerelle vers ${school}.`, [
            NOW(),
            node("postbac-eng-1", "Terminale", "École d'ingénieurs post-bac via Parcoursup", null, "Souvent via un concours commun (Geipi Polytech, Puissance Alpha, Avenir, Advance).", "Admission sur Parcoursup. Certains concours communs ont des frais d'inscription.", OPEN_DATA),
            node("postbac-eng-2", "Bac+1 à bac+5", "Diplôme d'ingénieur", null, "Valider chaque année.", "Tu obtiens le diplôme de l'école intégrée."),
            node("postbac-eng-3", "Passerelle", `Passerelle vers ${school}`, null, TBV, `Renseigne-toi sur les admissions sur titre ou les doubles diplômes de ${school}. ${TBV}.`, null, false),
            DREAM(school, TBV, "Passerelle ou double diplôme, si proposé.", null, false)
          ], true),
        route("licence-gei", "Licence à la fac puis GEI-UNIV", "alternative",
          `Une licence scientifique à l'université, puis le concours GEI-UNIV réservé aux étudiants de licence.`, [
            NOW(),
            node("licence-gei-1", "L1 et L2", "Licence de maths, physique, informatique ou sciences pour l'ingénieur (SPI)", "2 ans", "Vise une mention dès la L1 : plusieurs écoles regardent chaque année.", "Admission sur Parcoursup.", OPEN_DATA),
            node("licence-gei-2", "L3", "Candidature GEI-UNIV", "1 an", crit ? `${school} : ${crit}` : TBV, "GEI-UNIV : procédure commune d'admission des étudiants de licence en écoles d'ingénieurs.", GEI_NOTICE, !!crit),
            node("licence-gei-3", "Fin de L3", "Écrits et oraux", null, "Licence en cours.", "QCM de maths-physique et de spécialité, puis oraux (sauf écoles à épreuves propres).", GEI_NOTICE),
            DREAM(school, crit || TBV, "Admission par GEI-UNIV.", GEI_NOTICE, !!crit)
          ], true),
        route("fallback-other-school", "Meilleure école obtenue aux mêmes concours", "fallback",
          "Intégrer la meilleure école obtenue aux concours, ou refaire la deuxième année de prépa (5/2).", [
            NOW(),
            node("fallback-other-school-1", "Bac+1 et bac+2", "Prépa scientifique", "2 ans", "Filière choisie selon tes spécialités.", "Admission sur Parcoursup.", OPEN_DATA),
            node("fallback-other-school-2", "Fin de bac+2", "Meilleure école obtenue, ou 5/2", null, "Résultats des concours.", "Le « 5/2 » : refaire la deuxième année de prépa et repasser les concours.")
          ], false),
        route("fallback-master", "Master à l'université", "fallback",
          "Une autre école GEI-UNIV, ou un master à l'université après la licence.", [
            NOW(),
            node("fallback-master-1", "L1 à L3", "Licence scientifique", "3 ans", "Valider chaque année.", "Admission sur Parcoursup.", OPEN_DATA),
            node("fallback-master-2", "Après la L3", "Autre école GEI-UNIV ou master à l'université", null, TBV, "Candidatures en master ou dans d'autres écoles GEI-UNIV.", GEI_NOTICE, false)
          ], false),
        route("intl-epfl", "EPFL (Suisse)", "international",
          "Bachelor à l'EPFL. Date limite, conditions et nombre de places pour 2027 à vérifier.", [
            NOW(),
            node("intl-epfl-1", "Après le bac", "EPFL", null, TBV, epfl().info, { label: "Admissions EPFL", url: epfl().url }, false)
          ], false)
      ];
    }
    const hec = school === "HEC Paris";
    return [
      route("prepa-ecg", "Prépa ECG puis concours", "primary",
        `Deux ans de prépa ECG (économique et commerciale), puis les concours de ${school}.`, [
          NOW(),
          node("prepa-ecg-1", "Bac+1 et bac+2", "Prépa ECG", "2 ans", "Choisis l'option de maths qui correspond à ton vrai niveau.", "Admission sur Parcoursup.", OPEN_DATA),
          node("prepa-ecg-2", "Fin de bac+2", "Concours", null, "Deuxième année de prépa terminée.", `Tu passes ${school} et d'autres écoles en même temps.`),
          DREAM(school, "Classement aux concours.", "Admission par les concours.", null, true)
        ], true),
      route("licence-ast", "Licence à la fac puis admission sur titre", "alternative",
        `Une licence d'économie ou de gestion à l'université, puis l'admission sur titre (AST) à bac+3.`, [
          NOW(),
          node("licence-ast-1", "L1", "Licence d'économie ou de gestion", "1 an", "Vise la tête de promo dès le premier semestre.", "Admission sur Parcoursup.", OPEN_DATA),
          node("licence-ast-2", "Fin de L1", "Point d'étape", null, "Pas dans la tête de promo ? Élargis tout de suite tes écoles cibles.", "Bilan sur tes résultats de L1."),
          node("licence-ast-3", "L2", "Construire ton dossier", "1 an", "Anglais, test d'aptitude demandé par l'école, premier stage.", "Préparation de l'admission sur titre."),
          node("licence-ast-4", "L3", "Candidature en admission sur titre", "1 an",
            hec ? "Bac+3 exigé (180 crédits ECTS) ; entrée en M1." : `Admission sur titre après un bac+3. Conditions exactes : ${TBV} sur le site de l'école.`,
            "Candidature à l'admission sur titre de l'école.", null, hec),
          DREAM(school, hec ? "Bac+3 (180 ECTS)." : TBV, "Admission sur titre.", null, hec)
        ], true),
      route("fallback-other-school", "Meilleure école obtenue aux mêmes concours", "fallback",
        `Pas ${school} ? Intègre la meilleure école obtenue, ou refais la deuxième année de prépa (cube).`, [
          NOW(),
          node("fallback-other-school-1", "Bac+1 et bac+2", "Prépa ECG", "2 ans", "Choisis l'option de maths qui correspond à ton vrai niveau.", "Admission sur Parcoursup.", OPEN_DATA),
          node("fallback-other-school-2", "Fin de bac+2", "Meilleure école obtenue, ou cube", null, "Résultats des concours.", "Le « cube » : refaire la deuxième année de prépa et repasser les concours.")
        ], false),
      route("fallback-master", "Master à l'université", "fallback",
        "D'autres écoles en admission sur titre, ou un master à l'université.", [
          NOW(),
          node("fallback-master-1", "L1 à L3", "Licence d'économie ou de gestion", "3 ans", "Valider chaque année.", "Admission sur Parcoursup.", OPEN_DATA),
          node("fallback-master-2", "Après la L3", "Autres écoles en admission sur titre, ou master à l'université", null, TBV, "Candidatures en master ou aux admissions sur titre d'autres écoles.", null, false)
        ], false),
      route("intl-unil", "Bachelor HEC Lausanne à l'UNIL (Suisse)", "international",
        "Bachelor à l'Université de Lausanne (UNIL), dont HEC Lausanne. Dates vérifiées le 10/12/2026.", [
          NOW(),
          node("intl-unil-1", "Après le bac", unil().title, null, "Conditions de notes selon ton bac : à vérifier.", `${unil().info} Date limite 30/04/2027 (vérifiée le 10/12/2026).`, { label: "Admissions bachelor UNIL", url: unil().url }, true)
        ], false)
    ];
  }

  function reroute(list, unavailableKeys = []) {
    const off = new Set(unavailableKeys || []);
    const avail = (list || []).filter(r => !off.has(r.key));
    const pick = avail.find(r => r.endsAtDream) || avail.find(r => r.kind === "fallback") || null;
    if (!pick) return { route: null, steps: ["Plus aucun chemin. Réinitialise la simulation ou élargis ton objectif."] };
    const steps = [];
    const gone = (list || []).filter(r => off.has(r.key)).map(r => r.label);
    if (gone.length) steps.push(`Indisponible (simulation) : ${gone.join(", ")}.`);
    steps.push(pick.endsAtDream ? `Un autre chemin mène toujours à ton objectif : ${pick.label}.` : `Plus de chemin vers ton objectif. Solution de repli : ${pick.label}.`);
    pick.nodes.filter(n => n.id !== "now").forEach(n => {
      steps.push(`${n.stage} : ${n.title}${n.duration ? ` (${n.duration})` : ""}. ${n.prerequisites}`);
    });
    if (pick.nodes.some(n => !n.verified)) steps.push(`Certaines conditions de ce chemin ne sont pas documentées dans nos sources : ${TBV}.`);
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
    ambitious: { label: "Ambitieux", desc: "La plupart des admis avaient une meilleure mention que ce que ta moyenne laisse prévoir, ou le taux d'accès est bas." },
    aligned: { label: "Dans ton profil", desc: "Ta moyenne est dans la fourchette des admis récents." },
    "lower-risk": { label: "Plus sûr", desc: "Ta moyenne est au-dessus de la plupart des admis et le taux d'accès est élevé." },
    "last-resort": { label: "Dernier recours", desc: "Licence non sélective, taux d'accès de 90 % ou plus. Les candidats de l'académie sont prioritaires." }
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
    if (tier === "last-resort") out.push("Licence non sélective (taux d'accès de 90 % ou plus)");
    out.push(d.taux_acces_ens == null ? "Taux d'accès non publié" : `Taux d'accès de ${d.taux_acces_ens} % en 2025`);
    const p = position(d, avg);
    if (p === null) out.push(avg == null ? "Ajoute ta moyenne pour te comparer aux admis" : "Mentions au bac des admis non publiées");
    else if (p >= .6) out.push("Ta moyenne est au-dessus de la plupart des admis");
    else if (p >= .3) out.push("Ta moyenne est dans la fourchette des admis");
    else out.push(`${Math.round(strength(d))} % des admis avaient au moins la mention Bien`);
    if ((places || []).some(k => E.PLACES.has(k)) && inPlaces(d, places)) out.push("Dans le lieu que tu as choisi");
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
      ? `Ici : licences ${domain === "com" ? "d'économie et de gestion" : "scientifiques"}.`
      : `Ici : ${path === "prepa" ? "prépas" : "écoles d'ingénieurs post-bac"}, plus des licences plus sûres.`);
    if (path === "ecole") notes.push("Les concours communs regroupent plusieurs écoles, et certains ont des frais d'inscription.");
    if (domain === "com" && path === "prepa" && !((maths ?? 0) >= 14)) notes.push("Avec moins de 14 en maths (ou sans note), seules les prépas ECG option maths appliquées sont proposées.");
    if (avg == null) notes.push("Ajoute ta moyenne pour classer chaque vœu ; sans elle, ils sont tous « ambitieux ».");
    if (routeKey && routeKey.startsWith("intl-")) notes.push("Les chemins à l'étranger se font hors Parcoursup ; ces vœux en France gardent un filet de sécurité.");
    if (!choices.length) notes.push("Aucune formation trouvée dans ces lieux. Ajoute des lieux ou retire-les pour chercher dans toute la France.");
    else if (!choices.some(c => c.tier === "lower-risk" || c.tier === "last-resort")) notes.push("Aucun vœu plus sûr ici. Ajoute des lieux avant de valider.");
    notes.push("10 vœux maximum, non classés. Certaines formations comptent pour plusieurs vœux : vérifie sur Parcoursup.");
    notes.push("Ces catégories comparent ta moyenne aux mentions des admis. Ce n'est pas une probabilité d'admission.");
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
      .map(x => it(`${x.title} (${COUNTRIES[x.c]})`, `${x.info} Date limite : ${x.date ? x.date.split("-").reverse().join("/") : TBV}. Vérifié le 10/12/2026.`, x.url, x.date !== null));
    return {
      title: `Filet de sécurité pour ${school || "ton objectif"}`,
      intro: "Si ton école de rêve ne marche pas, ces options documentées gardent ton projet en vie. Rien ici n'est une probabilité d'admission.",
      sections: [
        { title: "Autres écoles", items: [it("Meilleure école obtenue aux mêmes concours", `Autres écoles accessibles de la même façon : ${others.join(", ")}.`)] },
        { title: "Diplômes universitaires", items: [
          it(ing ? "Licence de maths, physique, informatique ou SPI" : "Licence d'économie ou de gestion", "Licence en trois ans à l'université, puis un master.", OPEN_DATA.url),
          it("Licence non sélective en dernier recours", "Licences avec un taux d'accès de 90 % ou plus. Les candidats de l'académie sont prioritaires.", OPEN_DATA.url)
        ] },
        { title: "Admissions parallèles", items: ing
          ? [it("GEI-UNIV", GEI[school] ? `${school} : ${GEI[school]}` : `Critères : ${TBV}.`, GEI_NOTICE.url, !!GEI[school])]
          : [it("Admission sur titre (AST)", school === "HEC Paris" ? "Bac+3 exigé (180 ECTS) ; entrée en M1." : `Après un bac+3. Conditions exactes : ${TBV}.`, null, school === "HEC Paris")] },
        { title: "Refaire une année de prépa", items: [it(ing ? "Refaire la deuxième année (5/2)" : "Refaire la deuxième année (cube)", "Une deuxième chance en deuxième année de prépa et aux concours.")] },
        { title: "À l'étranger", items: intl },
        { title: "Réorientation", items: [it("Changer de voie après la L1", `Conditions et dates possibles : ${TBV}.`, null, false)] }
      ]
    };
  }

  /* ---------- School report parsing (deterministic, no AI) ---------- */
  const SYNTHETIC_REPORT = [
    "EXEMPLE FICTIF : ce n'est pas le bulletin d'un vrai élève",
    "Terminale générale, 2026-27, premier trimestre",
    "Mathématiques : 15,5",
    "Sciences économiques et sociales (SES) : 14",
    "Histoire-géographie : 13,5",
    "Philosophie : 13",
    "Anglais : 16",
    "Espagnol : 14,5",
    "Physique-chimie : 13,5",
    "EPS : 15"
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
    return { subjects, average, maths: m ? m.grade : null, method: "Lecture par règles fixes (sans IA)" };
  }

  const SOURCE_NOTE = "Source : open data Parcoursup, session 2025 (ministère de l'Enseignement supérieur, Licence Ouverte). Les catégories ambitieux / dans ton profil / plus sûr comparent ta moyenne aux mentions au bac des admis. Les critères GEI-UNIV viennent de la notice 2026 (https://www.geiuniv.com/wp-content/uploads/2026/02/Notice-GEI-UNIV-2026-V4.pdf) et peuvent changer. Ce n'est pas une probabilité d'admission : les formations regardent aussi les appréciations, tes spécialités et ta lettre de motivation. En licence non sélective, les candidats de l'académie sont prioritaires. Parcours+ est indépendant et n'est affilié ni à Parcoursup ni à l'État.";

  Object.assign(E, {
    API, QUERY, SNAPSHOT, load, useData, inPlaces, distance, matches, csv, ABROAD, COUNTRIES, abroadList,
    GEI, SCHOOLS, routes, reroute, position, level, portfolio, TIERS, strategy, gems, safetyNet,
    SYNTHETIC_REPORT, analyseReport, SOURCE_NOTE
  });
  PP.engine = E;
})(typeof window !== "undefined" ? window : globalThis);
