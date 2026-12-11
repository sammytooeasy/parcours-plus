"""Construction du graphe académique (kb/graph/graph.json) et fusion des établissements (kb/institutions.json).

Entrées : kb/pathways/*.json, kb/institutions-*.json, data/opendata/institutions.json, data/opendata/formations-2025.json.
Relançable à tout moment : sortie déterministe (tri), rapport de validation intégré (ids orphelins, arêtes non vérifiées, doublons).
Usage : python3 -m pipeline.aie.graph_build [--no-write]
"""
from __future__ import annotations

import argparse
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

from . import schema
from .config import KB_DIR, OUT_DIR

LEVELS = ["terminale", "bac+1", "bac+2", "bac+3", "bac+4", "bac+5"]
SESSION = "2025"


TARGET_YEAR = 2027


def freshness(academic_year, status) -> dict:
    """Fraîcheur d'une arête : un fait VERIFIED pour une année antérieure à 2027-2028 n'est jamais présenté comme courant."""
    m = re.search(r"(20\d\d)", str(academic_year or ""))
    year = int(m.group(1)) if m else None
    if status == "VERIFIED" and year is not None and year < TARGET_YEAR:
        return {"freshness": "reconfirm", "freshness_note": f"vérifié pour {academic_year}, à reconfirmer pour {TARGET_YEAR}"}
    if status == "VERIFIED" and year is None:
        return {"freshness": "reconfirm", "freshness_note": f"vérifié, année non précisée : à reconfirmer pour {TARGET_YEAR}"}
    return {"freshness": "current" if status == "VERIFIED" else "not_verified", "freshness_note": None}


def norm(s: str | None) -> str:
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def slug(s: str | None) -> str:
    return norm(s).replace(" ", "-")[:70] or "x"


def parse_levels(text: str | None) -> list[str]:
    """Niveaux d'entrée depuis le texte libre de `from.level`. Valeurs > bac+5 ramenées à bac+5. Vide si non interprétable."""
    t = (text or "").lower()
    found: set[int] = set()
    if "terminale" in t or re.search(r"\bbac\b(?!\s*\+)", t):
        found.add(0)
    nums = [int(n) for n in re.findall(r"bac\s*\+\s*(\d)", t)]
    if re.search(r"bac\s*\+\s*\d\s*(?:à|a|-)\s*bac\s*\+\s*\d", t) and len(nums) >= 2:
        found.update(range(min(nums), min(max(nums), 5) + 1))
    else:
        found.update(min(n, 5) for n in nums)
    if re.search(r"bac\s*\+\s*\d\s*et plus|bac\s*\+\s*(?:ou|$)|bac\+(?!\d)", t) and nums:
        found.update(range(min(nums), 6))
    elif re.search(r"bac\s*\+(?!\s*\d)", t):
        found.update(range(1, 6))
    if not nums:  # mots seuls (sans « bac+N ») : licence = bac+3, master = bac+5
        if "licence" in t:
            found.add(3)
        if re.search(r"\bmaster\b", t):
            found.add(5)
    return [LEVELS[i] for i in sorted(found) if 0 <= i <= 5]


