/* AIE : profils de cibles (window.PP.aie.targets). HEURISTIQUE DE PRÉSENTATION, pas une base de faits :
 * relie un objectif nommé (HEC, Polytechnique, médecine…) aux familles de formations Parcoursup à surveiller (domaines, prépas
 * d'accès usuelles, établissement direct s'il est sur Parcoursup). Aucune condition d'admission n'est affirmée ici : les voies
 * vérifiées viennent du graphe (kb/pathways). Modifiable sans toucher au calcul du score. */
(function (G) {
  "use strict";
  const PP = (G.PP = G.PP || {});
  const AIE = (PP.aie = PP.aie || {});
  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  // Domaines : mêmes familles que js/orientation.js (copie volontaire : ce module reste autonome).
  const DOMAINS = {
    droit: /droit|juridi|notari/,
    eco: /econom|gestion|commerce|management|comptab|marketing|finance|banque|assurance|\bdcg\b|\becg\b|\bect\b|techniques de commercialisation/,
    ingenierie: /ingenieur|mathemat|physique|chimie|mecanique|electr|genie|sciences pour l.ing|industri|materiaux|energie|\bcmi\b|mpsi|pcsi|ptsi|mp2i|\btsi\b|\bpc\b/,
    info: /informatique|numerique|reseaux|science des donnees|cyber|multimedia|services informatiques|mp2i/,
    sante: /\bpass\b|\blas\b|sante|medec|pharma|odonto|maieut|kine|reeduc|biomed/,
    bio: /biolog|vivant|environnement|agri|agro|ecolog|geolog|terre|bcpst/,
    lettres: /lettres|langue|litter|anglais|espagnol|allemand|italien|\blea\b|llcer|linguist|traduct/,
    shs: /psycholog|histoire|sociolog|geograph|philosoph|anthropolog|sciences de l.education|sciences humaines|archeolog/,
    politique: /sciences politiques|science politique|sciences po|relations internationales|\biep\b|administration publique|institut d.etudes politiques/,
    arts: /\bart|design|dn made|cinema|audiovisu|musique|theatre|danse|graphi|photograph|patrimoine/,
    archi: /architect|paysage/
  };

  const CPGE_SCI = /\b(mpsi|pcsi|ptsi|mp2i|mpi|tsi|bcpst|tpc|tb)\b/;
  const T = [
    { key: "hec", label: "HEC Paris", alias: /\bhec\b/, institutionIds: ["inst-hec-paris"], domains: ["eco"], adjacent: ["droit", "politique"],
      feeders: [{ fili: "CPGE", re: /\becg\b|\bect\b/ }], note: "HEC Paris recrute surtout après prépa ECG (concours) ou en admission sur titre ; peu de formations HEC sur Parcoursup." },
    { key: "essec", label: "ESSEC", alias: /\bessec\b/, institutionIds: ["inst-essec"], instRe: /essec/, domains: ["eco"], adjacent: ["droit", "politique"],
      feeders: [{ fili: "CPGE", re: /\becg\b|\bect\b/ }] },
    { key: "escp", label: "ESCP", alias: /\bescp\b/, institutionIds: ["inst-escp"], instRe: /\bescp\b/, domains: ["eco"], adjacent: ["droit", "politique"],
      feeders: [{ fili: "CPGE", re: /\becg\b|\bect\b/ }] },
    { key: "polytechnique", label: "École polytechnique", alias: /polytechnique/, institutionIds: ["inst-polytechnique"], domains: ["ingenierie"], adjacent: ["info"],
      feeders: [{ fili: "CPGE", re: CPGE_SCI }] },
    { key: "ens-saclay", label: "ENS Paris-Saclay", alias: /ens (paris[- ]?)?saclay|normale superieure paris[- ]saclay/, institutionIds: ["inst-ens-paris-saclay"], instRe: /normale superieure paris.saclay/,
      domains: ["ingenierie"], adjacent: ["info", "bio", "eco"], feeders: [{ fili: "CPGE", re: CPGE_SCI }, { fili: "CPGE", re: /\becg\b/ }] },
    { key: "ens-ulm", label: "ENS Ulm (PSL)", alias: /\bens ulm\b|\bulm\b|normale superieure.*\bulm\b|\bens paris\b/, institutionIds: ["inst-ens-ulm"], domains: ["lettres", "shs"], textRe: /mathemat|physique|chimie|biologie/, adjacent: ["politique", "bio"],
      feeders: [{ fili: "CPGE", re: /lettres|b\/l|mpsi|pcsi|bcpst|mp2i/ }] },
    { key: "dauphine", label: "Université Paris-Dauphine - PSL", alias: /dauphine/, institutionIds: ["inst-dauphine-psl"], instRe: /dauphine/, domains: ["eco"], adjacent: ["droit", "info", "politique"],
      feeders: [{ fili: "CPGE", re: /\becg\b|\bect\b/ }] },
    { key: "sciences-po", label: "Sciences Po", alias: /sciences po|\biep\b|institut d.etudes politiques/, institutionIds: ["inst-sciences-po"], instRe: /sciences po|institut d.etudes politiques/,
      domains: ["politique"], adjacent: ["droit", "eco", "shs"], feeders: [{ fili: "CPGE", re: /lettres|b\/l/ }] },
    { key: "medecine", label: "Médecine", alias: /medecine|medecin|pass\b|\blas\b|pharmacie|odontologie|maieutique/, institutionIds: [], domains: ["sante"], adjacent: ["bio"],
      feeders: [{ fili: "PASS", re: /./ }, { fili: "Licence_Las", re: /./ }] },
    { key: "droit", label: "Droit", alias: /\bdroit\b|avocat|magistrat/, institutionIds: [], domains: ["droit"], adjacent: ["politique", "eco"], feeders: [{ fili: "Licence", re: /droit/ }] },
    { key: "informatique", label: "Informatique", alias: /informatique|developpeur|cyber|data/, institutionIds: [], domains: ["info"], adjacent: ["ingenierie"],
      feeders: [{ fili: "BUT", re: /informatique/ }, { fili: "CPGE", re: /mp2i/ }, { fili: "Licence", re: /informatique/ }] },
    { key: "mathematiques", label: "Mathématiques", alias: /mathematiques|\bmaths\b/, institutionIds: [], domains: ["ingenierie"], textRe: /mathemat|mpsi|mp2i|\bmpi\b/, adjacent: ["info"],
      feeders: [{ fili: "CPGE", re: /mpsi|mp2i|\bmpi\b/ }, { fili: "Licence", re: /mathemat/ }] },
    { key: "architecture", label: "Architecture", alias: /architect/, institutionIds: [], domains: ["archi"], adjacent: ["arts"], textRe: /architect/, instRe: /architect/, feeders: [] },
    { key: "international", label: "Université à l'étranger", alias: /etranger|international|oxford|cambridge|epfl|ucl|mcgill|erasmus/, institutionIds: [], domains: [], adjacent: [], abroad: true, feeders: [],
      note: "Les admissions à l'étranger se font hors Parcoursup : le score ne porte que sur les vœux Parcoursup de repli dans le domaine indiqué." }
  ];

  /* Résout un texte libre ou un objet { domains, … } en profil de cible. Renvoie null si inconnu. */
  function resolve(input) {
    if (input && typeof input === "object") {
      const base = input.key ? T.find(t => t.key === input.key) : null;
      return { ...(base || { key: "custom", label: input.label || "Cible personnalisée", institutionIds: [], domains: [], adjacent: [], feeders: [] }), ...input };
    }
    const t = norm(input);
    return T.find(x => x.alias.test(t)) || null;
  }
  AIE.targets = { list: T, resolve, DOMAINS, norm };
})(typeof window !== "undefined" ? window : globalThis);
