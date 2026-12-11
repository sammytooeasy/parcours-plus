"""Construit data/formations-2025.json (copie compacte de l'open data Parcoursup 2025).

Source : https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-parcoursup/ (Licence Ouverte).
Usage : python3 scripts/build-formations.py <export.json> <date de téléchargement JJ/MM/AAAA>
L'export s'obtient avec l'URL .../fr-esr-parcoursup/exports/json?select=<champs ci-dessous>.
"""
import json, sys

FIELDS = ["cod_aff_form", "g_ea_lib_vx", "ville_etab", "dep", "dep_lib", "region_etab_aff", "acad_mies", "contrat_etab",
          "select_form", "fili", "form_lib_voe_acc", "fil_lib_voe_acc", "detail_forma", "capa_fin", "taux_acces_ens",
          "pct_sansmention", "pct_ab", "pct_b", "pct_tb", "pct_tbf", "pct_bours", "pct_aca_orig", "lat", "lon"]

def row(d):
    g = d.get("g_olocalisation_des_formations") or {}
    out = []
    for f in FIELDS:
        v = g.get(f) if f in ("lat", "lon") else d.get(f)
        if isinstance(v, float):
            v = round(v, 4) if f in ("lat", "lon") else round(v, 1)
            if v == int(v) and f not in ("lat", "lon"): v = int(v)
        out.append(v)
    return out

src, saved = sys.argv[1], sys.argv[2]
rows = json.load(open(src, encoding="utf-8"))
rows.sort(key=lambda d: (d.get("fili") or "", d.get("g_ea_lib_vx") or ""))
json.dump({"source": "Open data Parcoursup, session 2025 (MESR, Licence Ouverte)", "saved": saved, "cols": FIELDS,
           "rows": [row(d) for d in rows]}, open("data/formations-2025.json", "w", encoding="utf-8"),
          ensure_ascii=False, separators=(",", ":"))
print(len(rows), "formations")
