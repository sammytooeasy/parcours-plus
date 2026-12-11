"""Normalisation open data -> fichiers compacts versionnés (cols/rows). Pur Python, sans réseau."""
from __future__ import annotations

import csv
import io
import zipfile
from pathlib import Path

PARCOURSUP_COLS = [
    "cod_aff_form", "cod_uai", "g_ea_lib_vx", "ville_etab", "dep", "dep_lib", "region_etab_aff", "acad_mies", "contrat_etab",
    "select_form", "fili", "form_lib_voe_acc", "fil_lib_voe_acc", "detail_forma", "capa_fin", "voe_tot", "prop_tot", "acc_tot",
    "taux_acces_ens", "pct_sansmention", "pct_ab", "pct_b", "pct_tb", "pct_tbf", "pct_bours", "pct_aca_orig", "pct_neobac",
    "pct_f", "part_acces_gen", "part_acces_tec", "part_acces_pro", "etablissement_id_paysage", "lat", "lon"]
GEO_FIELD = "g_olocalisation_des_formations"
SELECT_FIELDS = [c for c in PARCOURSUP_COLS if c not in ("lat", "lon")] + [GEO_FIELD]


def _num(v, nd=1):
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, float):
        v = round(v, nd)
        return int(v) if v == int(v) else v
    return v


def parcoursup_row(d: dict) -> list:
    g = d.get(GEO_FIELD) or {}
    out = []
    for c in PARCOURSUP_COLS:
        if c in ("lat", "lon"):
            v = g.get(c)
            v = round(v, 4) if isinstance(v, float) else v
        else:
            v = _num(d.get(c))
        out.append(v)
    return out


def normalise_parcoursup(records: list[dict], session: str, meta: dict) -> dict:
    ids = [str(r.get("cod_aff_form")) for r in records if r.get("cod_aff_form") not in (None, "")]
    if len(ids) != len(records):
        raise ValueError(f"{len(records) - len(ids)} lignes sans cod_aff_form : session {session} sans identifiant stable")
    recs = sorted(records, key=lambda d: (str(d.get("fili") or ""), str(d.get("g_ea_lib_vx") or ""), str(d.get("cod_aff_form"))))
    rows = [parcoursup_row({**r, "cod_aff_form": str(r["cod_aff_form"])}) for r in recs]
    return {"source": f"Open data Parcoursup, session {session} (MESR)", "dataset_id": meta["dataset_id"],
            "licence": meta["licence"], "session": session, "url": meta["url"], "saved": meta["saved"],
            "raw_sha256": meta.get("sha256"), "cols": PARCOURSUP_COLS, "rows": rows}


CATALOGUE_COLS = ["gta", "gti", "code_formation", "etab_uai", "etab_nom", "tc", "tf", "fl", "nm", "app", "region", "departement",
                  "commune", "lat", "lon"]
CATALOGUE_SELECT = ["annee", "gta", "gti", "code_formation", "etab_uai", "etab_nom", "tc", "tf", "fl", "nm", "app", "region",
                    "departement", "commune", "etab_gps"]


def _first(v):
    return v[0] if isinstance(v, list) and v else (None if isinstance(v, list) else v)


def catalogue_row(d: dict) -> list:
    gps = d.get("etab_gps") or {}
    return [str(d.get("gta") or ""), str(d.get("gti") or ""), str(d.get("code_formation") or ""), d.get("etab_uai"), d.get("etab_nom"),
            d.get("tc"), _first(d.get("tf")), _first(d.get("fl")), _first(d.get("nm")), _first(d.get("app")), d.get("region"),
            d.get("departement"), d.get("commune"),
            round(gps["lat"], 4) if gps.get("lat") is not None else None, round(gps["lon"], 4) if gps.get("lon") is not None else None]


