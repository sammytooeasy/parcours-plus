"""Gestionnaires de jobs. Chaque gestionnaire reçoit (job, ctx) et renvoie un dict `result`.

Exceptions : Blocked -> BLOCKED (licence, robots, registre) ; RetryLater -> replanifié ; FetchError -> FAILED ;
BudgetExceeded -> le job est relâché et le run s'arrête.
Un résultat peut contenir `outputs: [{"path", "schema"}]` : le runner les valide puis passe le job en VERIFIED.
Le contenu téléchargé est traité comme une donnée non fiable : uniquement json/csv/zip analysés, jamais exécuté.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlencode

from . import normalise as N
from .config import MAX_OUTPUT_BYTES
from .httpclient import Blocked, FetchError, Fetcher

ALLOWED_LICENCES = {"lov2", "fr-lo", "etalab-2.0", "lov1"}  # Licence Ouverte / Open Licence (Etalab), identifiants data.gouv.fr
DG_API = "https://www.data.gouv.fr/api/1/datasets/"
ODS_API = "https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/"


@dataclass
class Ctx:
    fetcher: Fetcher
    queue: object
    raw_dir: Path
    out_dir: Path
    today: str
    refresh: bool = False


def _today_saved(ctx: Ctx) -> str:
    y, m, d = ctx.today.split("-")
    return f"{d}/{m}/{y}"


def _write_json(path: Path, doc: dict) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(data) > MAX_OUTPUT_BYTES:
        raise FetchError(f"sortie {path.name} > 25 Mo ({len(data)} octets)")
    path.write_bytes(data)
    return len(data)


def _dep_result(ctx: Ctx, job: dict, key: str | None = None) -> dict:
    ids = job["depends_on"] if key is None else [key]
    for i in ids:
        r = ctx.queue.get(i)
        if r and r["result"]:
            return r["result"]
    return {}


# --- data.gouv.fr ----------------------------------------------------------------------------
def dg_meta(job, ctx: Ctx) -> dict:
    """Métadonnées d'un jeu data.gouv.fr + contrôle de licence avant tout téléchargement."""
    p = job["params"]
    dest = ctx.raw_dir / "datagouv" / f"{p['slug']}.meta.json"
    ctx.fetcher.fetch(f"{DG_API}{p['slug']}/", dest, force=True)
    meta = json.loads(dest.read_text(encoding="utf-8"))
    lic = meta.get("license")
    res = {"slug": p["slug"], "title": meta.get("title"), "licence": lic, "url": meta.get("page"),
           "last_modified": meta.get("last_modified"), "organization": (meta.get("organization") or {}).get("name"),
           "n_resources": len(meta.get("resources", []))}
    if lic not in ALLOWED_LICENCES:
        raise Blocked(f"licence « {lic} » : réutilisation soumise à conditions (partage à l'identique / non précisée), non ingéré sans décision du propriétaire")
    if p.get("resource_regex"):
        rx = re.compile(p["resource_regex"])
        cands = sorted((r for r in meta.get("resources", []) if rx.search(r.get("title") or r.get("url", ""))), key=lambda r: r.get("title") or "")
        if not cands:
            raise FetchError("aucune ressource ne correspond à resource_regex")
        r = cands[-1]  # le titre contient la date ISO : la dernière est la plus récente
        res["resource"] = {"url": r["url"], "title": r.get("title"), "filesize": r.get("filesize"), "format": r.get("format")}
    return res


def dg_download(job, ctx: Ctx) -> dict:
    dep = _dep_result(ctx, job)
    r = dep.get("resource")
    if not r:
        raise FetchError("dépendance sans ressource")
    name = re.sub(r"[^A-Za-z0-9._-]", "_", r.get("title") or "resource")
    dest = ctx.raw_dir / "datagouv" / dep["slug"] / name
    if dest.exists() and not ctx.refresh:  # fichier placé à la main par un humain, ou déjà téléchargé
        data = dest.read_bytes()
        return {"path": str(dest), "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "from_cache": True, "changed": False,
                "licence": dep["licence"], "slug": dep["slug"], "resource_title": r.get("title"), "origin": "fichier local"}
    resp = ctx.fetcher.fetch(r["url"], dest, max_bytes=job["params"].get("max_bytes"), force=ctx.refresh)
    return {"path": str(dest), "bytes": resp.bytes, "sha256": resp.sha256, "from_cache": resp.from_cache, "changed": resp.changed,
            "licence": dep["licence"], "slug": dep["slug"], "resource_title": r.get("title")}


