"""Jobs initiaux (idempotent : les ids existants sont ignorés)."""
from __future__ import annotations

from . import normalise as N
from .jobqueue import JobQueue

BASE = "voeux-de-poursuite-detudes-et-de-reorientation-dans-lenseignement-superieur-et-reponses-des-etablissements"
# Identifiants data.gouv.fr (pour la licence) et ODS (pour l'export) de chaque session.
SESSIONS = {
    "2025": ("fr-esr-parcoursup", f"parcoursup-2025-{BASE}"),
    "2024": ("fr-esr-parcoursup_2024", f"parcoursup-2024-{BASE}"),
    "2023": ("fr-esr-parcoursup_2023", f"parcoursup-2023-{BASE}-1"),
    "2022": ("fr-esr-parcoursup_2022", f"parcoursup-2022-{BASE}-2"),
    "2021": ("fr-esr-parcoursup_2021", f"parcoursup-2021-{BASE}-3"),
    "2020": ("fr-esr-parcoursup_2020", f"parcoursup-2020-{BASE}"),
}
CATALOGUE = ("fr-esr-cartographie_formations_parcoursup", "cartographie-des-formations-parcoursup")
INSTITUTIONS = ("fr-esr-principaux-etablissements-enseignement-superieur", "principaux-etablissements-denseignement-superieur")
RNCP_SLUG = "repertoire-national-des-certifications-professionnelles-et-repertoire-specifique"


def seed(q: JobQueue) -> int:
    n = 0
    add = lambda *a, **k: q.add(*a, **k)  # noqa: E731
    for session, (ods_id, slug) in SESSIONS.items():
        n += add(f"dg-meta-{ods_id}", "dg_meta", "datagouv-api", {"slug": slug}, priority=10)
        n += add(f"ods-export-{ods_id}", "ods_export", "ods-esr", {"dataset_id": ods_id, "select": N.SELECT_FIELDS},
                 depends_on=[f"dg-meta-{ods_id}"], priority=20)
        n += add(f"norm-formations-{session}", "norm_parcoursup", None,
                 {"session": session, "dataset_id": ods_id, "export_job": f"ods-export-{ods_id}", "meta_job": f"dg-meta-{ods_id}"},
                 depends_on=[f"ods-export-{ods_id}", f"dg-meta-{ods_id}"], priority=30)
    cid, cslug = CATALOGUE
    n += add(f"dg-meta-{cid}", "dg_meta", "datagouv-api", {"slug": cslug}, priority=10)
    n += add(f"ods-export-{cid}", "ods_export", "ods-esr",
             {"dataset_id": cid, "select": N.CATALOGUE_SELECT, "where": 'annee="2025" OR annee="2026" OR annee="2027"'},
             depends_on=[f"dg-meta-{cid}"], priority=20)
    n += add("norm-catalogue", "norm_catalogue", None, {"dataset_id": cid, "years": ["2026", "2027"], "export_job": f"ods-export-{cid}",
             "meta_job": f"dg-meta-{cid}"}, depends_on=[f"ods-export-{cid}", f"dg-meta-{cid}"], priority=30)
    iid, islug = INSTITUTIONS
    n += add(f"dg-meta-{iid}", "dg_meta", "datagouv-api", {"slug": islug}, priority=10)
    n += add(f"ods-export-{iid}", "ods_export", "ods-esr", {"dataset_id": iid}, depends_on=[f"dg-meta-{iid}"], priority=20)
    n += add("import-repo-formations-2025", "import_repo_formations", None, {"session": "2025", "path": "data/formations-2025.json"}, priority=5)
    n += add("norm-institutions", "norm_institutions", None, {"session": "2025", "dataset_id": iid},
             depends_on=["import-repo-formations-2025"], priority=40)
    n += add("build-changes", "build_changes", None, {"detail_to": "2025", "catalogue_base": "2025"},
             depends_on=["norm-formations-2024", "norm-formations-2025"], priority=50)
    # RNCP (France Compétences) : fichier statique data.gouv.fr
    n += add("dg-meta-rncp", "dg_meta", "datagouv-api", {"slug": RNCP_SLUG, "resource_regex": r"^export-fiches-csv-\d{4}-\d{2}-\d{2}\.zip$"}, priority=15)
    n += add("dg-download-rncp", "dg_download", "datagouv-static", {"max_bytes": 100_000_000}, depends_on=["dg-meta-rncp"], priority=25)
    n += add("norm-rncp", "norm_rncp", None, {}, depends_on=["dg-download-rncp"], priority=35)
    # Onisep : licence ODbL (partage à l'identique) -> vérifiée puis BLOCKED
    for slug in ("ideo-metiers-onisep", "ideo-nomenclature-onisep-domaines-et-sous-domaines"):
        n += add(f"dg-meta-onisep-{slug[:30]}", "dg_meta", "datagouv-api", {"slug": slug}, priority=15)
    n += add("cti-ingenieurs", "declare_blocked", None, {"reason": "Aucun jeu structuré ouvert identifié (listes HTML du site cti-commission.fr, pas d'export ni de licence de réutilisation affichée) : non collecté ; les écoles d'ingénieurs viennent des sources institutionnelles (kb/)."}, priority=60)
    n += add("cefdg-visas-grades", "declare_blocked", None, {"reason": "Aucun jeu structuré ouvert identifié pour les visas/grades CEFDG (listes en PDF sur le site du ministère, robots.txt restrictif) : non collecté ; voir kb/ pour les vérifications manuelles."}, priority=60)
    return n
