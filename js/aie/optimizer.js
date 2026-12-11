/* AIE : optimiseur de vœux (window.PP.aie.optimizer). Logique seule, déterministe, chargeable dans Node via vm.
 *
 * SCORE DE PERTINENCE STRATÉGIQUE : ce n'est PAS une probabilité d'admission. Il classe des vœux selon leur utilité pour la
 * stratégie de l'élève ; il ne dit rien de ses chances d'être admis·e. Chaque composante est dans [0, 1] et expliquée.
 *
 *   score = (Σ wᵢ·cᵢ) / (Σ wᵢ)  sur les composantes DISPONIBLES (une donnée absente retire la composante, jamais de valeur inventée).
 *   fit            adéquation scolaire : part des admis 2025 dont la tranche de mention est inférieure ou égale à celle de la moyenne de l'élève
 *   coherence      lien avec la cible : établissement visé (1), prépa/voie d'accès usuelle (.9), mots-clés de la cible (.75), domaine (.55),
 *                  domaine voisin (.3), sinon 0 ; +.1 si le graphe vérifié passe par ce type de formation
 *   geography      proximité du lieu de l'élève (académie, région ou distance selon la mobilité)
 *   selectivity    1 - taux d'accès : récompense l'ambition, avec un poids qui dépend de la stratégie
 *   reorientation  nombre de passerelles VÉRIFIÉES du graphe au départ de ce type de formation
 *   budget         seulement si la formation porte un champ cost_eur (absent de l'open data actuel : composante indisponible)
 * Diversification : pénalité à chaque pas de sélection (même établissement, même type, même ville) + bonus de bande de sélectivité.
 * Répartition : Ambition / Cœur de stratégie / Alternatives / Filet de sécurité DÉDUITE du niveau scolaire et de la cohérence (aucun quota).
 * Filet : toujours dans le domaine de la cible ; si aucun n'existe dans la zone, `widenSafetyGeography: true` élargit la géographie
 * (jamais le domaine) ; sinon un avertissement est renvoyé. */
