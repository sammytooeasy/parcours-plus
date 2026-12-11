/* Pixel field: dithered clouds of small squares that drift around anchor points.
   Each square is one cell of a grid; density comes from soft blobs that move slowly. */
(() => {
  const cv = document.querySelector(".field"); if (!cv) return;
  const ctx = cv.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("still");
  const CELL = 6, COLORS = ["#3A4BF7", "#6C77FF", "#98A0FF", "#B9BEFF", "#D3D6FF", "#E8EAFF"];
  let W, H, cols, rows, noise;
  // blobs: centre in viewport fractions, radius in px, drift phase
  const blobs = (window.FIELD_BLOBS || [
    { x: .14, y: .38, r: 300, p: 0 }, { x: .88, y: .62, r: 320, p: 2 }, { x: .2, y: .82, r: 220, p: 4 },
    { x: .9, y: .18, r: 200, p: 1 }, { x: .5, y: -.05, r: 260, p: 3 }
  ]);
  const clear = window.FIELD_CLEAR || { x: .5, y: .5, rx: .3, ry: .34 }; // keep the text column readable
  function size() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const box = cv.getBoundingClientRect(); W = box.width || innerWidth; H = box.height || innerHeight; cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(W / CELL); rows = Math.ceil(H / CELL);
    noise = new Float32Array(cols * rows).map(() => Math.random());
  }
  function frame(t) {
    const bloom = reduce ? 1 : Math.min(1, Math.max(0, (t - 900) / 1400)); // clouds arrive after the headline
    ctx.clearRect(0, 0, W, H);
    const bs = blobs.map(b => ({ x: (b.x + .025 * Math.sin(t / 4200 + b.p)) * W, y: (b.y + .03 * Math.cos(t / 5200 + b.p)) * H, r: b.r * (.92 + .08 * Math.sin(t / 3000 + b.p)) * bloom }));
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = i * CELL, y = j * CELL;
      const c = W < 640 ? { x: .5, y: clear.y, rx: 1.1, ry: clear.ry } : clear; // narrow screens: keep only light edges
      const cx = (x / W - c.x) / c.rx, cy = (y / H - c.y) / c.ry;
      const edge = Math.min(1, y / 70, (H - y) / 90); // keep nav and footer clean
      const mask = Math.min(1, Math.max(0, Math.hypot(cx, cy) - .75)) * Math.max(0, edge);
      if (mask <= 0) continue;
      let d = 0;
      for (const b of bs) { if (b.r <= 0) continue; const q = Math.hypot(x - b.x, y - b.y) / b.r; if (q < 1) d += (1 - q) * (1 - q); }
      d *= mask * .75;
      const n = noise[j * cols + i];
      if (d < .04 || n > d * 1.6) continue;
      const k = Math.min(COLORS.length - 1, Math.floor((1 - Math.min(1, d * .9 + n * .3)) * COLORS.length));
      ctx.fillStyle = COLORS[k];
      ctx.fillRect(x, y, CELL - 2, CELL - 2);
    }
    if (!reduce) { if ((t | 0) % 2 === 0) for (let m = 0; m < 60; m++) noise[(Math.random() * noise.length) | 0] = Math.random(); requestAnimationFrame(frame); }
  }
  const start = () => { size(); reduce ? frame(9999) : requestAnimationFrame(frame); };
  addEventListener("resize", () => { size(); if (reduce) frame(9999); });
  document.readyState === "complete" ? start() : addEventListener("load", start);
})();
