# Parcours+

Site français d'orientation : l'élève choisit son école de rêve, le site propose un chemin et des vœux.
Nom provisoire. Site indépendant : ne jamais imiter l'identité de Parcoursup ni de l'État.

## État actuel (branche `funnel`)
- Site statique sans build, tout en français, thème clair/sombre. Trois pages :
  - `index.html` : accueil sur un écran (mur de logos, étoiles filantes, panneau de verre, tarifs en fenêtre).
  - `connexion.html` + `js/auth.js` : connexion, inscription (cases âge/accord parental et données), mot de passe oublié. Supabase Auth.
  - `app.html` + `js/app.js` : espace élève, connexion obligatoire. Questionnaire (8 questions), 10 vœux, conseils, calendrier 2027, compte.
- `js/orientation.js` : catégories, sélection des vœux sur toutes les formations, règles Parcoursup 2027, conseils par voie (testé : `tests/orientation.test.mjs`).
- `js/engine.js` : chemins vers une école de rêve (commerce, ingénieur), GEI-UNIV, étranger, lecture de bulletin.
- `js/sky.js` : thème, logos qui dérivent, étoiles filantes. `js/sync.js` : Supabase (projet, vœux, temps réel, suppression du compte via `public.delete_my_account()`).
- Données : `data/formations-2025.json` (14 252 formations, open data 2025), reconstruit par `scripts/build-formations.py`.
- Logos : `assets/logos/credits.json` (licence et auteur par fichier), ajoutés par `scripts/fetch-logos.py` (Wikidata P154, libellé vérifié).
- « Ambitieux / dans ton profil / plus sûr » est une règle simple, pas une probabilité.
- Pas d'IA : la description libre est lue par mots-clés. Une IA demande l'accord de l'utilisateur (clé payante, données de mineurs).
- Abonnement Premium affiché « prix prévu, offert pendant le lancement » : aucun paiement en place.

## Études à l'étranger (v1 en place)
Tableau `ABROAD` de `js/engine.js` : Royaume-Uni, Pays-Bas, Belgique, Suisse, Québec, relevé le 10/12/2026.

À faire ensuite :
- Vérifier chaque ligne sur la page officielle (la source Belgique « sans quota » est un site d'information jeunesse).
- Compléter : EPFL, dates 2027 en Belgique, autres universités du Québec, coûts au Royaume-Uni et en Belgique.
- Ajouter budget, niveau de langue exigé et conditions de notes.

## Règles
- Chaque date, coût ou condition affiché a une source officielle et une date de vérification.
- Information inconnue : afficher « à vérifier », jamais une estimation.
- Utilisateurs souvent mineurs : pas de collecte de données sans nécessité ni information claire.
