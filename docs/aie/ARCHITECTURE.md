# AIE v2 : architecture (Agent 3)

## Flux de données
```
sources officielles (data.gouv.fr API, open data MESR, ...)           kb/pathways, kb/rules, kb/sources (agents de recherche)
        |  pipeline/aie (file SQLite, HTTP poli)                                   |
        v                                                                          v
data/raw/ (non versionné) --normalise--> data/opendata/*.json --graph_build--> kb/graph/graph.json + kb/institutions.json
                                                                                   |
                          js/aie/{graph,rules,optimizer,targets}.js  <------------+  (+ data/formations-2025.json, kb/rules/parcoursup-2027.json)
```

## Pipeline (`pipeline/aie/`, Python 3.12 stdlib)
- `jobqueue.py` : SQLite `pipeline/state/queue.db` (git-ignoré). Statuts PENDING, RUNNING, COMPLETED, FAILED, BLOCKED, VERIFIED ; dédoublonnage par id ; dépendances ; bail (RUNNING périmé -> PENDING) ; backoff via `not_before` ; `max_attempts`.
- `httpclient.py` : registre `pipeline/sources.json` (toute URL hors registre est refusée), robots.txt (aucune exception, redirections revérifiées), >= 1,5 s par domaine, Retry-After, backoff exponentiel + jitter, cache conditionnel ETag/Last-Modified + SHA-256, plafonds de taille.
- `runner.py` : boucle avec plafonds de run (`--max-minutes`, `--max-requests`, `--max-bytes`, `--disk-cap`), arrêt propre SIGTERM/SIGINT (le job en cours est relâché), validation des sorties (`schema.py`) -> VERIFIED.
- `handlers.py`, `normalise.py`, `seed.py` : jobs data.gouv.fr (métadonnées + licence avant téléchargement), exports ODS, normalisation Parcoursup/catalogue/établissements/RNCP, différences entre sessions.
- Journaux : `research/overnight/logs/pipeline-*.jsonl`. Inventaire : `research/overnight/SOURCES.csv` (`report`).
- `graph_build.py` : fusion des établissements (`kb/institutions.json`), graphe (`kb/graph/graph.json`) avec rapport de validation (orphelins, non vérifiés, doublons) et fraîcheur des arêtes.

## Utilisation
```
python3 -m pipeline.aie run --max-minutes 30 [--refresh] [--retry-failed]
python3 -m pipeline.aie status | report | retry-failed
python3 -m pipeline.aie.graph_build            # relançable à chaque évolution de kb/
python3 -m unittest discover -s pipeline -p "test_*.py"
node --test tests/
```
Exports ODS bloqués par robots.txt : un humain peut déposer le JSON dans `data/raw/ods/<dataset_id>.json` (ou le zip RNCP dans `data/raw/datagouv/<slug>/`), puis relancer `run` : les jobs réutilisent le fichier local, sans réseau.

## Moteur (`js/aie/`, `window.PP.aie`, chargeable dans Node via vm)
- `graph.js` : chemins depuis un niveau vers une cible, k plus courts chemins (Yen), sens inverse (`entryPoints`), `onlyVerified` (défaut vrai). Chaque chemin porte `freshness` (`current` / `reconfirm` / `not_verified`) : un fait VERIFIED pour une année antérieure à 2027 est affiché « vérifié pour <année>, à reconfirmer pour 2027 ».
- `rules.js` : valide une liste de vœux contre `kb/rules/parcoursup-2027.json`. Aucun nombre en dur ; seules les règles VERIFIED produisent des violations, les autres sont listées dans `unchecked`.
- `targets.js` : profils de cibles (heuristique de présentation, sans fait d'admission).
- `optimizer.js` : sélection de vœux sous contraintes. Score de pertinence stratégique (documenté en tête du fichier) : **ce n'est pas une probabilité d'admission**. Répartition Ambition / Cœur / Alternatives / Filet déduite, sans quota ; filet toujours dans le domaine de la cible (option `widenSafetyGeography` pour élargir la géographie seulement).

## Base de données
`supabase/migrations/003_academic_kb.sql` : 18 tables, RLS partout, lecture publique des seules lignes VERIFIED, aucune écriture anon/authenticated, additif. **Non appliquée** à un projet distant.

## Limites
- ODS (`/api/`) et `static.data.gouv.fr/resources` sont interdits par leur robots.txt : sessions 2020-2024, catalogue 2026 et RNCP attendent une décision du propriétaire. La session 2025 vient de la copie versionnée `data/formations-2025.json` (colonnes partielles, sans UAI).
- Onisep : licence ODbL (partage à l'identique), non ingéré. CTI/CEFDG : pas de jeu structuré ouvert.
- Pas de budget, durée ni coût dans l'open data actuel : ces composantes du score sont indisponibles (retirées, jamais inventées).
- Le niveau scolaire (A/C/S) reprend la règle simple de `js/engine.js` (mentions des admis 2025) ; ce n'est pas une probabilité.
