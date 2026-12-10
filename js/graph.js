/* Parcours+ · Academic GPS graph renderer (DOM only, no data logic). */
(function () {
  "use strict";
  const PP = (window.PP = window.PP || {});
  const SVGNS = "http://www.w3.org/2000/svg";
  const COL_W = 236, ROW_H = 96, NODE_W = 188, NODE_H = 64, PAD = 16;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? String(u) : "");
  const treatment = (kind) => (kind === "primary" ? "primary" : kind === "fallback" ? "fallback" : "alternative");

  /** Lay out merged nodes: column = furthest stage index, row = first route using it. */
  function layout(routes) {
    const pos = new Map();
    const maxLen = Math.max(1, ...routes.map((r) => r.nodes.length));
    const centre = (routes.length - 1) / 2;
    routes.forEach((r, ri) => {
      r.nodes.forEach((n, i) => {
        let col = i, row = ri;
        if (n.id === "now") { col = 0; row = centre; }
        else if (n.id === "dream") { col = maxLen - 1; row = centre; }
        const prev = pos.get(n.id);
        if (prev) { prev.col = Math.max(prev.col, col); prev.routes.push(r.key); }
        else pos.set(n.id, { node: n, col, row, routes: [r.key] });
      });
    });
    const cols = Math.max(...[...pos.values()].map((p) => p.col)) + 1;
    pos.forEach((p) => { p.x = PAD + p.col * COL_W; p.y = PAD + p.row * ROW_H; });
    return { pos, width: PAD * 2 + (cols - 1) * COL_W + NODE_W, height: PAD * 2 + (routes.length - 1) * ROW_H + NODE_H };
  }

  function edgePath(a, b) {
    const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
    const dx = Math.max(24, (x2 - x1) / 2);
    return `M${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }

  /**
   * Render routes into `el`.
   * opts: {selectedKey, unavailable:string[], highlightKey, activeNodeId, onSelectNode(node, route), reduceMotion}
   */
  function render(el, routes, opts) {
    opts = opts || {};
    el.innerHTML = "";
    if (!routes || !routes.length) {
      el.innerHTML = '<p class="muted graph-empty">No documented route for this school yet.</p>';
      return;
    }
    const off = new Set(opts.unavailable || []);
    const { pos, width, height } = layout(routes);
    const canvas = document.createElement("div");
    canvas.className = "graph";
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";

    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("graph__edges");

    // Draw selected route last so it sits on top.
    const order = routes.slice().sort((a, b) => (a.key === opts.selectedKey) - (b.key === opts.selectedKey));
    order.forEach((r, ri) => {
      const isOff = off.has(r.key);
      const isSel = r.key === opts.selectedKey;
      for (let i = 1; i < r.nodes.length; i++) {
        const a = pos.get(r.nodes[i - 1].id), b = pos.get(r.nodes[i].id);
        if (!a || !b) continue;
        const d = edgePath(a, b);
        if (isSel && !isOff) {
          const halo = document.createElementNS(SVGNS, "path");
          halo.setAttribute("d", d);
          halo.setAttribute("pathLength", "1");
          halo.setAttribute("class", "edge-halo" + (r.key === opts.highlightKey ? " edge-halo--new" : ""));
          halo.style.animationDelay = (i - 1) * 0.18 + "s";
          svg.appendChild(halo);
        }
        const p = document.createElementNS(SVGNS, "path");
        p.setAttribute("d", d);
        p.setAttribute("class", `edge edge--${isOff ? "off" : treatment(r.kind)}${isSel ? " edge--selected" : ""}`);
        p.style.animationDelay = ri * 0.08 + (i - 1) * 0.12 + "s";
        svg.appendChild(p);
      }
    });
    canvas.appendChild(svg);

    pos.forEach((p, id) => {
      const n = p.node;
      const onlyOff = p.routes.every((k) => off.has(k));
      const onSel = p.routes.includes(opts.selectedKey);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gnode" + (id === "dream" ? " gnode--dream" : "") + (id === "now" ? " gnode--now" : "") +
        (onlyOff ? " gnode--off" : "") + (onSel && !onlyOff ? " gnode--on" : "") + (opts.activeNodeId === id ? " gnode--active" : "");
      btn.style.left = p.x + "px";
      btn.style.top = p.y + "px";
      btn.style.width = NODE_W + "px";
      btn.style.height = NODE_H + "px";
      btn.setAttribute("aria-expanded", String(opts.activeNodeId === id));
      btn.setAttribute("aria-controls", "node-detail");
      btn.dataset.id = id;
      btn.innerHTML =
        `<span class="gnode__stage">${esc(n.stage)}</span>` +
        `<span class="gnode__title">${esc(n.title)}</span>` +
        (onlyOff ? '<span class="gnode__flag">Unavailable (simulated)</span>' : !n.verified && id !== "now" ? '<span class="gnode__flag gnode__flag--tbv">To be verified</span>' : "") +
        (id === "dream" ? '<span class="sr-only"> — your destination</span>' : "");
      btn.addEventListener("click", () => {
        const route = routes.find((r) => r.nodes.some((x) => x.id === id));
        if (opts.onSelectNode) opts.onSelectNode(n, route);
      });
      canvas.appendChild(btn);
    });
    el.appendChild(canvas);
  }

  /** HTML for the expanded detail of one node. */
  function detail(n) {
    if (!n) return '<p class="muted small">Select a step in the graph to see its stage, duration, prerequisites and admission mechanism.</p>';
    const row = (k, v) => `<div><dt>${k}</dt><dd>${esc(v || "To be verified")}</dd></div>`;
    return `<div class="nd"><p class="nd__stage">${esc(n.stage)}${n.verified ? "" : ' <span class="badge badge--tbv">To be verified</span>'}</p>
      <h4 class="nd__title">${esc(n.title)}</h4>
      <dl class="nd__list">${row("Duration", n.duration)}${row("Prerequisites", n.prerequisites)}${row("Admission mechanism", n.mechanism)}</dl>
      ${n.source && safeUrl(n.source.url) ? `<a class="link" href="${esc(safeUrl(n.source.url))}" target="_blank" rel="noopener">Source: ${esc(n.source.label || "official page")}<span class="sr-only"> (opens in a new tab)</span></a>` : '<p class="muted small">Source: to be verified.</p>'}</div>`;
  }

  PP.graph = { render, detail, safeUrl, esc };
})();
