/* Parcours+ : orientation sur toutes les formations Parcoursup (logique seule, sans DOM ; chargeable dans Node pour les tests).
 * Données : data/formations-2025.json (open data Parcoursup 2025, MESR, Licence Ouverte), construit par scripts/build-formations.py.
 * Règles : rien n'est une probabilité d'admission. Chaque fait daté porte une source ; sinon « À vérifier ». */
(function (G) {
  "use strict";
  const PP = (G.PP = G.PP || {});
  const E = PP.engine;
  const TBV = "À vérifier";
  const CHECKED = "11/12/2026";
  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  const SRC = {
    calendrier: { label: "Calendrier Parcoursup 2026-2027 (PDF officiel)", url: "https://www.parcoursup.gouv.fr/sites/default/files/database/documents/2026-10/calendrier-parcoursup-2027-805_1.pdf" },
    opendata: { label: "Open data Parcoursup, session 2025", url: "https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-parcoursup/" },
    emlyonAP: { label: "emlyon : guide de l'admission parallèle (mis à jour le 05/11/2026)", url: "https://em-lyon.com/fr/etudiant/guides/admission-parallele-ecole-decommerce" },
    hecAdm: { label: "HEC Paris : admissions Grande École", url: "https://www.hec.edu/fr/grande-ecole-master-management/admissions" },
    gei: { label: "Notice officielle GEI-UNIV 2026", url: "https://www.geiuniv.com/wp-content/uploads/2026/02/Notice-GEI-UNIV-2026-V4.pdf" }
  };

  /* ---------- Données ---------- */
  const O = { ready: false, DATA: [], ACADEMIES: [], saved: null, TBV, CHECKED, SRC };
  const fiche = cod => `https://dossierappel.parcoursup.fr/Candidats/public/fiches/afficherFicheFormation?g_ta_cod=${encodeURIComponent(cod)}&typeBac=0&originePc=0`;
  function useFormations(json) {
    const cols = json.cols, rows = json.rows;
    O.DATA = rows.map(r => {
      const d = {};
      cols.forEach((c, i) => { d[c] = r[i]; });
      d.lien_form_psup = d.cod_aff_form ? fiche(d.cod_aff_form) : null;
      d.g_olocalisation_des_formations = d.lat != null ? { lat: d.lat, lon: d.lon } : null;
      // Le libellé de groupe des licences (« Licence - Droit-économie-gestion ») mélange plusieurs domaines : on ne garde que les autres.
      const group = /^Licence|^LP/.test(d.form_lib_voe_acc || "") ? "" : d.form_lib_voe_acc;
      d._txt = norm(`${d.fili === "PASS" || d.fili === "Licence_Las" ? d.fili.replace("Licence_", "") : ""} ${group} ${d.fil_lib_voe_acc} ${d.detail_forma || ""}`);
      return d;
    });
    O.ACADEMIES = [...new Set(O.DATA.map(d => d.acad_mies).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
    O.saved = json.saved; O.ready = true;
  }
  async function load(url = "data/formations-2025.json") {
    const r = await G.fetch(url);
    if (!r.ok) throw new Error(`Données des formations indisponibles (HTTP ${r.status})`);
    useFormations(await r.json());
  }

  /* ---------- Domaines et types de formation ---------- */
  const DOMAINES = [
    { key: "droit", label: "Droit", re: /droit|juridi|notari/ },
    { key: "eco", label: "Économie, gestion, commerce", re: /econom|gestion|commerce|management|comptab|marketing|finance|banque|assurance|\bdcg\b|\becg\b|techniques de commercialisation/ },
    { key: "ingenierie", label: "Sciences et ingénierie", re: /ingenieur|mathemat|physique|chimie|mecanique|electr|genie|sciences pour l.ing|industri|materiaux|energie|\bcmi\b|mpsi|pcsi|ptsi|mp2i|tsi|\bpc\b/ },
    { key: "info", label: "Informatique et numérique", re: /informatique|numerique|reseaux|science des donnees|cyber|multimedia|services informatiques/ },
    { key: "sante", label: "Médecine et santé", re: /\bpass\b|\blas\b|sante|medec|pharma|odonto|maieut|kine|reeduc|biomed|dieteti|radiolog|orthopt|audioprot|optique/ },
    { key: "soins", label: "Soins infirmiers, sanitaire et social", re: /ifsi|infirm|sanitaire|social|educateur|assistant de service|petite enfance|aide-soign|efts/ },
    { key: "bio", label: "Biologie, environnement, agriculture", re: /biolog|vivant|environnement|agri|agro|ecolog|geolog|terre|bcpst|vetérin|veterin|horticult|forest|aquacult|amenagement/ },
    { key: "lettres", label: "Lettres et langues", re: /lettres|langue|litter|anglais|espagnol|allemand|italien|lea\b|llcer|linguist|traduct|lettres classiques/ },
    { key: "shs", label: "Sciences humaines (psycho, histoire, socio…)", re: /psycholog|histoire|sociolog|geograph|philosoph|anthropolog|sciences de l.education|sciences humaines|archeolog/ },
    { key: "politique", label: "Sciences politiques et relations internationales", re: /sciences politiques|science politique|sciences po|relations internationales|\biep\b|administration publique/ },
    { key: "arts", label: "Arts, design, audiovisuel", re: /\bart|design|dn made|cinema|audiovisu|musique|musicolog|theatre|danse|spectacle|graphi|mode\b|photograph|patrimoine/ },
    { key: "sport", label: "Sport (STAPS…)", re: /staps|sport|activites physiques|bpjeps/ },
    { key: "enseignement", label: "Enseignement", re: /enseign|professorat|education|pluridisciplinaire|\bcpes\b/ },
    { key: "com", label: "Communication, journalisme, information", re: /communication|journalis|information-communication|information et communication|edition|publicit/ },
    { key: "tourisme", label: "Tourisme, hôtellerie, restauration", re: /touris|hotel|restaura|cuisine|hospitalit/ }
  ];
  const TYPES = [
    { key: "licence", label: "Université (licence)", test: d => d.fili === "Licence" || d.fili === "Licence_Las" },
    { key: "pass", label: "Santé à l'université (PASS, LAS)", test: d => d.fili === "PASS" || d.fili === "Licence_Las" },
    { key: "prepa", label: "Classe prépa (CPGE)", test: d => d.fili === "CPGE" },
    { key: "ecole-ing", label: "École d'ingénieurs après le bac", test: d => d.fili === "Ecole d'Ingénieur" },
    { key: "ecole-com", label: "École de commerce après le bac", test: d => d.fili === "Ecole de Commerce" },
    { key: "but", label: "BUT (IUT)", test: d => d.fili === "BUT" },
    { key: "bts", label: "BTS", test: d => d.fili === "BTS" },
    { key: "social", label: "Instituts paramédicaux et sociaux (IFSI, EFTS)", test: d => d.fili === "IFSI" || d.fili === "EFTS" },
    { key: "iep", label: "Sciences Po et IEP", test: d => /sciences politiques/.test(d._txt) && d.fili === "Autre formation" },
    { key: "autre", label: "Autres formations (art, CPES, DN MADE…)", test: d => d.fili === "Autre formation" }
  ];
  const SITUATIONS = [
    { key: "tg", label: "Terminale générale" },
    { key: "tt", label: "Terminale technologique" },
    { key: "tp", label: "Terminale professionnelle" },
    { key: "reo", label: "Étudiant·e en réorientation" }
  ];
  const STRATEGIES = {
    prudent: { label: "Sécuriser", desc: "Plus de vœux sûrs", mix: [["A", 2], ["C", 4], ["S", 4]] },
    equilibre: { label: "Équilibrer", desc: "Un mélange sain", mix: [["A", 3], ["C", 4], ["S", 3]] },
    ambitieux: { label: "Viser haut", desc: "Plus de vœux ambitieux", mix: [["A", 4], ["C", 4], ["S", 2]] }
  };
  const TIER_OF = { A: "ambitious", C: "aligned", S: "lower-risk" };

  // Domaines détectés dans la description libre : simple recherche de mots-clés, sans IA.
  function domainsFromText(text) {
    const t = norm(text);
    if (!t.trim()) return [];
    return DOMAINES.filter(x => x.re.test(t)).map(x => x.key);
  }

  /* ---------- Sélection des vœux ---------- */
  function candidates(p) {
    const doms = DOMAINES.filter(x => (p.domaines || []).includes(x.key));
    const types = TYPES.filter(x => (p.types || []).includes(x.key));
    const zone = p.zone || "france";
    return O.DATA.filter(d => d.taux_acces_ens != null
      && (!doms.length || doms.some(x => x.re.test(d._txt)))
      && (!types.length || types.some(x => x.test(d)))
      && (zone === "france" || (zone === "academie" ? d.acad_mies === p.academie : d.region_etab_aff === regionOf(p.academie))));
  }
  function regionOf(acad) { const d = O.DATA.find(x => x.acad_mies === acad); return d ? d.region_etab_aff : null; }
  const strength = d => Math.min(100, (d.pct_b || 0) + (d.pct_tb || 0) + (d.pct_tbf || 0));

  function reasonsFor(d, tier, avg) {
    const out = [];
    out.push(`Taux d'accès de ${d.taux_acces_ens} % en 2025`);
    if (tier === "last-resort") out.push("Licence non sélective : les candidats de l'académie sont prioritaires");
    const pos = E.position(d, avg);
    if (pos === null) out.push("Mentions au bac des admis non publiées");
    else if (pos >= .6) out.push("Ta moyenne est au-dessus de la plupart des admis");
    else if (pos >= .3) out.push("Ta moyenne est dans la fourchette des admis");
    else out.push(`${Math.round(strength(d))} % des admis avaient au moins la mention Bien`);
    if (d.select_form === "formation non sélective" && tier !== "last-resort") out.push("Formation non sélective");
    return out.slice(0, 3);
  }
  function toChoice(d, tier, avg) {
    return {
      id: String(d.cod_aff_form), name: d.g_ea_lib_vx, city: d.ville_etab, academie: d.acad_mies,
      programme: d.fil_lib_voe_acc + (d.detail_forma ? ` (${d.detail_forma})` : ""), type: d.fili,
      tier, reasons: reasonsFor(d, tier, avg), accessRate: d.taux_acces_ens, places: d.capa_fin ?? null,
      selective: d.select_form !== "formation non sélective", url: d.lien_form_psup
    };
  }
  function recommend(p) {
    const avg = Number.isFinite(p.moyenne) ? p.moyenne : null;
    const list = candidates(p);
    const mix = (STRATEGIES[p.strategie] || STRATEGIES.equilibre).mix;
    const by = { A: [], C: [], S: [] };
    // Tri par exigence, puis alternance des filières (prépa, licence, BUT…) pour un ensemble varié.
    const sorted = list.slice().sort((a, b) => strength(b) - strength(a) || (b.capa_fin || 0) - (a.capa_fin || 0));
    const groups = new Map(); sorted.forEach(d => (groups.get(d.fili) || groups.set(d.fili, []).get(d.fili)).push(d));
    const mixed = []; for (let i = 0; mixed.length < sorted.length; i++) for (const g of groups.values()) if (g[i]) mixed.push(g[i]);
    mixed.forEach(d => by[E.level(d, avg)].push(d));
    const out = [], used = new Set(), usedEtab = new Set();
    // strict : un seul vœu par établissement ; sinon une même formation n'est jamais proposée deux fois.
    const take = (lv, n, strict) => {
      let k = 0;
      for (const d of by[lv]) {
        const etab = d.g_ea_lib_vx + "|" + d.ville_etab, key = etab + "|" + d.fil_lib_voe_acc + "|" + (d.detail_forma || "");
        if (used.has(key) || (strict && usedEtab.has(etab))) continue;
        used.add(key); usedEtab.add(etab); out.push([d, lv]);
        if (++k === n) break;
      }
      return k;
    };
    let missing = 0;
    for (const [lv, n] of mix) missing += n - take(lv, n, true);
    for (const strict of [true, false]) for (const lv of ["C", "S", "A"]) if (missing > 0) missing -= take(lv, missing, strict);
    // Filet : une licence non sélective de l'académie (dernier recours), si la liste n'a aucun vœu sûr.
    const nonSel = list.filter(d => d.select_form === "formation non sélective" && d.taux_acces_ens >= 90 && (!p.academie || d.acad_mies === p.academie));
    let choices = out.map(([d, lv]) => toChoice(d, lv === "S" && d.select_form === "formation non sélective" && d.taux_acces_ens >= 90 ? "last-resort" : TIER_OF[lv], avg));
    if (choices.length && !choices.some(c => c.tier === "lower-risk" || c.tier === "last-resort") && nonSel.length) {
      choices = choices.slice(0, 9).concat(toChoice(nonSel[0], "last-resort", avg));
    }
    const notes = [];
    notes.push(`${list.length.toLocaleString("fr-FR")} formations correspondent à tes réponses.`);
    if (avg == null) notes.push("Sans moyenne, chaque vœu est classé « Ambitieux » : ajoute-la pour un classement utile.");
    if (!list.length) notes.push("Aucune formation trouvée : élargis la zone ou ajoute des domaines.");
    else if (choices.length < 10) notes.push(`Seulement ${choices.length} vœux trouvés : élargis la zone ou les types de formation.`);
    notes.push("Ambitieux, dans ton profil, plus sûr : une règle simple qui compare ta moyenne aux mentions des admis 2025. Ce n'est pas une probabilité d'admission.");
    const ORDER = { ambitious: 0, aligned: 1, "lower-risk": 2, "last-resort": 3 };
    choices = choices.slice(0, 10).sort((a, b) => ORDER[a.tier] - ORDER[b.tier]);
    return { choices, notes, total: list.length };
  }

  /* ---------- Règles Parcoursup 2027 (source : calendrier officiel, lu le 11/12/2026) ---------- */
  const CALENDRIER = [
    { date: "2026-12-17", titre: "Ouverture de la carte des formations 2027", source: SRC.calendrier },
    { date: "2027-01-18", titre: "Inscription et début des vœux", source: SRC.calendrier },
    { date: "2027-03-11", titre: "Dernier jour pour formuler tes vœux", source: SRC.calendrier },
    { date: "2027-04-01", titre: "Dernier jour pour compléter ton dossier et confirmer tes vœux", source: SRC.calendrier },
    { date: "2027-06-01", titre: "Début de la phase d'admission principale : premières réponses", source: SRC.calendrier },
    { date: "2027-06-04", fin: "2027-06-07", titre: "Classement de tes vœux en attente", source: SRC.calendrier },
    { date: "2027-06-10", titre: "Début de la phase complémentaire (jusqu'à 10 nouveaux vœux)", source: SRC.calendrier },
    { date: "2027-07-10", titre: "Fin de la phase principale", source: SRC.calendrier },
    { date: "2027-09-09", titre: "Fin de la phase complémentaire", source: SRC.calendrier }
  ];
  const REGLES = [
    { titre: "10 vœux maximum", texte: "Jusqu'à 10 vœux, sans obligation de les classer par ordre de préférence.", source: SRC.calendrier },
    { titre: "Des sous-vœux pour certaines formations", texte: "Certaines formations acceptent des sous-vœux. Nombre maximum et règles par filière : à vérifier sur la fiche de chaque formation.", source: SRC.calendrier, aVerifier: true },
    { titre: "10 vœux de plus en apprentissage", texte: "Tu peux ajouter 10 vœux pour des formations en apprentissage, et en formuler encore après le 1er avril 2027.", source: SRC.calendrier },
    { titre: "Confirmer avant le 1er avril 2027", texte: "Un vœu non confirmé avec un dossier complet avant la date limite n'est pas examiné.", source: SRC.calendrier },
    { titre: "Réponses à partir du 1er juin 2027", texte: "Tu dois répondre dans les délais à chaque proposition d'admission (Oui ou Oui-si). Entre le 4 et le 7 juin 2027, tu classes tes vœux en attente.", source: SRC.calendrier },
    { titre: "Phase complémentaire", texte: "Du 10 juin au 9 septembre 2027 : jusqu'à 10 nouveaux vœux dans des formations qui ont encore des places.", source: SRC.calendrier },
    { titre: "Licences non sélectives", texte: "Quand il y a plus de candidats que de places, les candidats de l'académie sont prioritaires.", source: SRC.opendata }
  ];

  /* ---------- Conseils par voie ---------- */
  // kind : "fait" (sourcé), "conseil" (bonne pratique générale, pas une règle), "aVerifier".
  const CONSEILS = {
    "licence-ast": {
      titre: "Licence puis admission sur titre en école de commerce",
      pour: d => d.includes("eco") || d.includes("droit"),
      items: [
        { kind: "fait", titre: "Deux portes d'entrée", texte: "Après un bac+2, les concours AST 1 mènent en 1re année du programme grande école (niveau bac+3). Après un bac+3, les concours AST 2 mènent en master 1.", source: SRC.emlyonAP },
        { kind: "fait", titre: "Les tests à préparer", texte: "TAGE 2 pour l'AST 1, TAGE MAGE pour l'AST 2 ; le GMAT est accepté pour les deux. Ajoute un test d'anglais (TOEIC, TOEFL ou IELTS).", source: SRC.emlyonAP },
        { kind: "fait", titre: "Les banques d'épreuves", texte: "Tremplin, Passerelle ou ACCES selon les écoles. Inscriptions en général de novembre à mars, admissibilité à partir d'avril, admission dès juin.", source: SRC.emlyonAP },
        { kind: "fait", titre: "HEC Paris", texte: "L'admission en master 1 est ouverte aux titulaires d'un bac+3 (180 crédits ECTS). Tests acceptés et scores attendus : à vérifier sur la page officielle.", source: SRC.hecAdm },
        { kind: "conseil", titre: "Tes notes comptent dès la L1", texte: "Le dossier de licence est lu en entier : vise la tête de promo dès le premier semestre." },
        { kind: "conseil", titre: "Des stages, tôt", texte: "Un stage dès la L1 ou la L2 (entreprise, association, cabinet) donne de la matière à ta lettre et à ton entretien. Les écoles demandent souvent une expérience professionnelle avant le diplôme.", source: SRC.emlyonAP },
        { kind: "conseil", titre: "Prépare le TAGE MAGE en L2", texte: "Passe un premier test blanc tôt pour savoir où tu en es, puis entraîne-toi régulièrement plutôt qu'en un seul bloc." },
        { kind: "conseil", titre: "L'oral fait la différence", texte: "Entretien de motivation et entretien en anglais : entraîne-toi à présenter ton parcours en 2 minutes.", source: SRC.emlyonAP }
      ]
    },
    "prepa-ecg": {
      titre: "Prépa ECG",
      pour: d => d.includes("eco"),
      items: [
        { kind: "conseil", titre: "Choisis la bonne option de maths", texte: "Maths approfondies ou appliquées : choisis selon ton vrai niveau, pas selon le prestige." },
        { kind: "conseil", titre: "Régularité avant tout", texte: "Les colles et les devoirs surveillés comptent plus que les coups d'éclat : organise une révision chaque semaine." },
        { kind: "fait", titre: "Le concours", texte: "HEC Paris recrute les élèves de prépa économique et commerciale par le concours BCE.", source: SRC.hecAdm }
      ]
    },
    "prepa-echec": {
      titre: "Si ta prépa ne se passe pas comme prévu",
      pour: () => true,
      items: [
        { kind: "conseil", titre: "Refaire la 2e année", texte: "On parle de « cube » en prépa ECG et de « 5/2 » en prépa scientifique : une deuxième chance aux concours. Conditions : à voir avec ton lycée.", aVerifier: true },
        { kind: "conseil", titre: "Intégrer une autre école du même concours", texte: "Les concours donnent accès à de nombreuses écoles en même temps : regarde toute la liste, pas seulement la première." },
        { kind: "aVerifier", titre: "Rejoindre l'université", texte: "Tes années de prépa peuvent être validées en crédits ECTS pour entrer en L2 ou en L3. Les conditions dépendent de la convention entre ton lycée et l'université." },
        { kind: "fait", titre: "Puis l'admission sur titre", texte: "Avec un bac+2 ou un bac+3, les concours AST restent ouverts : c'est une vraie seconde porte d'entrée.", source: SRC.emlyonAP }
      ]
    },
    "licence-gei": {
      titre: "Licence scientifique puis GEI-UNIV",
      pour: d => d.includes("ingenierie") || d.includes("info"),
      items: [
        { kind: "fait", titre: "Une procédure dédiée aux étudiants de licence", texte: "GEI-UNIV : procédure commune d'admission des étudiants de licence en écoles d'ingénieurs, avec écrits puis oraux.", source: SRC.gei },
        { kind: "fait", titre: "Les mentions comptent chaque année", texte: "Beaucoup d'écoles regardent tes mentions chaque année de licence (par exemple « Mention Bien ou Très bien chaque année » pour MINES Paris).", source: SRC.gei },
        { kind: "conseil", titre: "Un stage en laboratoire", texte: "En L2 ou L3, un stage dans un laboratoire de ton université montre ta motivation scientifique et nourrit ton dossier. Demande à tes enseignants-chercheurs." },
        { kind: "conseil", titre: "Maths et physique, sans trou", texte: "Les écrits portent sur les maths et la physique : ne laisse pas une matière de côté." }
      ]
    },
    "bts-but": {
      titre: "BTS ou BUT, puis poursuite d'études",
      pour: () => true,
      items: [
        { kind: "fait", titre: "Les écoles de commerce après un bac+2", texte: "Un bac+2 permet de passer les concours AST 1 et d'entrer en 1re année de programme grande école.", source: SRC.emlyonAP },
        { kind: "conseil", titre: "Tes stages sont un atout", texte: "Les stages obligatoires du BTS et du BUT sont un vrai plus pour les admissions parallèles : garde une trace de ce que tu as fait." }
      ]
    },
    "refus": {
      titre: "Si Parcoursup ne te donne pas ce que tu veux",
      pour: () => true,
      items: [
        { kind: "fait", titre: "La phase complémentaire", texte: "Du 10 juin au 9 septembre 2027, tu peux formuler jusqu'à 10 nouveaux vœux dans des formations qui ont encore des places.", source: SRC.calendrier },
        { kind: "conseil", titre: "Les vœux en attente ne sont pas des refus", texte: "Beaucoup de places se libèrent pendant la phase principale : réponds dans les délais et garde tes vœux en attente qui comptent." },
        { kind: "aVerifier", titre: "Aucune proposition ?", texte: "Une commission de ton académie peut t'aider à trouver une formation. Contact et dates : à vérifier sur parcoursup.gouv.fr." }
      ]
    }
  };
  function conseilsFor(p) {
    const doms = p.domaines || [], types = p.types || [];
    const keys = [];
    if ((types.includes("licence") || !types.length) && (doms.includes("eco") || doms.includes("droit"))) keys.push("licence-ast");
    if (types.includes("prepa") && doms.includes("eco")) keys.push("prepa-ecg");
    if ((types.includes("licence") || !types.length) && (doms.includes("ingenierie") || doms.includes("info"))) keys.push("licence-gei");
    if (types.includes("prepa")) keys.push("prepa-echec");
    if (types.includes("bts") || types.includes("but")) keys.push("bts-but");
    keys.push("refus");
    return keys.map(k => ({ key: k, ...CONSEILS[k] }));
  }

  Object.assign(O, { load, useFormations, DOMAINES, TYPES, SITUATIONS, STRATEGIES, domainsFromText, candidates, recommend, CALENDRIER, REGLES, CONSEILS, conseilsFor });
  PP.orientation = O;
})(typeof window !== "undefined" ? window : globalThis);