(function (G) {
  "use strict";
  const PP = (G.PP = G.PP || {});
  const AIE = (PP.aie = PP.aie || {});
  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const slug = s => norm(s).replace(/[^a-z0-9]+/g, " ").trim().replace(/ /g, "-").slice(0, 70) || "x";

  const DEFAULT_WEIGHTS = { fit: 0.30, coherence: 0.30, geography: 0.10, selectivity: 0.12, reorientation: 0.05, budget: 0.05 };
  const SELECTIVITY_BY_STRATEGY = { prudent: 0.05, equilibre: 0.12, ambitieux: 0.20 };
  const MOBILITY_KM = { low: 80, medium: 250, high: 700 };
  const DIVERSITY = { sameInstitution: 0.5, sameType: 0.3, sameCity: 0.15, newBand: 0.05, lambda: 0.45 };
  const MIN_DOMAIN_COHERENCE = 0.5;
  // Types trop hétérogènes pour une correspondance « par domaine » seule (le texte y est trop bruité) : ils entrent par établissement, voie d'accès ou mot-clé.
  const WEAK_EXCLUDED = new Set(["Autre formation", "EFTS", "IFSI"]);
  const SECURE_ACCESS = 85; // taux d'accès (%) au-delà duquel un filet est « sûr » (seuil de la règle simple de js/engine.js)
  const CATEGORIES = { ambition: "Ambition", coeur: "Cœur de stratégie", alternative: "Alternatives", filet: "Filet de sécurité" };

  /* ---------- Données ---------- */
  function useFormations(json) {
    const cols = json.cols;
    return json.rows.map(r => {
      const d = {};
      cols.forEach((c, i) => { d[c] = r[i]; });
      const group = /^Licence|^LP/.test(d.form_lib_voe_acc || "") ? "" : d.form_lib_voe_acc;
      d._txt = norm(`${d.fili === "PASS" || d.fili === "Licence_Las" ? d.fili.replace("Licence_", "") : ""} ${group} ${d.fil_lib_voe_acc} ${d.detail_forma || ""}`);
      d._etab = norm(d.g_ea_lib_vx);
      d._id = String(d.cod_aff_form);
      return d;
    });
  }

  /* Position de la moyenne parmi les mentions des admis (0..1) ; null si inconnue. Même lecture que js/engine.js. */
  function position(d, avg) {
    if (avg == null || !Number.isFinite(avg)) return null;
    const b = [d.pct_sansmention, d.pct_ab, d.pct_b, d.pct_tb, d.pct_tbf].map(x => x || 0);
    const total = b.reduce((a, x) => a + x, 0);
    if (!total) return null;
    const i = avg < 12 ? 0 : avg < 14 ? 1 : avg < 16 ? 2 : avg < 18 ? 3 : 4;
    return (b.slice(0, i).reduce((a, x) => a + x, 0) + b[i] / 2) / total;
  }
  /* Niveau scolaire : A (ambitieux), C (dans le profil), S (plus sûr). Sans moyenne : taux d'accès seul. */
  function level(d, avg) {
    const p = position(d, avg), t = d.taux_acces_ens;
    if (d.fili === "Licence" && t >= 90) return "S";
    if (p === null) return t == null ? "A" : t < 15 ? "A" : t >= 85 ? "S" : "C";
    if ((p >= 0.6 && t >= 40) || (p >= 0.35 && t >= 85)) return "S";
    if (p >= 0.3 && t >= 15) return "C";
    return "A";
  }
  const km = (a, b) => {
    const R = 6371, rad = x => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };

  /* ---------- Composantes ---------- */
  function domainMatch(target, d) {
    const D = AIE.targets.DOMAINS;
    return (target.domains || []).some(k => D[k] && D[k].test(d._txt));
  }
  function coherence(target, d, graphBonus) {
    let c = 0, why = null;
    if (target.instRe && target.instRe.test(d._etab)) { c = 1; why = "établissement visé"; }
    else if ((target.feeders || []).some(f => f.fili === d.fili && f.re.test(d._txt))) { c = 0.9; why = "voie d'accès usuelle vers la cible"; }
    else if (target.textRe && target.textRe.test(d._txt)) { c = 0.75; why = "intitulé lié à la cible"; }
    else if (WEAK_EXCLUDED.has(d.fili) && !(target.allowTypes || []).includes(d.fili)) { c = 0; }
    else if (domainMatch(target, d)) { c = 0.55; why = "même domaine que la cible"; }
    else if ((target.adjacent || []).some(k => AIE.targets.DOMAINS[k] && AIE.targets.DOMAINS[k].test(d._txt))) { c = 0.3; why = "domaine voisin de la cible"; }
    if (c > 0 && graphBonus) { c = Math.min(1, c + 0.1); why += " ; type de formation sur une voie vérifiée du graphe"; }
    return { c, why };
  }
  function geography(profile, d) {
    const zone = profile.zone || "france";
    if (zone === "academie" && profile.academie) return d.acad_mies === profile.academie ? 1 : null;
    if (zone === "region" && profile.region) return d.region_etab_aff === profile.region ? 1 : null;
    if (profile.lat != null && profile.lon != null && d.lat != null) {
      const scale = MOBILITY_KM[profile.mobility] || MOBILITY_KM.medium;
      return Math.exp(-km({ lat: profile.lat, lon: profile.lon }, d) / scale);
    }
    if (profile.academie) return d.acad_mies === profile.academie ? 1 : (profile.region && d.region_etab_aff === profile.region ? 0.75 : 0.35);
    return null; // pas de lieu : composante indisponible
  }

  /* ---------- Sélection ---------- */
  function optimise(input) {
    const { formations, profile = {}, rules = null, graph = null } = input;
    const options = input.options || {};
    const target = AIE.targets.resolve(input.target);
    const notes = [], warnings = [];
    if (!target) return { ok: false, error: "cible inconnue : fournir { domains: [...] } ou un nom reconnu", wishes: [], notes };
    if (!target.domains.length && !target.instRe && !target.textRe) warnings.push("Aucun domaine précisé pour cette cible : la cohérence reste faible pour toutes les formations.");
    const data = Array.isArray(formations) ? formations : useFormations(formations);
    const avg = Number.isFinite(profile.average) ? profile.average : null;
    const strategy = SELECTIVITY_BY_STRATEGY[profile.strategy] != null ? profile.strategy : "equilibre";

    let nWishes = rules && rules.limit ? rules.limit("voeux-principaux-max") : null;
    if (options.nWishes != null) nWishes = Math.min(options.nWishes, nWishes == null ? options.nWishes : nWishes);
    if (nWishes == null) { return { ok: false, error: "nombre de vœux inconnu : règle voeux-principaux-max non VERIFIED et options.nWishes absent", wishes: [], notes }; }

    const weights = { ...DEFAULT_WEIGHTS, selectivity: SELECTIVITY_BY_STRATEGY[strategy], ...(options.weights || {}) };
    // Passerelles et chemins vérifiés du graphe (facultatif).
    const graphTypes = new Set(), outDegree = new Map();
    let pathways = [];
    if (graph) {
      for (const iid of target.institutionIds || []) {
        const ps = graph.paths("level:terminale", iid, { k: 3 });
        pathways = pathways.concat(ps.map(p => ({ institution: iid, ...p })));
        ps.forEach(p => p.nodes.forEach(n => { if (n.startsWith("programme:parcoursup:")) graphTypes.add(n); }));
      }
      for (const [id] of graph.nodes) if (id.startsWith("programme:parcoursup:")) outDegree.set(id, graph.edgesOut(id).filter(e => e.kind !== "part_of").length);
    }
    const maxOut = Math.max(0, ...outDegree.values());

    const widen = options.widenSafetyGeography === true;
    const scoreOf = (d, geoOverride) => {
      const typeNode = "programme:parcoursup:" + slug(d.fili);
      const coh = coherence(target, d, graphTypes.has(typeNode));
      const p = position(d, avg);
      const geo = geoOverride !== undefined ? geoOverride : geography(profile, d);
      const comps = {
        fit: p,
        coherence: coh.c,
        geography: geo,
        selectivity: d.taux_acces_ens == null ? null : (1 - d.taux_acces_ens / 100) * coh.c,
        reorientation: maxOut > 0 ? Math.min(1, (outDegree.get(typeNode) || 0) / maxOut) : null,
        budget: d.cost_eur != null && profile.budgetMax != null ? (d.cost_eur <= profile.budgetMax ? 1 : Math.max(0, 1 - (d.cost_eur - profile.budgetMax) / profile.budgetMax)) : null
      };
      let num = 0, den = 0;
      for (const k of Object.keys(DEFAULT_WEIGHTS)) if (comps[k] != null) { num += weights[k] * comps[k]; den += weights[k]; }
      const raw = den ? num / den : 0;
      return { score: raw * (0.5 + 0.5 * coh.c), comps, coh }; // une cohérence faible plafonne le score
    };

    const isSafety = r => r.lvl === "S" && r.coh.c >= MIN_DOMAIN_COHERENCE;
    const isSecure = r => isSafety(r) && r.d.taux_acces_ens >= SECURE_ACCESS;
    // Pool : formations avec taux d'accès publié, cohérentes avec la cible, dans la zone demandée.
    const pool = [];
    const safetyOutside = [];
    for (const d of data) {
      if (d.taux_acces_ens == null) continue;
      const geo = geography(profile, d);
      const s = scoreOf(d);
      if (s.coh.c < 0.3) continue;
      const rec = { d, ...s, lvl: level(d, avg), id: d._id };
      if (geo === null && ((profile.zone === "academie" && profile.academie) || (profile.zone === "region" && profile.region))) {
        if (isSecure(rec)) safetyOutside.push(rec);
        continue;
      }
      pool.push(rec);
    }
    pool.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));

    const chosen = [];
    const used = new Set(), etabs = new Set();
    const band = d => (d.taux_acces_ens < 15 ? 0 : d.taux_acces_ens < 40 ? 1 : d.taux_acces_ens < 85 ? 2 : 3);
    const adj = (r) => {
      const dv = DIVERSITY;
      let pen = 0;
      pen += dv.sameInstitution * (chosen.some(c => c.d._etab === r.d._etab) ? 1 : 0);
      pen += dv.sameType * (chosen.length ? chosen.filter(c => c.d.fili === r.d.fili).length / chosen.length : 0);
      pen += dv.sameCity * (chosen.some(c => c.d.ville_etab === r.d.ville_etab) ? 1 : 0);
      const bonus = chosen.some(c => band(c.d) === band(r.d)) ? 0 : dv.newBand;
      return r.score - dv.lambda * pen + bonus;
    };
    const keyOf = d => d._etab + "|" + d.fil_lib_voe_acc + "|" + (d.detail_forma || "");
    const pickFrom = (list, strict) => {
      let best = null, bestV = -Infinity;
      for (const r of list) {
        if (used.has(keyOf(r.d)) || (strict && etabs.has(r.d._etab))) continue;
        const v = adj(r);
        if (v > bestV + 1e-12) { best = r; bestV = v; }
      }
      return best;
    };
    const take = r => { chosen.push(r); used.add(keyOf(r.d)); etabs.add(r.d._etab); };
    // Un seul vœu par établissement d'abord ; on relâche seulement si la liste n'est pas pleine.
    for (const strict of [true, false]) {
      while (chosen.length < nWishes) {
        const r = pickFrom(pool, strict);
        if (!r) break;
        take(r);
      }
    }

    // Filet de sécurité : toujours dans le domaine cible.
    let safety = { found: chosen.some(isSecure), widenedGeography: false };
    if (!safety.found && chosen.length) {
      let cand = pickFrom(pool.filter(isSecure), false);
      if (!cand && widen) {
        // Élargit la géographie seulement : réévalue les formations du domaine sans contrainte de zone.
        const wide = [];
        for (const d of data) {
          if (d.taux_acces_ens == null) continue;
          const s = scoreOf(d, null);
          const r = { d, ...s, lvl: level(d, avg), id: d._id };
          if (isSecure(r)) wide.push(r);
        }
        wide.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
        cand = pickFrom(wide, false);
        if (cand) safety.widenedGeography = true;
      }
      if (cand) {
        // Remplace le vœu retenu le moins bien noté (on garde les ambitions si possible).
        const order = chosen.map((r, i) => ({ r, i })).sort((a, b) => (a.r.lvl === "A") - (b.r.lvl === "A") || a.r.score - b.r.score || (a.r.id < b.r.id ? -1 : 1));
        const victim = chosen.length >= nWishes ? order.find(o => !isSecure(o.r)).i : -1;
        if (victim >= 0) { used.delete(keyOf(chosen[victim].d)); chosen.splice(victim, 1); }
        take(cand);
        safety.found = true;
      } else {
        warnings.push(widen
          ? "Aucun filet de sécurité dans le domaine de la cible, même en élargissant la géographie : élargis plutôt le choix de formations (autres types, domaine voisin)."
          : "Aucun filet de sécurité dans le domaine de la cible dans cette zone : active « élargir la géographie » pour en chercher ailleurs. Aucune formation d'un autre domaine n'est ajoutée.");
        if (safetyOutside.length) warnings.push(`${safetyOutside.length} formation(s) sûre(s) du domaine existent hors de la zone choisie.`);
      }
    }

    // Catégories déduites (aucun quota) : voir l'en-tête du fichier.
    const category = r => {
      if (isSafety(r)) return "filet";
      if (r.coh.c < 0.75) return "alternative";
      return r.lvl === "A" ? "ambition" : "coeur";
    };
    const ORDER = { ambition: 0, coeur: 1, alternative: 2, filet: 3 };
    const wishes = chosen.map(r => {
      const d = r.d, cat = category(r);
      const reasons = [];
      if (r.coh.why) reasons.push(`Cohérence : ${r.coh.why}.`);
      reasons.push(`Taux d'accès ${d.taux_acces_ens} % en 2025.`);
      const p = r.comps.fit;
      if (p != null) reasons.push(`Ta moyenne se situe à ${Math.round(p * 100)} % de la distribution des mentions des admis 2025.`);
      return {
        id: d._id, name: d.g_ea_lib_vx, city: d.ville_etab, academie: d.acad_mies, type: d.fili,
        programme: d.fil_lib_voe_acc + (d.detail_forma ? ` (${d.detail_forma})` : ""), accessRate: d.taux_acces_ens, places: d.capa_fin ?? null,
        selective: d.select_form !== "formation non sélective", category: cat, categoryLabel: CATEGORIES[cat], level: r.lvl,
        relevanceScore: Math.round(r.score * 1000) / 1000, components: Object.fromEntries(Object.entries(r.comps).map(([k, v]) => [k, v == null ? null : Math.round(v * 1000) / 1000])),
        reasons: reasons.slice(0, 3), track: "formation"
      };
    }).sort((a, b) => ORDER[a.category] - ORDER[b.category] || b.relevanceScore - a.relevanceScore || (a.id < b.id ? -1 : 1));

    const counts = { ambition: 0, coeur: 0, alternative: 0, filet: 0 };
    wishes.forEach(w => counts[w.category]++);
    const unavailable = Object.keys(DEFAULT_WEIGHTS).filter(k => !wishes.some(w => w.components[k] != null));
    if (avg == null) notes.push("Sans moyenne : la composante d'adéquation scolaire est retirée et les niveaux reposent sur le taux d'accès seul.");
    if (wishes.length < nWishes) notes.push(`Seulement ${wishes.length} vœux cohérents trouvés sur ${nWishes} possibles : élargis la zone ou les types de formation.`);
    if (target.note) notes.push(target.note);
    if (target.abroad) notes.push("Cette cible se prépare hors Parcoursup : voir les voies vérifiées du graphe.");
    notes.push("Le score est une pertinence stratégique, pas une probabilité d'admission.");

    const rulesCheck = rules && rules.validate ? rules.validate({ phase: "principale", wishes: wishes.map(w => ({ id: w.id, track: w.track, filiere: w.type, multiple: false })) }) : null;
    return {
      ok: true, freshness: { dataSession: "2025", note: "Taux d'accès et mentions : session Parcoursup 2025, à reconfirmer pour la campagne 2027." },
      target: { key: target.key, label: target.label }, wishes, counts, safety, pathways, warnings, notes, rulesCheck,
      score: { name: "pertinence stratégique", isAdmissionProbability: false, weights, unavailableComponents: unavailable, strategy },
      diagnostics: { candidates: pool.length, nWishes, widenSafetyGeography: widen, safetyOutsideZone: safetyOutside.length }
    };
  }

  AIE.optimizer = { optimise, useFormations, position, level, DEFAULT_WEIGHTS, DIVERSITY, CATEGORIES, MIN_DOMAIN_COHERENCE, slug };
})(typeof window !== "undefined" ? window : globalThis);
