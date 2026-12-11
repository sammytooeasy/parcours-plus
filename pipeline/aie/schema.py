"""Validation (stdlib) des sorties de la pipeline et des fichiers kb/ contre docs/aie/CONTRACT.md.
Chaque validateur renvoie une liste d'erreurs (vide = valide)."""
from __future__ import annotations

import re

STATUSES = {"VERIFIED", "DISCOVERED", "OUTDATED", "CONFLICTING", "UNVERIFIED"}
OPP_TYPES = {"admission_sur_titre", "concours_externe", "admission_directe_l2_l3", "passerelle_sante", "double_diplome", "magistere",
             "transfert", "cpge_vers_universite", "but_vers_ecole", "concours_candidat_libre", "international_ects", "apprentissage",
             "hors_parcoursup", "rentree_decalee", "recherche", "bourse"}
SRC_KINDS = {"official_institution", "official_state", "official_competition", "open_data", "regulation", "community", "press"}
INST_KINDS = {"ecole_commerce", "ecole_ingenieur", "universite", "ens", "iep", "grand_etablissement", "etranger", "autre"}
KEBAB = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _req(obj, keys, where, errs):
    for k in keys:
        if k not in obj:
            errs.append(f"{where}: champ manquant « {k} »")


def validate_table(doc: dict, required_cols: list[str], min_rows: int = 1) -> list[str]:
    """Format compact {cols, rows} (comme data/formations-2025.json)."""
    errs: list[str] = []
    if not isinstance(doc, dict) or "cols" not in doc or "rows" not in doc:
        return ["table : cols/rows manquants"]
    cols, rows = doc["cols"], doc["rows"]
    for c in required_cols:
        if c not in cols:
            errs.append(f"table : colonne requise absente « {c} »")
    if len(rows) < min_rows:
        errs.append(f"table : {len(rows)} lignes < {min_rows}")
    n = len(cols)
    for i, r in enumerate(rows):
        if len(r) != n:
            errs.append(f"table : ligne {i} a {len(r)} valeurs pour {n} colonnes")
            break
    if "cod_aff_form" in cols:
        k = cols.index("cod_aff_form")
        ids = [r[k] for r in rows]
        if any(not x for x in ids):
            errs.append("table : cod_aff_form vide")
        if len(set(ids)) != len(ids):
            errs.append("table : cod_aff_form dupliqué")
    for k in ("source", "licence"):
        if k not in doc:
            errs.append(f"table : méta « {k} » manquante")
    return errs


def validate_changes(doc: dict) -> list[str]:
    errs: list[str] = []
    _req(doc, ["source", "licence", "generated", "pairs"], "changes", errs)
    for p in doc.get("pairs", []):
        _req(p, ["from", "to", "added", "removed", "changed", "summary"], f"changes[{p.get('from')}->{p.get('to')}]", errs)
    return errs


def validate_institutions_out(doc: dict) -> list[str]:
    errs: list[str] = []
    _req(doc, ["source", "licence", "institutions"], "institutions", errs)
    seen = set()
    for i in doc.get("institutions", []):
        if not i.get("id") or i["id"] in seen:
            errs.append(f"institutions : id manquant ou dupliqué {i.get('id')}")
        seen.add(i.get("id"))
    return errs


def validate_source_registry(doc: dict) -> list[str]:
    errs: list[str] = []
    for s in doc.get("sources", []):
        w = f"source {s.get('id')}"
        _req(s, ["id", "url", "title", "publisher", "kind", "official", "accessed"], w, errs)
        if s.get("kind") not in SRC_KINDS:
            errs.append(f"{w}: kind invalide {s.get('kind')}")
        if s.get("excerpt") and len(s["excerpt"]) > 300:
            errs.append(f"{w}: extrait > 300 caractères")
        if s.get("accessed") and not ISO.match(s["accessed"]):
            errs.append(f"{w}: date accessed non ISO")
    return errs


def validate_opportunity(o: dict) -> list[str]:
    errs: list[str] = []
    w = f"opportunité {o.get('id')}"
    _req(o, ["id", "type", "title", "from", "to", "status", "academic_year"], w, errs)
    if o.get("id") and not KEBAB.match(o["id"]):
        errs.append(f"{w}: id non kebab-case")
    if o.get("type") not in OPP_TYPES:
        errs.append(f"{w}: type invalide {o.get('type')}")
    if o.get("status") not in STATUSES:
        errs.append(f"{w}: statut invalide {o.get('status')}")
    if o.get("status") == "VERIFIED":
        if not o.get("eligibility"):
            errs.append(f"{w}: VERIFIED sans eligibility")
        elif not all(e.get("source_id") for e in o["eligibility"]):
            errs.append(f"{w}: VERIFIED avec eligibility sans source_id")
        if not o.get("last_verified"):
            errs.append(f"{w}: VERIFIED sans last_verified")
    return errs


def validate_pathways(doc: dict) -> list[str]:
    errs: list[str] = []
    _req(doc, ["discipline", "opportunities"], "pathways", errs)
    for o in doc.get("opportunities", []):
        errs += validate_opportunity(o)
    return errs