def normalise_catalogue(records: list[dict], year: str, meta: dict) -> dict:
    sel = [r for r in records if str(r.get("annee")) == str(year)]
    rows = sorted((catalogue_row(r) for r in sel), key=lambda r: (r[0], r[3] or "", r[8] or ""))
    return {"source": f"Cartographie des formations Parcoursup, catalogue {year} (MESR)", "dataset_id": meta["dataset_id"],
            "licence": meta["licence"], "session": str(year), "kind": "catalogue", "url": meta["url"], "saved": meta["saved"],
            "raw_sha256": meta.get("sha256"), "cols": CATALOGUE_COLS, "rows": rows}


def _slug(s: str) -> str:
    import re
    import unicodedata
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60]


def normalise_institutions(principaux: list[dict], formations: dict, meta: dict) -> dict:
    """Établissements : référentiel « principaux établissements » + UAI issus des formations Parcoursup."""
    out: dict[str, dict] = {}
    for r in principaux:
        pid, uai = r.get("etablissement_id_paysage"), r.get("uai")
        key = f"uai:{uai}" if uai else f"paysage:{pid}"
        co = r.get("coordonnees") or {}
        out[key] = {"id": f"opendata-{uai or pid}".lower(), "name": r.get("uo_lib"), "short_name": r.get("nom_court"), "acronym": r.get("sigle"),
                    "type": r.get("type_d_etablissement"), "sector": r.get("secteur_d_etablissement"), "uai": uai, "paysage_id": pid,
                    "siren": r.get("siren"), "wikidata": r.get("identifiant_wikidata"), "website": r.get("url"), "city": r.get("com_nom"),
                    "departement": r.get("dep_nom"), "region": r.get("reg_nom"), "students": r.get("inscrits_2024"),
                    "lat": co.get("lat"), "lon": co.get("lon"), "origin": ["principaux-etablissements"], "parcoursup_formations": 0}
    cols = formations["cols"]
    ix = {c: cols.index(c) for c in ("cod_uai", "g_ea_lib_vx", "ville_etab", "dep_lib", "region_etab_aff", "contrat_etab", "lat", "lon",
                                     "etablissement_id_paysage")}
    for row in formations["rows"]:
        uai = row[ix["cod_uai"]]
        name, city = row[ix["g_ea_lib_vx"]], row[ix["ville_etab"]]
        if not uai and not name:
            continue
        key = f"uai:{uai}" if uai else f"name:{name}|{city}"
        e = out.get(key)
        if e is None:
            e = out[key] = {
                "id": ("opendata-" + (uai or _slug(f"{name}-{city}"))).lower(), "name": row[ix["g_ea_lib_vx"]], "short_name": None, "acronym": None, "type": None,
                "sector": row[ix["contrat_etab"]], "uai": uai, "paysage_id": row[ix["etablissement_id_paysage"]], "siren": None,
                "wikidata": None, "website": None, "city": row[ix["ville_etab"]], "departement": row[ix["dep_lib"]],
                "region": row[ix["region_etab_aff"]], "students": None, "lat": row[ix["lat"]], "lon": row[ix["lon"]],
                "origin": ["parcoursup"], "parcoursup_formations": 0}
        elif "parcoursup" not in e["origin"]:
            e["origin"].append("parcoursup")
        e["parcoursup_formations"] += 1
    items = sorted(out.values(), key=lambda e: (e["name"] or "", e["id"]))
    seen: set[str] = set()
    for e in items:
        base, n = e["id"], 1
        while e["id"] in seen:
            n += 1
            e["id"] = f"{base}-{n}"
        seen.add(e["id"])
    return {"source": "Open data MESR : principaux établissements + UAI des formations Parcoursup", "licence": meta["licence"],
            "saved": meta["saved"], "institutions": items}


CHANGE_FIELDS = ["cod_uai", "g_ea_lib_vx", "fili", "form_lib_voe_acc", "fil_lib_voe_acc", "detail_forma", "select_form", "capa_fin"]
BRIEF_COLS = ["cod_aff_form", "cod_uai", "etablissement", "filiere", "libelle"]