# --- établissements ---------------------------------------------------------------------------
def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def merge_institutions(kb_dir: Path = KB_DIR, out_dir: Path = OUT_DIR) -> dict:
    curated: dict[str, dict] = {}
    conflicts = []
    for f in sorted(kb_dir.glob("institutions-*.json")):
        for i in load_json(f).get("institutions", []):
            origin = f.stem.replace("institutions-", "")
            cur = curated.get(i["id"])
            if cur is None:
                curated[i["id"]] = {**i, "aliases": [], "origins": [origin]}
                continue
            cur["origins"].append(origin)
            for k, v in i.items():
                if v is None or k == "id":
                    continue
                if cur.get(k) in (None, ""):
                    cur[k] = v
                elif cur[k] != v and k != "name":
                    conflicts.append({"id": i["id"], "field": k, "values": [cur[k], v]})
                elif cur[k] != v and v not in cur["aliases"]:
                    cur["aliases"].append(v)
    # doublons de nom entre ids différents : signalés, pas fusionnés automatiquement
    by_name: dict[str, list[str]] = {}
    for i in curated.values():
        by_name.setdefault(norm(i["name"]), []).append(i["id"])
    name_dups = {k: v for k, v in by_name.items() if len(v) > 1}
    # enrichissement open data (UAI) : correspondance exacte de nom normalisé, unique des deux côtés
    od_path = out_dir / "institutions.json"
    matched = 0
    od_total = 0
    if od_path.exists():
        od = load_json(od_path)["institutions"]
        od_total = len(od)
        index: dict[str, list[dict]] = {}
        for e in od:
            for key in {norm(e.get("name")), norm(e.get("short_name")), norm(e.get("acronym"))}:
                if key:
                    index.setdefault(key, []).append(e)
        for i in curated.values():
            cands = index.get(norm(i["name"]), [])
            if len(cands) == 1 and len(by_name[norm(i["name"])]) == 1:
                e = cands[0]
                i["opendata_id"] = e["id"]
                if e.get("uai") and not i.get("uai"):
                    i["uai"] = e["uai"]
                if e.get("paysage_id"):
                    i["paysage_id"] = e["paysage_id"]
                matched += 1
    items = sorted(curated.values(), key=lambda i: i["id"])
    for i in items:
        i.setdefault("uai", None)
    return {"meta": {"note": "Fusion de kb/institutions-*.json (+ UAI open data quand le nom correspond exactement).",
                     "curated": len(items), "enriched_from_opendata": matched, "opendata_available": od_total,
                     "name_duplicates": name_dups, "field_conflicts": conflicts},
            "institutions": items}


