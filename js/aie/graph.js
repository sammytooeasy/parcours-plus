/* AIE : graphe académique (window.PP.aie.graph). Logique seule, sans DOM ; chargeable dans Node via vm (voir tests/aie).
 * Données : kb/graph/graph.json, construit par pipeline/aie/graph_build.py à partir de kb/pathways/*.json et de l'open data Parcoursup.
 * Règle : par défaut (onlyVerified = true) seules les arêtes VERIFIED, ou structurelles (progression d'un niveau à l'autre), sont empruntées. */
(function (G) {
  "use strict";
  const PP = (G.PP = G.PP || {});
  const AIE = (PP.aie = PP.aie || {});
  const LEVELS = ["terminale", "bac+1", "bac+2", "bac+3", "bac+4", "bac+5"];

  /* Une arête est empruntable si elle est structurelle, ou VERIFIED, ou (onlyVerified = false) d'un statut moins sûr. */
  const STRUCTURAL = new Set(["progression", "part_of"]);
  function usable(e, opt) {
    if (STRUCTURAL.has(e.kind)) return true;
    if (e.status === "VERIFIED") return true;
    return opt.onlyVerified === false && (e.status === "DISCOVERED" || e.status === "OUTDATED" || e.status === "UNVERIFIED");
  }
  /* Coût d'une arête : 1 par saut ; un statut non vérifié coûte plus cher, une progression d'un niveau coûte peu. */
  function cost(e) {
    if (e.kind === "progression") return 1;
    if (e.kind === "part_of") return 0.1;
    return e.status === "VERIFIED" ? 1 : 3;
  }

  class Graph {
    constructor(doc) {
      this.meta = doc.meta || {};
      this.nodes = new Map((doc.nodes || []).map(n => [n.id, n]));
      this.edges = doc.edges || [];
      this.out = new Map();
      this.inn = new Map();
      for (const e of this.edges) {
        (this.out.get(e.from) || this.out.set(e.from, []).get(e.from)).push(e);
        (this.inn.get(e.to) || this.inn.set(e.to, []).get(e.to)).push(e);
      }
    }
    node(id) { return this.nodes.get(id) || null; }
    has(id) { return this.nodes.has(id); }
    edgesOut(id, opt = {}) { return (this.out.get(id) || []).filter(e => usable(e, opt)); }
    edgesIn(id, opt = {}) { return (this.inn.get(id) || []).filter(e => usable(e, opt)); }
    /* Résolution tolérante : « inst-hec-paris » -> « inst:inst-hec-paris » ; « bac+3 » -> « level:bac+3 ». */
    resolve(ref) {
      if (this.nodes.has(ref)) return ref;
      for (const p of ["inst:", "level:", "programme:"]) if (this.nodes.has(p + ref)) return p + ref;
      return null;
    }

    /* Plus court chemin (Dijkstra) entre deux nœuds, avec arêtes/nœuds interdits (utilisé par Yen). */
    _shortest(from, to, opt, bannedEdges, bannedNodes) {
      const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
      const queue = [[0, from]];
      while (queue.length) {
        queue.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
        const [d, u] = queue.shift();
        if (done.has(u)) continue;
        done.add(u);
        if (u === to) break;
        for (const e of this.edgesOut(u, opt)) {
          if (bannedEdges.has(e.id) || bannedNodes.has(e.to)) continue;
          const nd = d + cost(e);
          if (nd < (dist.has(e.to) ? dist.get(e.to) : Infinity)) {
            dist.set(e.to, nd);
            prev.set(e.to, e);
            queue.push([nd, e.to]);
          }
        }
      }
      if (!dist.has(to)) return null;
      const edges = [];
      for (let n = to; n !== from; n = prev.get(n).from) edges.unshift(prev.get(n));
      return { edges, cost: dist.get(to) };
    }
    _pack(edges, c) {
      const nodes = edges.length ? [edges[0].from, ...edges.map(e => e.to)] : [];
      const real = edges.filter(e => !STRUCTURAL.has(e.kind));
      // Fraîcheur : un chemin n'est « courant » que si toutes ses arêtes le sont ; sinon les notes disent pour quelle année il a été vérifié.
      const freshNotes = [...new Set(real.filter(e => e.freshness === "reconfirm" && e.freshness_note).map(e => `${e.title || e.opportunity_id} : ${e.freshness_note}`))];
      const freshness = !real.length ? "current" : real.some(e => e.freshness === "not_verified") ? "not_verified" : freshNotes.length ? "reconfirm" : "current";
      return { freshness, freshnessNotes: freshNotes, nodes, edges, cost: Math.round(c * 100) / 100, hops: edges.length, verified: edges.every(e => STRUCTURAL.has(e.kind) || e.status === "VERIFIED"),
        opportunities: real.map(e => e.opportunity_id).filter(Boolean) };
    }

    /* k plus courts chemins simples (algorithme de Yen). from / to : ids de nœuds ou références courtes. */
    paths(fromRef, toRef, opts = {}) {
      const opt = { onlyVerified: opts.onlyVerified !== false, k: opts.k || 3, maxHops: opts.maxHops || 8 };
      const from = this.resolve(fromRef), to = this.resolve(toRef);
      if (!from || !to) return [];
      const first = this._shortest(from, to, opt, new Set(), new Set());
      if (!first) return [];
      const A = [first], B = [];
      for (let k = 1; k < opt.k; k++) {
        const last = A[k - 1];
        for (let i = 0; i < last.edges.length; i++) {
          const spurNode = i === 0 ? from : last.edges[i - 1].to;
          const rootEdges = last.edges.slice(0, i);
          const bannedEdges = new Set();
          for (const p of A) if (p.edges.length > i && rootEdges.every((e, j) => p.edges[j].id === e.id)) bannedEdges.add(p.edges[i].id);
          const bannedNodes = new Set(rootEdges.map(e => e.from));
          const spur = this._shortest(spurNode, to, opt, bannedEdges, bannedNodes);
          if (!spur) continue;
          const edges = rootEdges.concat(spur.edges);
          const c = edges.reduce((s, e) => s + cost(e), 0);
          const key = edges.map(e => e.id).join(">");
          if (!B.some(b => b.key === key) && !A.some(a => a.edges.map(e => e.id).join(">") === key)) B.push({ edges, cost: c, key });
        }
        if (!B.length) break;
        B.sort((a, b) => a.cost - b.cost || (a.key < b.key ? -1 : 1));
        A.push(B.shift());
      }
      return A.filter(p => p.edges.length <= opt.maxHops).map(p => this._pack(p.edges, p.cost));
    }
    /* Chemins depuis un niveau (profil) vers une cible (établissement ou programme). */
    pathsFromProfile(level, target, opts = {}) { return this.paths("level:" + level, target, opts); }
    /* Alternatives : chemins qui évitent la première opportunité du meilleur chemin. */
    alternatives(fromRef, toRef, opts = {}) {
      const all = this.paths(fromRef, toRef, { ...opts, k: Math.max(opts.k || 3, 4) });
      return all.slice(1);
    }

    /* Sens inverse : depuis la cible, quels niveaux d'entrée mènent à elle (et par quel chemin le plus court). */
    entryPoints(targetRef, opts = {}) {
      const opt = { onlyVerified: opts.onlyVerified !== false };
      const target = this.resolve(targetRef);
      if (!target) return [];
      const seen = new Map([[target, { cost: 0, edges: [] }]]);
      const queue = [target];
      while (queue.length) {
        queue.sort((a, b) => seen.get(a).cost - seen.get(b).cost || (a < b ? -1 : 1));
        const u = queue.shift();
        const su = seen.get(u);
        for (const e of this.edgesIn(u, opt)) {
          const nc = su.cost + cost(e);
          if (!seen.has(e.from) || nc < seen.get(e.from).cost) {
            seen.set(e.from, { cost: nc, edges: [e, ...su.edges] });
            queue.push(e.from);
          }
        }
      }
      const out = [];
      for (const lvl of LEVELS) {
        const id = "level:" + lvl, s = seen.get(id);
        if (s && s.edges.length) out.push(this._pack(s.edges, s.cost));
      }
      return out.map(p => ({ level: p.nodes[0].slice(6), ...p }));
    }
    /* Niveaux d'où l'on peut atteindre directement la cible par une opportunité (hors progression). */
    directEntryLevels(targetRef, opts = {}) {
      const target = this.resolve(targetRef);
      if (!target) return [];
      const lv = new Set();
      const walk = (id, depth) => {
        for (const e of this.edgesIn(id, opts)) {
          if (e.kind === "part_of") walk(e.from, depth + 1);
          else if (e.kind === "opportunity" || e.kind === "parcoursup") if (e.from.startsWith("level:")) lv.add(e.from.slice(6));
        }
      };
      walk(target, 0);
      return LEVELS.filter(l => lv.has(l));
    }
    stats() {
      const by = {};
      for (const e of this.edges) by[e.status || e.kind] = (by[e.status || e.kind] || 0) + 1;
      return { nodes: this.nodes.size, edges: this.edges.length, edgesByStatus: by };
    }
  }

  async function load(url = "kb/graph/graph.json") {
    const r = await G.fetch(url);
    if (!r.ok) throw new Error(`Graphe indisponible (HTTP ${r.status})`);
    return new Graph(await r.json());
  }
  AIE.graph = { Graph, create: doc => new Graph(doc), load, LEVELS };
})(typeof window !== "undefined" ? window : globalThis);