def diff_sessions(old: dict, new: dict, detail: bool = True) -> dict:
    """Différences entre deux sessions, par cod_aff_form (aucune interprétation des variations de capacité)."""
    def index(t):
        c = {n: i for i, n in enumerate(t["cols"])}
        return {r[c["cod_aff_form"]]: r for r in t["rows"]}, c
    a, ca = index(old)
    b, cb = index(new)
    added, removed = sorted(set(b) - set(a)), sorted(set(a) - set(b))
    changed = []
    for k in sorted(set(a) & set(b)):
        delta = {f: [a[k][ca[f]], b[k][cb[f]]] for f in CHANGE_FIELDS if f in ca and f in cb and a[k][ca[f]] != b[k][cb[f]]}
        if delta:
            changed.append([k, delta])

    def brief(idx, c, k):
        r = idx[k]
        return [k, r[c["cod_uai"]], r[c["g_ea_lib_vx"]], r[c["fili"]], r[c["fil_lib_voe_acc"]]]
    return {"from": old["session"], "to": new["session"],
            "summary": {"formations_from": len(a), "formations_to": len(b), "added": len(added), "removed": len(removed),
                        "changed": len(changed), "changed_by_field": {f: sum(1 for _, d in changed if f in d) for f in CHANGE_FIELDS}},
            "brief_cols": BRIEF_COLS,
            "added": [brief(b, cb, k) for k in added] if detail else [],
            "removed": [brief(a, ca, k) for k in removed] if detail else [],
            "changed": changed if detail else []}


def diff_catalogue(old: dict, new: dict, detail: bool = True) -> dict:
    """Session `old` (cod_aff_form) contre catalogue `new` (gta). Hypothèse documentée : gta == cod_aff_form."""
    co = {n: i for i, n in enumerate(old["cols"])}
    cn = {n: i for i, n in enumerate(new["cols"])}
    a = {r[co["cod_aff_form"]]: r for r in old["rows"]}
    b = {r[cn["gta"]]: r for r in new["rows"]}
    added, removed = sorted(set(b) - set(a)), sorted(set(a) - set(b))
    return {"from": old["session"], "to": f"catalogue-{new['session']}",
            "summary": {"formations_from": len(a), "formations_to": len(b), "added": len(added), "removed": len(removed), "changed": 0,
                        "note": "catalogue : identifiant gta, supposé égal à cod_aff_form ; formations en apprentissage/hors données de voeux incluses"},
            "brief_cols": BRIEF_COLS,
            "added": [[k, b[k][cn["etab_uai"]], b[k][cn["etab_nom"]], b[k][cn["tf"]], b[k][cn["nm"]]] for k in added] if detail else [],
            "removed": [[k, a[k][co["cod_uai"]], a[k][co["g_ea_lib_vx"]], a[k][co["fili"]], a[k][co["fil_lib_voe_acc"]]] for k in removed] if detail else [],
            "changed": []}


def read_zip_csv(path: Path, name_part: str, max_uncompressed: int = 800_000_000):
    """Ouvre un CSV d'une archive zip (garde anti zip-bomb). Renvoie (nom, flux binaire)."""
    zf = zipfile.ZipFile(path)
    total = sum(i.file_size for i in zf.infolist())
    if total > max_uncompressed:
        raise ValueError(f"archive trop volumineuse décompressée ({total} octets)")
    names = [i.filename for i in zf.infolist()]
    for n in names:
        if name_part in n and n.endswith(".csv"):
            return n, zf.open(n)
    raise ValueError(f"CSV « {name_part} » introuvable dans l'archive : {names[:10]}")


def csv_dicts(stream, delimiter: str | None = None):
    text = io.TextIOWrapper(stream, encoding="utf-8-sig", newline="")
    if delimiter is None:
        head = text.readline()
        delimiter = ";" if head.count(";") > head.count(",") else ","
        text = io.TextIOWrapper(io.BytesIO(head.encode("utf-8") + text.buffer.read()), encoding="utf-8", newline="") if False else text
        text.seek(0)
    return csv.DictReader(text, delimiter=delimiter)
