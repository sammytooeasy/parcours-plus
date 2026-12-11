# Rapport de nuit — Academic Intelligence Engine v2 (11/12/2026)

Branche `feature/academic-intelligence-engine-v2`, worktree `~/hackathon/parcours-plus-aie`. Rien en production, aucune dépense, aucune migration appliquée. Page d'accueil et maquettes intactes. Tous les chiffres sont recomptés sur les fichiers (`PROGRESS.json`).

## Chiffres réels
| Indicateur | Valeur |
|---|---|
| Formations importées | 14 252 (Parcoursup 2025, copie déjà dans le dépôt) ; sessions 2020-2024 et carte 2026 **non téléchargées** (robots.txt) |
| Établissements | 4 056 dans l'open data (clé nom + ville) ; 70 dans la base de connaissances fusionnée (17 avec UAI) |
| Sources citées (kb) | 149 (70 institutionnelles, 79 découverte) ; SOURCES.csv : 128 lignes, dont 22 bloquées |
| Passerelles VERIFIED | **123** distinctes (86 pour la rentrée 2027, 37 vérifiées pour 2025-2026/2026-2027 → « à reconfirmer pour 2027 ») |
| Pistes non établies | 24 : 12 OUTDATED, 5 UNVERIFIED, 5 DISCOVERED, 2 CONFLICTING |
| Règles Parcoursup 2027 | 61 : 37 VERIFIED, 12 UNVERIFIED, 11 OUTDATED, 1 CONFLICTING |
| Graphe | 214 nœuds, 329 arêtes : 167 VERIFIED, 132 structurelles, 17 OUTDATED, 6 DISCOVERED, 5 UNVERIFIED, 2 CONFLICTING |
| Établissements couverts par une passerelle vérifiée | 57 |

## Couverture par discipline (VERIFIED / total)
commerce-gestion 25/29 · ingénierie 16/20 · international 13/13 · santé 12/14 · transverse 12/15 · sciences-politiques 9/10 · lettres-langues-SHS 8/9 · informatique 6/6 · sciences 6/6 · droit 5/9 · enseignement-recherche 4/7 · mathématiques 4/4 · architecture-art-design 3/5.

Types vérifiés : admission sur titre 32, transferts 14, doubles diplômes 14, admissions directes L2/L3 12, passerelles santé 12, concours externes 10, hors Parcoursup 7, magistères 6, BUT → école 3, bourses 3, CPGE → université 3, autres 7.

## Construit
- `pipeline/aie/` : collecte déterministe, Python sans dépendance. Comprend une file SQLite avec statuts (PENDING/RUNNING/COMPLETED/FAILED/BLOCKED/VERIFIED), des points de reprise, un cache avec détection des changements, un débit limité par domaine, le respect de Retry-After, un backoff exponentiel, des plafonds (durée, requêtes, volume, disque), la lecture de robots.txt, des journaux JSONL et un arrêt propre.
- `kb/` : les règles 2027, 13 fichiers de passerelles, les registres de sources et les établissements, au format de `docs/aie/CONTRACT.md`.
- `js/aie/` :
  - `graph.js` : parcours dans les deux sens, chemins alternatifs, uniquement par des arêtes vérifiées par défaut.
  - `rules.js` : valide les listes de vœux avec les seules règles VERIFIED, sans aucun nombre codé en dur.
  - `optimizer.js` : 10 vœux répartis en catégories dynamiques. Le score de pertinence n'est pas une probabilité d'admission. Le filet de sécurité reste dans le domaine visé, ce qui corrige le bug de la licence de théologie.
- `supabase/migrations/003_academic_kb.sql` : 18 tables, RLS partout, lecture publique des seules données vérifiées, aucune écriture par les utilisateurs. **Non appliquée.**
- Communauté : 392 requêtes FR/EN (`research/queries/`), audit Reddit, connecteur Reddit désactivé et testé.
- Skill `.claude/skills/academic-research`, doc `docs/aie/ARCHITECTURE.md`, carte des règles `docs/aie/parcoursup-2027.md`.

## Tests
- `node --test tests/` : 51/51 OK (16 existants + 35 AIE, dont 14 destinations : HEC, ESSEC, ESCP, Polytechnique, ENS Paris-Saclay, ENS Ulm, Dauphine, Sciences Po, médecine, droit, informatique, mathématiques, architecture, international).
- `python3 -m unittest discover -s pipeline -p "test_*.py"` : 44 OK.
- Revue de code (Claude, lecture seule ; Codex bloqué) : 10 constats (`logs/code-review.md`). Les 2 graves sont corrigés avec un test. Les 8 autres sont listés dans NEXT_STEPS.

## Sources bloquées et erreurs
Le détail est dans `BLOCKED.md`. Les blocages qui comptent le plus :
- robots.txt du portail open data du ministère (`/api/`) et de `static.data.gouv.fr` (`/resources`) ;
- pages HTML de parcoursup.gouv.fr, Légifrance, Onisep, education.gouv.fr ;
- unige.ch, arts-et-metiers.fr ;
- Reddit (aucune requête faite).

L'agent données a fait une dizaine d'appels exploratoires à `/api/` avant d'avoir lu le robots.txt ; rien n'a été conservé. Une limite d'usage a interrompu les agents environ deux heures pendant la nuit (reprise à 05:01 UTC).

## Limites
- Les plafonds de sous-vœux (20), les vœux multiples et les regroupements hors plafond restent UNVERIFIED pour 2027 : les pages Parcoursup sont inaccessibles aux robots.
- Seule la session 2025 est présente, donc pas encore de comparaison entre campagnes.
- Le budget et la durée sont absents de l'open data : l'optimiseur ne les utilise pas.
- 37 passerelles sont vérifiées pour une année antérieure à la rentrée 2027 et marquées « à reconfirmer pour 2027 ».
- Rien n'est encore branché dans l'interface : le moteur est prêt, mais l'espace élève utilise toujours `js/orientation.js`.

## Décisions pour toi
Voir `DECISIONS.md` :
- robots.txt (téléchargement manuel ou exception) ;
- Onisep (licence ODbL) ;
- application de la migration 003 ;
- Reddit (accord ou recherche manuelle) ;
- dossier autorisé pour Codex ;
- affichage « à reconfirmer pour 2027 » ;
- push via la CLI gh.
