# Parcours+

**Rethinking French Higher Education.** Same talent. Different access to information.

Live: https://parcours-plus-psi.vercel.app

Parcoursup is France's national higher education admissions platform (broadly France's equivalent of UCAS, though the two systems work differently). Students from privileged networks often know alternative admission pathways that others never discover. Parcours+ turns a school report and a dream institution into a personalised roadmap: primary route, documented alternative routes, a safety net, and a "Simulate a rejection" GPS that reroutes while keeping the dream as the destination.

Built for France. Designed for the world. Independent: not affiliated with Parcoursup or the French government. Never a guarantee of admission.

## Supabase
- **Postgres + Row Level Security**: workspaces, members (student / adviser), strategies, wishlist items, rejection events (`supabase/migrations`). Members-only policies via a security-definer `private.is_member()`; nothing readable by `anon`.
- **Auth**: email + password (demo student and demo adviser accounts).
- **Realtime**: `postgres_changes` sync a student's roadmap, wishlist and simulated rejections live to their adviser's session.

## Stack
Static HTML/CSS/JS (no build), supabase-js v2, Leaflet, pdf.js. Programme data is loaded live from the official open-data API `fr-esr-parcoursup` (session 2025, data.enseignementsup-recherche.gouv.fr).

## Honesty rules
- Report analysis is transparent rule-based parsing in the browser, **not AI**. Reports are never uploaded or stored; the demo uses a synthetic report.
- No admission probabilities. Unverified information is labelled "To be verified". Institutions without documented pathways only show official programme data.

## Run locally
```
python3 -m http.server 8765
node --test tests/          # engine tests
bash tests/supabase-live.sh # live RLS checks (publishable key only)
```
