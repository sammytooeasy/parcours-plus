# Parcours+ shared contract (v1) — all agents code against this

Stack: static site, vanilla JS (no build, no framework), British English everywhere. Scripts loaded as classic
`<script>` tags in this order: Leaflet CDN, supabase-js UMD CDN, `js/config.js`, `js/engine.js`, `js/sync.js`,
`js/graph.js`, `js/app.js`. Everything hangs off `window.PP`.

## File ownership (WRITE SCOPE)
| File | Owner |
|---|---|
| `js/engine.js` | Agent C (engine) |
| `index.html`, `css/app.css`, `js/graph.js`, `js/app.js` | Agent A (frontend) |
| `js/config.js`, `js/sync.js`, `supabase/**` | Orchestrator (backend) |
| `docs/**`, `CLAUDE.md`, `PITCH.md` | Orchestrator |

## PP.engine (js/engine.js) — logic + data only, no DOM access
All user-facing strings in British English. French official names kept, explained once (e.g. "prépa ECG (two-year
preparatory class for business-school entrance exams)"). Unknown facts → `"To be verified"`, never estimates.
- `PP.engine.load(): Promise<void>` — fetches Parcoursup open data (same API/QUERY as the original index.html). Throws on failure.
- `PP.engine.ready: boolean`, `PP.engine.DATA`, `PP.engine.LIC`, `PP.engine.PLACES: Map<label, predicate>`, `PP.engine.CITIES: Map<name,{lat,lon}>`
- `PP.engine.SCHOOLS: {com: string[], ing: string[]}`; `PP.engine.DOMAINS: {com:"Business school", ing:"Engineering school"}`
- `PP.engine.SYNTHETIC_REPORT: string` — clearly synthetic Terminale report, lines like `Mathematics: 15.5`.
- `PP.engine.analyseReport(text) -> {subjects:[{subject, grade}], average:number|null, maths:number|null, method:"Deterministic text parsing (no AI)"}`
- `PP.engine.routes(domain, school) -> Route[]`
  - `Route = {key:string, label:string, kind:"primary"|"alternative"|"fallback"|"international", summary:string, nodes:Node[], endsAtDream:boolean}`
  - `Node = {id:string, stage:string, title:string, duration:string|null, prerequisites:string, mechanism:string, source:{label,url}|null, verified:boolean}`
  - first node of every route is `{id:"now", stage:"Today", title:"Terminale (final year of lycée)"}`; dream-school node id is `"dream"` and is shared by routes with `endsAtDream:true` (so the graph merges them).
  - Only documented pathways (taken from the original index.html: prépa ECG→concours; licence→admission sur titre (AST) at bac+3; prépa scientifique; post-bac engineering school; licence→GEI-UNIV with per-school criteria; ABROAD table). Anything else must be `verified:false` with "To be verified".
- `PP.engine.reroute(routes, unavailableKeys:string[]) -> {route:Route|null, steps:string[]}` — picks the first available route with `endsAtDream`, else first available fallback; `steps` explains the extra steps/conditions. `route:null` when nothing remains.
- `PP.engine.strategy({domain, school, routeKey, average, maths, places:string[]}) -> {choices:Choice[], notes:string[]}` — up to 10 choices, reusing original `portfolio/level/position` logic.
  - `Choice = {id:string /* cod_aff_form */, name, city, programme, tier:"ambitious"|"aligned"|"lower-risk"|"last-resort", reasons:string[], accessRate:number|null, url, lat:number|null, lon:number|null}`
  - tier mapping: A→ambitious, C→aligned (label "Profile-aligned"), S→lower-risk, plus ≥1 "last-resort" (non-selective licence, access rate ≥ 90 %) when one exists. Never call them probabilities.
- `PP.engine.TIERS: {ambitious:{label,desc}, aligned:{...}, "lower-risk":{...}, "last-resort":{...}}`
- `PP.engine.safetyNet({domain, school, average}) -> {title, intro, sections:[{title, items:[{title, detail, url|null, verified:boolean}]}]}` — fallback schools, university degrees, parallel admissions (AST, GEI-UNIV), alternative prépa routes (cube/5/2 retry), international (from ABROAD), reorientation.
- Explorer (preserve original features): `PP.engine.matches({q, sort, home, places}) -> rows`, `PP.engine.distance(row, home) -> km|null`, `PP.engine.csv() -> string`, `PP.engine.ABROAD`, `PP.engine.COUNTRIES`, `PP.engine.abroadList({countries, domain, frenchOnly, today}) -> [{when, country, title, info, url, tag:{kind:"soon"|"ok"|"past"|"tbv", text}}]`.
- `PP.engine.SOURCE_NOTE: string` — English version of the original source/attribution paragraph.

## PP.sync (js/sync.js) — Supabase
- `PP.sync.init() -> Promise<void>`; `PP.sync.onStatus(cb)` cb(status) with status in `"signed-out"|"connecting"|"live"|"error"`
- `PP.sync.signIn(email, password)`, `PP.sync.signOut()`, `PP.sync.user -> {email}|null`
- `PP.sync.DEMO = {email, password}` — synthetic demo account (prefill the sign-in form with it).
- `PP.sync.openWorkspace() -> Promise<State>`
- `State = {dream_school, domain, route_key, unavailable_routes:string[], profile:{average, maths, subjects:[{subject,grade}], places:string[]}, wishes:Wish[]}`
- `PP.sync.saveState(partial: {dream_school?, domain?, route_key?, unavailable_routes?, profile?})`
- `PP.sync.addWish(choice: Choice) -> Promise<Wish>`, `PP.sync.removeWish(id)`; `Wish = {id, choice_id, name, city, programme, tier, url}`
- `PP.sync.logRejection(route_key, alternative_key|null)`
- `PP.sync.onRemote(cb)` cb({type:"state", state}) | ({type:"wishes", wishes}) | ({type:"rejection", route_key, alternative_key}) — fired for changes from ANY session (dedupe by comparing state).

## Design tokens
bg #F8F8F5, ink #172033, accent #635BDB, Inter (Google Fonts) / system fallback. Route treatments: primary = solid
accent line; alternative = dashed accent; fallback = dotted ink-muted; unavailable = grey line-through + "Unavailable (simulated)" label. Never colour alone.
