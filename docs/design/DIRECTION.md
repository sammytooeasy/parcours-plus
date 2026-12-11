# Parcours+ hero + roadmap direction

## 1. References
- PRIMARY, Aethera Studio: light calm page, serif display with italic contrast word, ONE black pill CTA, small grey centred sub-copy, huge whitespace. Taken: type pairing, single primary action, restraint.
- SECONDARY, Verra Light Hero: fan of hairline strands on light ground (the "routes"). Marketeam / Magic UI orbit: items on elliptical rings. Aceternity: comet travelling along a line (only along strands, never random diagonals).
- Dropped: Velorah night sky, Cast and Render object. Before-state faults (u1440.png): 3-line 800-weight sans headline, purple filled CTA, boxy form, dark icon tiles on logos, 4 competing text colours.

## 2. Colour tokens (change in css/app.css :root)
| token | hex | use | contrast |
|---|---|---|---|
| --bg | #F8F8F5 | page (cool, not cream) | - |
| --ink | #172033 | headline, body, primary pill bg | 15:1 on bg |
| --muted | #5A6273 | secondary copy | 5.9:1 on bg |
| --accent | #4338CA | italic word, links, focus ring, active chip | ~7:1 on bg (was #635BDB, 4.6:1 on bg; darker so text use passes AA) |
| --strand | #8F8AE6 | strand strokes, decorative only (no text) | n/a |
| --line | #E3E3DC | hairlines, input border (UI border on input uses --line-strong #8C91A0, 3:1) | |
Rule: no gradients except the comet. No second accent colour. Verify accent ratio with a checker before shipping.

## 3. Type
- Display: Instrument Serif 400, italic for contrast word. Sans: Geist 400/500. Load Instrument Serif 400 + 400 italic.
- H1 "Rethinking French Higher Education." : 1440 = 88px/0.98, 768 = 60px/1.0, 390 = 42px/1.02; tracking -0.02em; two lines on desktop ("Rethinking French" / "*Higher Education.*" italic, accent colour), max-width 14ch-ish, text-wrap: balance.
- Core line "Same talent. Different access to information." : Geist 500, 20/16px, ink, tracking -0.01em. No accent colour, no bold.
- Explanation paragraph (verbatim): Geist 400, 17px/1.6 at 1440, 16px mobile, muted, max-width 56ch.
- Labels/chips/notes: Geist 500 13px; note 12px muted (still >=4.5:1).
- Signature "The route changes. The dream doesn't." : serif 400, 40/32px, "doesn't" italic.

## 4. Hero layout (above the fold at 1440x900 and 390x844)
```
1440 (left-aligned copy column 560px, constellation right/around)
+------------------------------------------------------------+
| Parcours+                                   Pricing Sign in|
|                                                            |
|  Rethinking French          .  ( HEC )  ~~ strands fan ~~  |
|  Higher Education.        ( INSA ) ring3     ( ESSEC )     |
|  Same talent. Different      ring2   [ centre node ]       |
|  access to information.   ( Sorbonne )  ring1  ( IESEG )   |
|  Explanation paragraph...     comet ->      ( EDHEC )      |
|  [ search dream institution ____________ ]                 |
|  (Business)(Engineering)(Medicine)(Sciences Po)(Law)       |
|  [ Upload report ]  [ Generate my roadmap ]  Try instant demo
|  note: synthetic demo; logos belong to owners, no affiliation
+------------------------------------------------------------+
390 (stack; constellation = 120px marquee strip under the CTA group, strands as faded bg)
 Parcours+            Sign in
 H1 (4 lines max)
 core line
 explanation (muted)
 [search]
 chips (horizontal scroll, one row)
 [Upload report - full width text link row]
 [Generate my roadmap - full pill]
 Try an instant demo (text link)
 --- marquee of logo chips (slow, pauses on touch) ---
 non-affiliation note
```
Form is NOT a card: no box, no shadow, no surface. It sits directly on --bg as one hairline-underlined search field (see 6), so it reads as the next line of the hero.

