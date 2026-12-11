"""research/overnight/SOURCES.csv : une ligne par source utilisée ou tentée + sources citées dans kb/sources/registry-*.json."""
from __future__ import annotations

import csv
import json
from pathlib import Path

HEADER = ["id", "url", "licence", "status", "rows", "accessed", "notes"]


def job_rows(queue, today: str) -> list[list]:
    rows = []
    for j in queue.all():
        p, r = j["params"], j["result"] or {}
        if j["kind"] == "dg_meta":
            url = f"https://www.data.gouv.fr/api/1/datasets/{p['slug']}/"
            rows.append([j["id"], url, r.get("licence") or "inconnue", j["status"], "", today,
                         (r.get("title") or "") + (f" | {j['last_error']}" if j["last_error"] else "")])
        elif j["kind"] == "ods_export":
            rows.append([j["id"], f"https://data.enseignementsup-recherche.gouv.fr/explore/dataset/{p['dataset_id']}/", "Licence Ouverte v2.0 (Etalab)",
                         j["status"], "", today, (r.get("origin") or "") + (f" | {j['last_error']}" if j["last_error"] else "")])
        elif j["kind"].startswith("norm_") or j["kind"] == "build_changes":
            n = r.get("rows") if not isinstance(r.get("rows"), dict) else sum(r["rows"].values())
            rows.append([j["id"], "data/opendata/ (sortie normalisée)", "Licence Ouverte v2.0 (Etalab)", j["status"], n if n is not None else "", today,
                         j["last_error"] or ""])
        elif j["kind"] == "dg_download":
            rows.append([j["id"], r.get("resource_title") or "", r.get("licence") or "", j["status"], "", today, j["last_error"] or f"{r.get('bytes', '')} octets"])
        elif j["kind"] == "declare_blocked":
            rows.append([j["id"], "", "non applicable", j["status"], "", today, p["reason"]])
    return rows


def kb_rows(kb_dir: Path) -> list[list]:
    out = []
    for f in sorted((kb_dir / "sources").glob("registry-*.json")):
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            out.append([f.name, "", "", "ILLISIBLE", "", "", "JSON invalide"])
            continue
        for s in data.get("sources", []):
            out.append([s.get("id"), s.get("url"), s.get("kind"), "CITED" + ("" if s.get("official") else " (non officielle)"), "",
                        s.get("accessed") or "", s.get("publisher") or ""])
    return out


def write(path: Path, queue, kb_dir: Path, today: str) -> int:
    rows = job_rows(queue, today) + kb_rows(kb_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(HEADER)
        w.writerows(rows)
    return len(rows)
