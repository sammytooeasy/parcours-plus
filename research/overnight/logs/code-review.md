# Revue de code AIE v2 (Claude, lecture seule) — 11/12/2026

La revue Codex n'a pas pu tourner (script protégé limité à certains dossiers). Revue statique, pas d'exécution.

## Critique / haute
1. `pipeline/aie/graph_build.py:153-154, 180-183, 225-227` — une opportunité invalide devient quand même une arête VERIFIED ; `main()` renvoie 0. `schema.validate_opportunity` n'exige pas `last_verified`. Correctif : sauter ou rétrograder en UNVERIFIED, exiger last_verified, code de sortie non nul.
2. `supabase/migrations/003_academic_kb.sql:56, 175, 419` — contrainte de statut avec 'VERIFIED' en double, sans STRUCTURAL ni DISCOVERED ; défaut 'VERIFIED' sur pathway_edges. Correctif : liste complète, défaut UNVERIFIED/DISCOVERED.

## Moyenne
3. `jobqueue.py:159-161` + `runner.py:70-78` — le run s'arrête tôt (« queue-empty ») quand une tâche dépendante attend une tâche en retry.
4. `httpclient.py:166-171` — robots.txt en 401/403/429 traité comme « tout autorisé ». Correctif : 401/403 → tout interdit, 429 → RetryLater.
5. `jobqueue.py:55-61` — une tâche qui fait planter le processus est remise en file sans fin ; `runner.py:120-127` marque COMPLETED avant validation du schéma.
6. `optimizer.js:122-143` — bonus de graphe et composante « réorientation » ne peuvent jamais s'activer (nœuds programme sans arête sortante).
7. `003_academic_kb.sql:398-401` — versions de règles lisibles publiquement même si l'instantané n'était pas VERIFIED ; eligibility/competitions lisibles sans vérifier le parcours parent.
8. `targets.js:44, 52` — alias sans limites de mot (`ucl` capte « nucléaire », `pass` capte « compass »).

## Faible
9. `optimizer.js:115` — `nWishes` non validé (NaN/négatif → 0 vœu avec ok:true).
10. `optimizer.js:152-153, 237` — « Filet de sécurité » attribué sur un seuil plus bas que `isSecure` (taux ≥ 85 %).

## Vérifié correct
rules.js (seules les règles VERIFIED s'appliquent, aucun nombre codé en dur) ; score marqué `isAdmissionProbability: false` ; filet dans le domaine ; graph.js `onlyVerified` par défaut, cycles gérés ; SQL sans écriture anon/authenticated, RLS partout, additif ; pipeline : HTTPS seulement, robots imposé, plafonds, arrêt propre.
