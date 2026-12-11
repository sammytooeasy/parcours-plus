# Academic Intelligence Engine v2 — contrat partagé (v1, 11/12/2026)

Tous les agents codent et écrivent contre ce contrat. Langue des contenus : français. Dates : ISO `AAAA-MM-JJ`.

## Principes non négociables
- Rien d'inventé : formation, passerelle, condition, statistique, date ou source. Inconnu → `null` + statut ≠ VERIFIED.
- Un fait = une source (`source_id`). VERIFIED seulement si la source est **officielle** (site de l'établissement, du concours, de l'État, texte réglementaire, open data publique) et **applicable à l'année indiquée**.
- Un témoignage communautaire n'est jamais une preuve : il crée au mieux un enregistrement `DISCOVERED`.
- Aucune donnée personnelle (pas de pseudo, nom, lien de profil). Extraits de source ≤ 300 caractères, paraphrase de préférence.
- Pas de probabilité d'admission individuelle. Les statistiques sont historiques et datées.
- Accès : pages publiques uniquement, robots.txt respecté, ≥ 1 s entre deux requêtes au même domaine, aucun contournement (CAPTCHA, paywall, connexion). Aucun service payant.

## Statuts
`VERIFIED` (source officielle applicable) · `DISCOVERED` (identifié, pas vérifié) · `OUTDATED` (année périmée) · `CONFLICTING` (sources contradictoires) · `UNVERIFIED` (preuve insuffisante après recherche).

## Arborescence (base de connaissances versionnée par git)
```
kb/
  sources/registry-institutional.json  # sources citées par Agent 1 (ids préfixés src-i-)
  sources/registry-discovery.json      # sources citées par Agent 2 (ids préfixés src-d-)
  sources/inventory.json       # inventaire des sources accessibles / bloquées (Agent 1)
  rules/parcoursup-2027.json   # règles de campagne versionnées (Agent 1)
  pathways/<discipline>.json   # opportunités, un fichier par discipline ; chaque fichier a UN seul agent propriétaire (voir plus bas)
  institutions-institutional.json / institutions-discovery.json  # établissements cités (Agent 1 / Agent 2) ; Agent 3 fusionne et déduplique
pipeline/                      # collecte, normalisation, validation (Agent 3)
js/aie/                        # moteur : graphe, règles, optimisation (Agent 3)
supabase/migrations/003_*.sql  # schéma (Agent 3) — NON appliqué au projet distant sans accord
tests/aie/                     # tests (Agent 3)
```

## kb/sources/registry-*.json (même format pour les deux)
```json
{ "sources": [ {
  "id": "src-hec-ast-2027",                       // stable, kebab-case, unique
  "url": "https://…",
  "title": "…",
  "publisher": "HEC Paris",
  "kind": "official_institution | official_state | official_competition | open_data | regulation | community | press",
  "official": true,
  "accessed": "2026-12-11",
  "academic_year": "2027-2028 | campagne 2027 | null",
  "excerpt": "≤ 300 caractères, facultatif"
} ] }
```

## kb/rules/parcoursup-2027.json
```json
{ "campaign": 2027, "checked": "2026-12-11", "rules": [ {
  "id": "voeux-principaux-max",
  "category": "voeux | sous_voeux | apprentissage | phase_complementaire | calendrier | confirmation | reponses | internat | geographie | quotas | international | caes | nouveautes | filiere",
  "title": "…", "text": "…",
  "value": 10,                       // nombre si la règle est un compteur, sinon null
  "unit": "voeux | sous_voeux | jours | null",
  "applies_to": "tous | <type de formation> | <filière>",
  "date": null, "date_end": null,    // pour le calendrier
  "status": "VERIFIED | …",
  "source_id": "src-…", "locator": "page / section dans la source"
} ] }
```
Les règles d'une campagne précédente ne sont jamais recopiées sans re-vérification 2027 ; sinon statut `OUTDATED` ou `UNVERIFIED`.

## kb/pathways/<discipline>.json
Propriétaires : Agent 1 → `commerce-gestion`, `ingenierie`, `sciences-politiques`, `enseignement-recherche` (ENS, magistères rattachés aux ENS).
Agent 2 → `sante`, `droit`, `informatique`, `mathematiques`, `sciences`, `lettres-langues-shs`, `architecture-art-design`, `international`, `transverse`.
Disciplines : `commerce-gestion`, `ingenierie`, `sciences`, `mathematiques`, `informatique`, `sante`, `droit`, `sciences-politiques`, `lettres-langues-shs`, `architecture-art-design`, `enseignement-recherche`, `international`, `transverse` (bourses, rentrées décalées…).
```json
{ "discipline": "commerce-gestion", "opportunities": [ {
  "id": "ast-hec-grande-ecole-m1",              // stable, kebab-case, unique dans tout kb/
  "type": "admission_sur_titre | concours_externe | admission_directe_l2_l3 | passerelle_sante | double_diplome | magistere | transfert | cpge_vers_universite | but_vers_ecole | concours_candidat_libre | international_ects | apprentissage | hors_parcoursup | rentree_decalee | recherche | bourse",
  "title": "Admission sur titre en M1 du Programme Grande École",
  "summary": "1–2 phrases, factuelles",
  "from": { "level": "bac+3", "requirement": "Licence (180 ECTS) ou équivalent" },
  "to":   { "institution_id": "inst-hec-paris", "programme": "Programme Grande École", "entry_level": "M1" },
  "eligibility": [ { "text": "…", "source_id": "src-…" } ],
  "procedure":   [ { "text": "…", "source_id": "src-…" } ],
  "dates":       [ { "label": "Date limite de candidature", "date": "2027-…", "source_id": "src-…" } ],
  "cost":        { "text": "… | null", "source_id": "src-… | null" },
  "statistics":  [ { "label": "…", "value": "…", "year": 2025, "source_id": "src-…" } ],
  "academic_year": "2027-2028",
  "status": "VERIFIED",
  "provenance": "official_site | open_data | community_lead | search",
  "lead_source_id": null,                       // source communautaire qui a mené à la piste, le cas échéant
  "last_verified": "2026-12-11",
  "history": [ { "date": "2026-12-11", "change": "création" } ]
} ] }
```
Une opportunité VERIFIED a au moins une `eligibility` et une `source_id` officielle sur ses faits clés.

## kb/institutions-*.json
```json
{ "institutions": [ { "id": "inst-hec-paris", "name": "HEC Paris", "kind": "ecole_commerce | ecole_ingenieur | universite | ens | iep | grand_etablissement | etranger | autre", "country": "FR", "city": "Jouy-en-Josas", "website": "https://…", "uai": null } ] }
```

## Graphe (dérivé, construit par Agent 3)
Nœuds : `level:<terminale|bac+1|…|bac+5>`, `programme:<…>`, `inst:<id>`. Arêtes : une par opportunité (`from` → `to`) + arêtes Parcoursup (`level:terminale` → formation de l'open data). Parcours dans les deux sens (depuis le profil, depuis la cible). Chaque arête porte `opportunity_id`, `status`, `academic_year`.