# --- graphe -----------------------------------------------------------------------------------
def build_graph(kb_dir: Path = KB_DIR, out_dir: Path = OUT_DIR, institutions: dict | None = None) -> dict:
    inst_doc = institutions or merge_institutions(kb_dir, out_dir)
    inst_ids = {i["id"] for i in inst_doc["institutions"]}
    nodes: dict[str, dict] = {}
    edges: dict[str, dict] = {}
    report = {"dangling_institutions": [], "unparsed_levels": [], "duplicate_opportunities": [], "unverified_edges": [], "invalid_opportunities": [], "downgraded_invalid": [],
              "missing_target": []}

    def add_node(n):
        nodes.setdefault(n["id"], n)

    for i, lvl in enumerate(LEVELS):
        add_node({"id": f"level:{lvl}", "type": "level", "label": lvl, "rank": i})
    for i in inst_doc["institutions"]:
        add_node({"id": f"inst:{i['id']}", "type": "institution", "label": i["name"], "kind": i.get("kind"), "country": i.get("country"), "city": i.get("city")})
    for a, b in zip(LEVELS, LEVELS[1:]):  # progression d'un an (structurel : pas une opportunité)
        edges[f"progression|{a}|{b}"] = {"id": f"progression|{a}|{b}", "from": f"level:{a}", "to": f"level:{b}", "kind": "progression",
                                         "status": "STRUCTURAL", "academic_year": None, "opportunity_id": None}

    seen_opp: set[str] = set()
    for f in sorted((kb_dir / "pathways").glob("*.json")):
        doc = load_json(f)
        for err in schema.validate_pathways(doc):
            report["invalid_opportunities"].append({"file": f.name, "error": err})
        for o in doc.get("opportunities", []):
            oid = o.get("id")
            if oid in seen_opp:
                report["duplicate_opportunities"].append({"id": oid, "file": f.name})
                continue
            seen_opp.add(oid)
            # Une fiche qui ne passe pas la validation ne peut jamais produire une arête VERIFIED.
            status = o.get("status")
            if status == "VERIFIED" and schema.validate_opportunity(o):
                status = "UNVERIFIED"
                report["downgraded_invalid"].append(oid)
            to = o.get("to") or {}
            iid = to.get("institution_id")
            if not iid:
                report["missing_target"].append(oid)
                continue
            if iid not in inst_ids:
                report["dangling_institutions"].append({"opportunity": oid, "institution_id": iid})
                add_node({"id": f"inst:{iid}", "type": "institution", "label": iid, "placeholder": True})
            prog_id = f"programme:{iid}:{slug(to.get('programme'))}"
            add_node({"id": prog_id, "type": "programme", "label": to.get("programme"), "institution_id": iid, "entry_level": to.get("entry_level")})
            pe = f"part_of|{prog_id}"
            edges[pe] = {"id": pe, "from": prog_id, "to": f"inst:{iid}", "kind": "part_of", "status": "STRUCTURAL", "academic_year": None, "opportunity_id": None}
            levels = parse_levels((o.get("from") or {}).get("level"))
            if not levels:
                report["unparsed_levels"].append({"opportunity": oid, "level": (o.get("from") or {}).get("level")})
                continue
            sources = sorted({s["source_id"] for k in ("eligibility", "procedure") for s in o.get(k, []) if s.get("source_id")})
            for lvl in levels:
                eid = f"{oid}|{lvl}"
                edges[eid] = {"id": eid, "from": f"level:{lvl}", "to": prog_id, "kind": "opportunity", "type": o.get("type"), "title": o.get("title"),
                              "opportunity_id": oid, "status": status, "academic_year": o.get("academic_year"),
                              "last_verified": o.get("last_verified"), "source_ids": sources,
                              **freshness(o.get("academic_year"), status)}
                if status != "VERIFIED":
                    report["unverified_edges"].append({"edge": eid, "status": status})

    # arêtes Parcoursup : terminale -> type de formation (open data, session 2025)
    fpath = out_dir / f"formations-{SESSION}.json"
    parcoursup_types = 0
    if fpath.exists():
        t = load_json(fpath)
        c = {n: i for i, n in enumerate(t["cols"])}
        counts = Counter(r[c["fili"]] for r in t["rows"] if r[c["fili"]])
        for fili, n in sorted(counts.items()):
            pid = f"programme:parcoursup:{slug(fili)}"
            add_node({"id": pid, "type": "programme", "label": fili, "scope": "parcoursup", "formations": n, "session": SESSION})
            eid = f"parcoursup-{SESSION}-{slug(fili)}|terminale"
            edges[eid] = {"id": eid, "from": "level:terminale", "to": pid, "kind": "parcoursup", "type": "parcoursup", "title": f"Parcoursup : {fili}",
                          "opportunity_id": f"parcoursup-{SESSION}-{slug(fili)}", "status": "VERIFIED", "academic_year": SESSION,
                          "source_ids": ["opendata-parcoursup-2025"], "formations": n,
                          **freshness(SESSION, "VERIFIED")}
            parcoursup_types += 1

    nodes_l = sorted(nodes.values(), key=lambda n: n["id"])
    edges_l = sorted(edges.values(), key=lambda e: e["id"])
    by_status = Counter(e["status"] for e in edges_l)
    by_fresh = Counter(e.get("freshness") for e in edges_l if e.get("freshness"))
    report["summary"] = {k: len(v) for k, v in report.items() if isinstance(v, list)}
    return {"meta": {"note": "Graphe dérivé : ne pas éditer à la main (python3 -m pipeline.aie.graph_build).", "opportunities": len(seen_opp),
                     "parcoursup_types": parcoursup_types, "edges_by_status": dict(by_status), "edges_by_freshness": dict(by_fresh),
                     "nodes_by_type": dict(Counter(n["type"] for n in nodes_l)), "sources": {"opendata-parcoursup-2025": "https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-parcoursup/"}},
            "report": report, "nodes": nodes_l, "edges": edges_l}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="pipeline.aie.graph_build")
    ap.add_argument("--no-write", action="store_true")
    args = ap.parse_args(argv)
    inst = merge_institutions()
    g = build_graph(institutions=inst)
    if not args.no_write:
        (KB_DIR / "graph").mkdir(parents=True, exist_ok=True)
        (KB_DIR / "institutions.json").write_text(json.dumps(inst, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        (KB_DIR / "graph" / "graph.json").write_text(json.dumps(g, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps({"institutions": inst["meta"]["curated"], "enriched": inst["meta"]["enriched_from_opendata"], "nodes": len(g["nodes"]),
                      "edges": len(g["edges"]), "edges_by_status": g["meta"]["edges_by_status"], "freshness": g["meta"]["edges_by_freshness"], "report": g["report"]["summary"]}, ensure_ascii=False))
    return 1 if g["report"].get("invalid_opportunities") else 0


if __name__ == "__main__":
    raise SystemExit(main())
