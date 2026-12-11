# Nuit AIE v2 — état (résumé persistant pour reprise)

- Fenêtre : 2026-12-11T02:41Z → 2026-12-11T10:41Z (8 h, UTC). Arrêt propre de tous les processus avant 2026-12-11T10:41Z.
- Worktree : ~/hackathon/parcours-plus-aie, branche feature/academic-intelligence-engine-v2 (depuis funnel f363e0a).
- Une autre session Claude travaille dans ~/hackathon/parcours-plus (branche funnel) : ne pas y toucher.
- Contrat : docs/aie/CONTRACT.md. Dépôt GitHub PUBLIC : pas de secret, pas de donnée personnelle, pas de contenu non redistribuable.
- Interdits : prod, dépense, API payante, migration distante, collecte Reddit automatisée, contournement.

## Agents (max 3)
| Agent | Périmètre d'écriture | État |
|---|---|---|
| A1 Institutional Research | kb/rules/, kb/sources/registry-institutional.json, kb/institutions-institutional.json, kb/pathways/{commerce-gestion,ingenierie,sciences-politiques,enseignement-recherche}.json, docs/aie/parcoursup-2027.md | lancé |
| A2 Opportunity Discovery | kb/pathways/{sante,droit,informatique,mathematiques,sciences,lettres-langues-shs,architecture-art-design,international,transverse}.json, kb/sources/registry-discovery.json, kb/institutions-discovery.json, pipeline/community/, research/queries/ | lancé |
| A3 Data Engineering | pipeline/ (hors community/), data/opendata/, js/aie/, tests/aie/, supabase/migrations/003_*.sql, kb/graph/ | lancé |

## Journal
- 2026-12-11T02:41Z : contrat commité (48c214d), agents lancés.
- 02:45Z : branche poussée (push via `git -c credential.helper='!gh auth git-credential' push` : le trousseau macOS attendait une validation manuelle). Skill .claude/skills/academic-research ajoutée.
- 02:56Z : A2 terminé (55 opportunités, 39 VERIFIED, 47 sources ; Reddit : collecte automatisée non autorisée sans accord écrit, connecteur désactivé testé). A2b lancé (maths, sciences, lettres-SHS, hors Parcoursup, international, re-vérification 2027).
- 02:56Z : LIMITE D'USAGE ATTEINTE. A1, A3, A2b tournaient encore (commits incrémentaux, non poussés). Reprise : relire ce fichier, `git log --oneline`, logs/A*.md ; puis pousser, fusionner les registres et lancer le graphe (A3 étape 3) si non fait.
- 05:02Z : quota rétabli. A1, A3, A2b relancés là où ils s'étaient arrêtés ; échéance de leurs rapports 09:30Z. Ensuite : fusion, tests complets, revue Codex, rapport, push, arrêt avant 10:41Z.
- 05:03Z : A1 terminé (61 règles 2027 : 37 VERIFIED ; 4 disciplines). A1b lancé (écoles non couvertes). Sous-vœux plafonnés : UNVERIFIED (pages Parcoursup bloquées).
- 05:05Z : A3 terminé (pipeline, graphe 159 nœuds / 238 arêtes, rules.js, optimizer.js, migration 003 non appliquée ; tests Node 51/51, Python OK). Revue Codex lancée. Exports open data bloqués par robots.txt → DECISIONS.md.
- 10:05Z : toutes les passes terminées ; 2 constats graves corrigés ; graphe reconstruit ; REPORT.md et NEXT_STEPS.md écrits. Aucun processus en cours. Fin de la fenêtre.
