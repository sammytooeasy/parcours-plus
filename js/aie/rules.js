/* AIE : validateur de règles Parcoursup (window.PP.aie.rules). Logique seule, chargeable dans Node via vm.
 * Source unique des règles : kb/rules/parcoursup-2027.json. AUCUN nombre n'est écrit ici : tout plafond vient du fichier,
 * et seules les règles au statut VERIFIED peuvent produire une violation. Une règle absente, OUTDATED ou UNVERIFIED est
 * rapportée dans `unchecked` (jamais ignorée en silence) pour que l'interface affiche « à vérifier ». */
(function (G) {
  "use strict";
  const PP = (G.PP = G.PP || {});
  const AIE = (PP.aie = PP.aie || {});
  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  /* Identifiants de règles utilisés (contrat : fichier écrit par un autre agent ; absent => « unchecked »). */
  const IDS = {
    main: "voeux-principaux-max",
    apprentissage: "apprentissage-voeux-max",
    complementaire: "pc-voeux-max",
    subTotal: "voeux-sous-voeux-cap-total",
    subPerWish: "voeux-sous-voeux-cap-par-voeu",
    horsPlafond: "voeux-sous-voeux-hors-plafond",
    paramedical: "voeux-multiples-paramedical-max",
    licenceNoMultiple: "voeux-licences-pas-multiples"
  };

  class Rules {
    constructor(doc) {
      this.doc = doc || { rules: [] };
      this.byId = new Map((this.doc.rules || []).map(r => [r.id, r]));
    }
    get(id) { return this.byId.get(id) || null; }
    /* Règle utilisable : VERIFIED uniquement. */
    verified(id) { const r = this.get(id); return r && r.status === "VERIFIED" ? r : null; }
    /* Valeur numérique d'une règle VERIFIED, sinon null (jamais de valeur par défaut). */
    limit(id) { const r = this.verified(id); return r && typeof r.value === "number" ? r.value : null; }
    summary() {
      const c = {};
      for (const r of this.doc.rules || []) c[r.status] = (c[r.status] || 0) + 1;
      return { campaign: this.doc.campaign, checked: this.doc.checked, count: (this.doc.rules || []).length, byStatus: c };
    }

    /* Phase du calendrier à une date ISO : règles de catégorie « calendrier » / « phase_complementaire » dont l'intervalle contient la date. */
    calendarAt(iso) {
      return (this.doc.rules || []).filter(r => r.status === "VERIFIED" && r.date && r.date <= iso && (r.date_end ? iso <= r.date_end : r.date === iso))
        .map(r => ({ id: r.id, title: r.title, date: r.date, date_end: r.date_end, source_id: r.source_id }));
    }

    _v(rule, message, extra) {
      return { rule_id: rule.id, severity: "error", message, source_id: rule.source_id, locator: rule.locator || null, status: rule.status, ...extra };
    }
    _skip(id, why) { return { rule_id: id, reason: why }; }

    /* candidate = { phase: "principale" | "complementaire", wishes: [{ id, track: "formation" | "apprentissage", filiere, multiple, subWishes, horsPlafond }] }
     * Renvoie { ok, violations, unchecked, counts }. `ok` ne dit rien des règles non vérifiées : consulter `unchecked`. */
    validate(candidate) {
      const violations = [], unchecked = [];
      const phase = candidate.phase === "complementaire" ? "complementaire" : "principale";
      const wishes = candidate.wishes || [];
      const ids = wishes.map(w => w.id);
      const dup = ids.filter((id, i) => id != null && ids.indexOf(id) !== i);
      if (dup.length) violations.push({ rule_id: "integrite-doublon", severity: "error", message: "Une même formation figure plusieurs fois dans la liste.", source_id: null, locator: null, status: "INTEGRITY", wishes: [...new Set(dup)] });

      const need = id => {
        const r = this.get(id);
        if (!r) { unchecked.push(this._skip(id, "règle absente du fichier")); return null; }
        if (r.status !== "VERIFIED") { unchecked.push(this._skip(id, `règle ${r.status} : non appliquée`)); return null; }
        return r;
      };
      const isApp = w => w.track === "apprentissage";
      const counts = { main: wishes.filter(w => !isApp(w)).length, apprentissage: wishes.filter(isApp).length, subWishes: 0 };

      if (phase === "principale") {
        const rMain = need(IDS.main);
        if (rMain && typeof rMain.value === "number" && counts.main > rMain.value)
          violations.push(this._v(rMain, `${counts.main} vœux principaux pour un maximum de ${rMain.value}.`, { value: counts.main, limit: rMain.value }));
        const rApp = need(IDS.apprentissage);
        if (rApp && typeof rApp.value === "number" && counts.apprentissage > rApp.value)
          violations.push(this._v(rApp, `${counts.apprentissage} vœux en apprentissage pour un maximum de ${rApp.value} en plus des vœux principaux.`, { value: counts.apprentissage, limit: rApp.value }));
      } else {
        const rPc = need(IDS.complementaire);
        if (rPc && typeof rPc.value === "number" && wishes.length > rPc.value)
          violations.push(this._v(rPc, `${wishes.length} vœux en phase complémentaire pour un maximum de ${rPc.value}.`, { value: wishes.length, limit: rPc.value }));
      }

      // Sous-vœux : plafonds seulement si la règle est VERIFIED ; les vœux hors plafond ne sont pas décomptés.
      const rHors = this.verified(IDS.horsPlafond);
      const hors = w => w.horsPlafond === true || (rHors && w.filiere && norm(rHors.applies_to).includes(norm(w.filiere)));
      const multi = wishes.filter(w => w.multiple);
      counts.subWishes = multi.filter(w => !hors(w)).reduce((s, w) => s + (w.subWishes || 0), 0);
      if (multi.length) {
        const rTot = need(IDS.subTotal);
        if (rTot && typeof rTot.value === "number" && counts.subWishes > rTot.value)
          violations.push(this._v(rTot, `${counts.subWishes} sous-vœux décomptés pour un maximum de ${rTot.value}.`, { value: counts.subWishes, limit: rTot.value }));
        const rPer = need(IDS.subPerWish);
        if (rPer && typeof rPer.value === "number") {
          const over = multi.filter(w => !hors(w) && (w.subWishes || 0) > rPer.value).map(w => w.id);
          if (over.length) violations.push(this._v(rPer, `Plus de ${rPer.value} sous-vœux pour au moins un vœu multiple.`, { limit: rPer.value, wishes: over }));
        }
        const rLic = need(IDS.licenceNoMultiple);
        if (rLic) {
          const lic = multi.filter(w => w.filiere === "Licence").map(w => w.id);
          if (lic.length) violations.push(this._v(rLic, "Une licence ne peut pas être un vœu multiple (sauf exception PASS Île-de-France).", { wishes: lic }));
        }
        const rPara = need(IDS.paramedical);
        if (rPara && typeof rPara.value === "number") {
          const para = multi.filter(w => /ifsi|paramed|efts/i.test(norm(w.filiere || "")));
          if (para.length > rPara.value) violations.push(this._v(rPara, `${para.length} vœux multiples paramédicaux pour un maximum de ${rPara.value}.`, { value: para.length, limit: rPara.value, wishes: para.map(w => w.id) }));
        }
      }
      return { ok: violations.length === 0, violations, unchecked, counts, phase };
    }
  }

  async function load(url = "kb/rules/parcoursup-2027.json") {
    const r = await G.fetch(url);
    if (!r.ok) throw new Error(`Règles indisponibles (HTTP ${r.status})`);
    return new Rules(await r.json());
  }
  AIE.rules = { Rules, create: doc => new Rules(doc), load, IDS };
})(typeof window !== "undefined" ? window : globalThis);