## 5. Constellation spec
- Canvas: one absolutely positioned SVG (strands) + DOM chips, aria-hidden="true", pointer-events:none, z-index below text. Centre of rings = (72% x, 46% y) of hero at >=1100px; centred below copy 768-1099 (height 340px); marquee <768.
- Strands: 28 cubic paths radiating from one origin point at the bottom-left of the ring centre, fanning ~100 degrees, stroke #8F8AE6, width 0.75px, opacity 0.35 (alternate 0.18 on every 3rd), no fill, vector-effect non-scaling-stroke. Slow static; optional 14s ease-in-out sway of +/-1.5 degrees on the whole group.
- Rings (ellipse rx:ry = 1.9:1, tilted -12deg): R1 rx 150, R2 rx 250, R3 rx 360 (at 1440; scale by viewport/1440, min 0.7). Counts: R1 4 chips, R2 6, R3 8 = 18 of the 26 logos (rotate the other 8 in on loop every 20s by crossfade). Speeds (one revolution): R1 70s, R2 110s counter-clockwise, R3 160s. Drive by one rAF loop (angle += dt), not CSS offset-path.
- Depth: z = sin(angle) mapped 0..1. Back half: scale 0.78, opacity 0.45, blur 1.2px. Front half: scale 1, opacity 1, blur 0. Interpolate continuously; z-index by z.
- Chip: white (#FFF) pill, 1px --line border, radius 999px, height 36px, padding 6px 12px 6px 6px, logo image in 24px circle (object-fit contain, white bg), name Geist 500 13px ink, shadow 0 1px 2px rgba(23,32,51,.06) only. No dark tiles, no status dots, no badges. Hovering a chip is not interactive.
- Comets: every 3.2s (random strand, never same twice) a 90px gradient dash (accent -> transparent, 1.5px, glow drop-shadow 0 0 6px accent at 40%) travels along the path via stroke-dashoffset in 2.4s ease-in-out, ending at a ring-1 chip, which pulses a 1px accent ring once (400ms). Max 2 comets alive.
- Exclusion zones: keep-out rectangles = H1, paragraph, form blocks (measured by getBoundingClientRect + 24px). A chip whose box intersects a zone gets opacity 0 (fade 200ms) until clear. Ring 3 and its strands are masked with a left-edge linear mask (transparent at 0 to black at 38% of hero width) so nothing crosses copy.
- Non-affiliation note: 12px muted, placed bottom-right of the constellation (mobile: under marquee), text "Logos belong to their owners. Parcours+ is independent and not affiliated with these institutions." Must be visible at load, not in a tooltip.
- Reduced motion (prefers-reduced-motion: reduce): no rAF, no comets, no sway. Chips fixed at pre-computed angles (back-half rule applied), strands static. Mobile marquee becomes a horizontally scrollable static row.
- Mobile marquee (<768): single row, 28s linear loop, chips full opacity, edge fade masks 24px, pause on pointerdown/focus-within, paused when tab hidden (IntersectionObserver + visibilitychange pause rAF for desktop too).
- Logo alt text = institution name; images loaded lazy except first 6; use credits.json for name and a footer credits link.

## 6. Form styling
- Search input: no box. Height 56px, transparent bg, 1px bottom border --line-strong, 20px Geist, leading magnifier 20px stroke icon, placeholder "Search your dream institution" (muted). Width 560px max. Focus: bottom border 2px --accent plus 3px offset ring rgba(67,56,202,.35) via outline (never remove focus). Suggestions: list under input, white, 1px --line, radius 12px, rows 48px, name + city muted, active row bg #EFEFF9.
- Category chips: row under input, 8px gap. Chip 36px high, radius 999px, 1px --line-strong border, transparent bg, 14px ink. Selected: bg ink, text white (15:1), no icon. Roving tabindex, aria-pressed. Labels: Business, Engineering, Medicine, Political science, Law, Arts.
- Upload: text button, not a dropzone: paperclip-free, "Upload your report (PDF or text)", 15px accent-coloured underline link style, hint below 13px muted "Read on this device only. Never uploaded or stored." Drag-over: dashed 1px accent outline around the form row only. Success: filename + "Remove".
- Primary "Generate my roadmap": ink pill, 52px high, padding 0 28px, white 16px/500, arrow glyph "->" optional drawn in SVG. Hover: bg #000-ish #0B1220, arrow shifts 3px. Disabled: ink at 40% is NOT allowed (contrast); use --line bg + muted text and aria-disabled.
- Secondary "Try an instant demo": text link with 1px underline, ink, same row as primary on desktop; no border button. Drop the "no sign-up" micro-badge; put "No sign-up." in a 13px muted line.
- Focus everywhere: 2px solid --accent outline, 3px offset.

## 7. Roadmap section restyle
- Same ground (--bg), no card boxes. Section eyebrow removed; one serif H2 40px "Your routes, step by step" with italic "routes".
- GPS graph: nodes = 10px ink dots, edges = 1.5px ink lines for the recommended route, 0.75px --strand for alternatives (echo the hero strands). Labels Geist 13px, route-type labels as small caps text, no pills/tiles. Active route draws in via stroke-dashoffset 900ms ease-out, nodes fade in staggered 80ms; reduced motion: render complete.
- Rejection moment (wow, see rule 4): user taps "Rejected at HEC Paris". The primary edge to the dream node dims to 20% and breaks with a 6px gap (200ms), the dream node stays solid ink with a 1px accent halo. Then 400ms later alternate strands brighten to --accent and a comet runs the best alternative into the dream node (1.2s). Beneath, serif line fades in: "The route changes. The dream doesn't." (doesn't in italic, accent). Total under 3s. No shake, no red flash; use --danger only on the small "Rejected" text label.
- Vertical rhythm 96px between blocks; hairline --line separators.

## 8. Five rules not to break
1. One accent (#4338CA), one filled button (ink pill). No gradients outside comets, no glass, no shadows beyond the chip hairline shadow.
2. The form has no card/box; nothing in the hero is a rounded rectangle larger than a chip.
3. Constellation never overlaps H1, explanation, form or note; enforce by the exclusion-zone fade, test at 1100, 1440, 1920.
4. The wow moment is the first comet landing on a chip within 5s of load (first comet fires at 1.2s) and the rejection to reroute animation; both must be skipped statically under reduced motion.
5. Copy is verbatim: H1, core line, paragraph, signature. No new badges, emoji, or helper text beyond the non-affiliation and privacy notes. All text pairs >= 4.5:1, touch targets >= 44px at 390px.
