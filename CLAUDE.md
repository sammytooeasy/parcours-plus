# Parcours+

Site français d'orientation : l'élève choisit son école de rêve, le site propose un chemin et des vœux.
Nom provisoire. Site indépendant : ne jamais imiter l'identité de Parcoursup ni de l'État.

## État actuel
- `index.html` : tout le site (HTML, CSS, JS sans framework), Leaflet pour la carte.
- Données chargées en direct : API open data `data.enseignementsup-recherche.gouv.fr`, jeu `fr-esr-parcoursup`, session 2025.
- Domaines : commerce (prépa ECG, fac puis admission sur titre) et ingénieur (prépa scientifique, école post-bac, fac puis GEI-UNIV).
- Plusieurs lieux d'études sélectionnables, liste de toutes les licences, export CSV.
- « Sécurité / cible / ambitieux » est une règle simple, pas une probabilité.
- Testé avec des données simulées seulement : commencer par le vérifier dans un vrai navigateur.

## Études à l'étranger (v1 en place)
Section `#abroad` de `index.html` : Royaume-Uni, Pays-Bas, Belgique, Suisse, Québec. Données dans le tableau `ABROAD`, relevées le 10/12/2026.

À faire ensuite :
- Vérifier chaque ligne sur la page officielle (la source Belgique « sans quota » est un site d'information jeunesse).
- Compléter : EPFL, dates 2027 en Belgique, autres universités du Québec, coûts au Royaume-Uni et en Belgique.
- Ajouter budget, niveau de langue exigé et conditions de notes.

## Règles
- Chaque date, coût ou condition affiché a une source officielle et une date de vérification.
- Information inconnue : afficher « à vérifier », jamais une estimation.
- Utilisateurs souvent mineurs : pas de collecte de données sans nécessité ni information claire.