# --- ODS : exports (robots.txt interdit /api/ aux robots : voir sources.json) -------------------
def ods_export(job, ctx: Ctx) -> dict:
    """Réutilise un export déjà présent dans data/raw/ods/ (placé à la main par un humain) ; sinon tente le téléchargement,
    que robots.txt peut refuser (job BLOCKED)."""
    p = job["params"]
    dest = ctx.raw_dir / "ods" / f"{p['dataset_id']}.json"
    if dest.exists() and not ctx.refresh:
        data = dest.read_bytes()
        return {"path": str(dest), "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "origin": "fichier local"}
    q = {"limit": "-1"}
    if p.get("select"):
        q["select"] = ",".join(p["select"])
    if p.get("where"):
        q["where"] = p["where"]
    resp = ctx.fetcher.fetch(f"{ODS_API}{p['dataset_id']}/exports/json?{urlencode(q)}", dest, force=ctx.refresh)
    return {"path": str(dest), "bytes": resp.bytes, "sha256": resp.sha256, "origin": "telechargement", "changed": resp.changed}


def _load_records(path: str) -> list[dict]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise FetchError("export JSON attendu : liste d'enregistrements")
    return data


def norm_parcoursup(job, ctx: Ctx) -> dict:
    p = job["params"]
    dep = _dep_result(ctx, job, p["export_job"])
    meta = _dep_result(ctx, job, p["meta_job"])
    records = _load_records(dep["path"])
    doc = N.normalise_parcoursup(records, p["session"], {"dataset_id": p["dataset_id"], "licence": f"Licence Ouverte v2.0 (Etalab) [data.gouv.fr : {meta.get('licence')}]",
                                                       "url": f"https://data.enseignementsup-recherche.gouv.fr/explore/dataset/{p['dataset_id']}/",
                                                       "saved": _today_saved(ctx), "sha256": dep.get("sha256")})
    out = ctx.out_dir / f"formations-{p['session']}.json"
    size = _write_json(out, doc)
    return {"rows": len(doc["rows"]), "bytes": size, "outputs": [{"path": str(out), "schema": "table"}]}


def import_repo_formations(job, ctx: Ctx) -> dict:
    """Session 2025 depuis la copie versionnée data/formations-2025.json (export open data fait en amont par le projet).
    Colonnes absentes de cette copie (cod_uai, volumes, etc.) = null. N'écrase jamais une sortie construite depuis l'export complet."""
    p = job["params"]
    out = ctx.out_dir / f"formations-{p['session']}.json"
    if out.exists() and json.loads(out.read_text(encoding="utf-8")).get("raw_sha256"):
        return {"rows": None, "skipped": "sortie issue de l'export complet déjà présente"}
    src = Path(p["path"]) if Path(p["path"]).is_absolute() else ctx.raw_dir.parents[1] / p["path"]
    raw = src.read_bytes()
    d = json.loads(raw)
    idx = {c: i for i, c in enumerate(d["cols"])}
    rows = [[(r[idx[c]] if c in idx else None) for c in N.PARCOURSUP_COLS] for r in d["rows"]]
    doc = {"source": f"Open data Parcoursup, session {p['session']} (MESR) - copie du dépôt, colonnes partielles", "dataset_id": "fr-esr-parcoursup",
           "licence": "Licence Ouverte v2.0 (Etalab)", "session": p["session"], "url": "https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-parcoursup/",
           "saved": d.get("saved") or _today_saved(ctx), "origin": "repo-copy:data/formations-2025.json", "raw_sha256": None,
           "cols": N.PARCOURSUP_COLS, "rows": rows}
    size = _write_json(out, doc)
    return {"rows": len(rows), "bytes": size, "sha256_source": hashlib.sha256(raw).hexdigest(), "outputs": [{"path": str(out), "schema": "table"}]}


def norm_catalogue(job, ctx: Ctx) -> dict:
    p = job["params"]
    dep = _dep_result(ctx, job, p["export_job"])
    meta = _dep_result(ctx, job, p["meta_job"])
    records = _load_records(dep["path"])
    outputs, rows = [], {}
    for year in p["years"]:
        doc = N.normalise_catalogue(records, year, {"dataset_id": p["dataset_id"], "licence": f"Licence Ouverte v2.0 (Etalab) [data.gouv.fr : {meta.get('licence')}]",
                                                    "url": f"https://data.enseignementsup-recherche.gouv.fr/explore/dataset/{p['dataset_id']}/",
                                                    "saved": _today_saved(ctx), "sha256": dep.get("sha256")})
        if not doc["rows"]:
            continue
        out = ctx.out_dir / f"catalogue-{year}.json"
        _write_json(out, doc)
        outputs.append({"path": str(out), "schema": "table"})
        rows[year] = len(doc["rows"])
    return {"rows": rows, "outputs": outputs}


def norm_institutions(job, ctx: Ctx) -> dict:
    p = job["params"]
    exp = ctx.raw_dir / "ods" / f"{p['dataset_id']}.json"
    principaux = _load_records(str(exp)) if exp.exists() else []
    f = json.loads((ctx.out_dir / f"formations-{p['session']}.json").read_text(encoding="utf-8"))
    doc = N.normalise_institutions(principaux, f, {"licence": "Licence Ouverte v2.0 (Etalab)", "saved": _today_saved(ctx)})
    out = ctx.out_dir / "institutions.json"
    _write_json(out, doc)
    return {"rows": len(doc["institutions"]), "principaux_rows": len(principaux), "outputs": [{"path": str(out), "schema": "institutions"}]}


def build_changes(job, ctx: Ctx) -> dict:
    sessions = sorted(p.stem.split("-")[1] for p in ctx.out_dir.glob("formations-*.json"))
    tables = {s: json.loads((ctx.out_dir / f"formations-{s}.json").read_text(encoding="utf-8")) for s in sessions}
    pairs = []
    for a, b in zip(sessions, sessions[1:]):
        pairs.append(N.diff_sessions(tables[a], tables[b], detail=(b == job["params"].get("detail_to"))))
    cat = sorted(p.stem.split("-")[1] for p in ctx.out_dir.glob("catalogue-*.json"))
    for y in cat:
        base = tables.get(job["params"].get("catalogue_base"))
        if base:
            pairs.append(N.diff_catalogue(base, json.loads((ctx.out_dir / f"catalogue-{y}.json").read_text(encoding="utf-8")), detail=True))
    if not pairs:
        raise Blocked("moins de deux sessions disponibles : aucun changement calculable")
    doc = {"source": "Différences calculées entre sessions open data Parcoursup (MESR), clé cod_aff_form", "licence": "Licence Ouverte v2.0 (Etalab)",
           "generated": ctx.today, "pairs": pairs}
    out = ctx.out_dir / "changes-2024-2025.json"
    size = _write_json(out, doc)
    return {"pairs": [(p["from"], p["to"], p["summary"]["added"], p["summary"]["removed"]) for p in pairs], "bytes": size,
            "outputs": [{"path": str(out), "schema": "changes"}]}


# --- RNCP --------------------------------------------------------------------------------------
def norm_rncp(job, ctx: Ctx) -> dict:
    """Certifications de l'enseignement supérieur (niveaux 6, 7, 8 du cadre national) actives, depuis l'export CSV France Compétences."""
    dep = _dep_result(ctx, job)
    name, stream = N.read_zip_csv(Path(dep["path"]), "standard")
    rows, kept_levels = [], {}
    cols = ["numero_fiche", "intitule", "abrege", "type_enregistrement", "niveau", "nsf", "actif", "date_fin_enregistrement"]
    reader = csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig", newline=""), delimiter=";")
    fields = reader.fieldnames or []

    def pick(r, *names):
        for n in names:
            if n in r and r[n] not in (None, ""):
                return r[n]
        return None
    total = 0
    for r in reader:
        total += 1
        lvl = (pick(r, "Nomenclature_Europe_Niveau", "NOMENCLATURE_EUROPE_NIVEAU") or "").strip().upper().replace(" ", "")
        digits = re.sub(r"\D", "", lvl)
        if digits not in ("6", "7", "8"):
            continue
        actif = (pick(r, "Actif", "ACTIF") or "").upper()
        if actif and actif not in ("ACTIVE", "OUI", "1", "TRUE"):
            continue
        rows.append([pick(r, "Numero_Fiche", "NUMERO_FICHE"), pick(r, "Intitule", "INTITULE"), pick(r, "Abrege_Libelle", "ABREGE_LIBELLE"),
                     pick(r, "Type_Enregistrement", "TYPE_ENREGISTREMENT"), digits, pick(r, "Nsf_Libelle", "NSF_LIBELLE"), actif or None,
                     pick(r, "Date_Fin_Enregistrement", "DATE_FIN_ENREGISTREMENT")])
        kept_levels[digits] = kept_levels.get(digits, 0) + 1
    if not rows:
        raise FetchError(f"aucune ligne retenue : colonnes vues {fields[:12]}")
    rows.sort(key=lambda r: (r[4], r[1] or "", r[0] or ""))
    doc = {"source": "France Compétences, RNCP (export CSV quotidien), niveaux européens 6-8, fiches actives", "licence": "Licence Ouverte v2.0 (Etalab)",
           "dataset": "repertoire-national-des-certifications-professionnelles-et-repertoire-specifique", "resource": dep.get("resource_title"),
           "saved": _today_saved(ctx), "raw_sha256": dep.get("sha256"), "cols": cols, "rows": rows, "total_fiches": total}
    out = ctx.out_dir / "rncp-superieur.json"
    size = _write_json(out, doc)
    return {"rows": len(rows), "total_fiches": total, "by_level": kept_levels, "bytes": size,
            "outputs": [{"path": str(out), "schema": "rncp"}]}


def declare_blocked(job, ctx: Ctx) -> dict:
    raise Blocked(job["params"]["reason"])


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


HANDLERS = {
    "dg_meta": dg_meta, "dg_download": dg_download, "ods_export": ods_export, "norm_parcoursup": norm_parcoursup,
    "norm_catalogue": norm_catalogue, "import_repo_formations": import_repo_formations, "norm_institutions": norm_institutions, "build_changes": build_changes, "norm_rncp": norm_rncp,
    "declare_blocked": declare_blocked,
}
