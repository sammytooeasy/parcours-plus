# Audit d'accès à Reddit (Parcours+ AIE) — 2026-12-11

## Sources effectivement lues
- Data API Terms : https://redditinc.com/policies/data-api-terms (lu le 2026-12-11 ; mention « Effective June 19, 2023. Last Revised July 20, 2026 »).
- robots.txt de Reddit : https://www.reddit.com/robots.txt (lu ; le bloc `User-agent: *` est suivi de `Disallow: /` ; le fichier renvoie vers la Public Content Policy et r/reddit4researchers « pour la recherche et l'usage non commercial »).
- NON lues (HTTP 403 pour notre client) : Public Content Policy (https://support.reddithelp.com/hc/en-us/articles/26410290525844-Public-Content-Policy) et le wiki Data API (https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki). Les limites de débit chiffrées et la procédure d'approbation actuelle n'ont donc PAS été vérifiées ici : ne pas les citer sans lecture humaine.

## Ce que disent les Data API Terms (paraphrase)
- §3.1 : Reddit peut facturer l'accès ; pour un usage commercial, une recherche au-delà des limites de débit, ou tout usage non expressément permis, un accord distinct avec Reddit est requis.
- §3.2 : interdit de tirer des revenus de l'usage des Data APIs, « for direct commercial or monetary gain », sans approbation écrite expresse de Reddit ; interdit de conserver des données au-delà du cas d'usage approuvé (suppression immédiate de ce qui n'est pas nécessaire).
- §2.8 : accès uniquement avec les identifiants fournis (OAuth), sans masquer l'user-agent ni l'identité.
- §2.9 : Reddit fixe et applique des limites (requêtes, utilisateurs) à sa discrétion.
- §2.5 / §3.2 : retraits de contenu à relayer ; pas d'entraînement de modèles ML/IA sur le User Content sans permission des ayants droit.
- À la fin de l'accès : suppression du contenu mis en cache.

## Conclusion
Parcours+ est un produit à visée commerciale. Une collecte automatisée de Reddit n'est PAS autorisée sans accord spécifique écrit de Reddit (§3.1/§3.2). Le scraping de reddit.com / old.reddit.com est de plus exclu par robots.txt (`Disallow: /`). Décision : le connecteur reste DÉSACTIVÉ ; aucune requête n'a été envoyée à l'API ; tant qu'aucun accord n'existe, Reddit n'est exploité que par recherche manuelle humaine (ci-dessous), jamais comme preuve.

## Procédure de recherche manuelle (humain)
1. Chercher dans un navigateur normal, sans automatisation ni extension de collecte, avec les requêtes de `queries.json` (ex. « passerelle kiné » + « reddit »).
2. Lire à l'écran. Ne pas copier de publication ni de commentaire.
3. Noter dans un tableur interne UNIQUEMENT : sujet (ex. « admission en 2e année IFMK »), piste (nom de la formation / du dispositif à vérifier), URL de la page, date de consultation, mots-clés du titre.
4. Ne jamais noter : pseudos, extraits de messages, captures d'écran, liens de profils, informations sur des mineurs.
5. Créer ensuite un enregistrement `DISCOVERED` avec `lead_source_id` (source `kind: community`, URL + titre générique) et chercher la preuve officielle ; un témoignage n'est jamais une preuve.
6. Respecter toute demande de retrait.

## Si un accord était obtenu
Renseigner REDDIT_CONNECTOR_ENABLED=1, REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, REDDIT_USER_AGENT dans l'environnement (jamais dans un fichier) ; lancer d'abord `--dry-run` ; stocker seulement {subreddit, hash du post_id, mots-clés du titre, sujet, url}.
