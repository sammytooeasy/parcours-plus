"""Ajoute des logos depuis Wikidata (propriété P154) et Wikimedia Commons, licence vérifiée fichier par fichier.
Seules les licences libres (domaine public, CC0, CC BY, CC BY-SA) sont gardées ; le crédit va dans assets/logos/credits.json.
Usage : python3 scripts/fetch-logos.py   (liste WANTED ci-dessous : [nom affiché, catégorie, identifiant Wikidata])"""
import json, re, time, unicodedata, urllib.parse, urllib.request, os
UA = {"User-Agent": "ParcoursPlus-logo-credits/1.0 (open-source orientation site)"}
WANTED = [  # [nom affiché, catégorie, recherche Wikidata, texte que le libellé trouvé doit contenir]
  ["Université Paris 1 Panthéon-Sorbonne", "university", "Université Paris 1 Panthéon-Sorbonne", "panthéon-sorbonne"],
  ["Université de Lille", "university", "Université de Lille", "université de lille"],
  ["Université de Montpellier", "university", "Université de Montpellier", "université de montpellier"],
  ["Université Claude Bernard Lyon 1", "university", "Université Claude-Bernard-Lyon-I", "claude-bernard"],
  ["Université Toulouse Capitole", "university", "Université Toulouse-Capitole", "toulouse-capitole"],
  ["Nantes Université", "university", "Nantes Université", "nantes"],
  ["Université de Rennes", "university", "Université de Rennes", "rennes"],
  ["Université Côte d'Azur", "university", "Université Côte d'Azur", "côte-d'azur"],
  ["Université de Lorraine", "university", "Université de Lorraine", "lorraine"],
  ["Université Paris Nanterre", "university", "Université Paris-Nanterre", "nanterre"],
  ["Sorbonne Nouvelle", "university", "Université Sorbonne-Nouvelle", "sorbonne-nouvelle"],
  ["Université Jean Moulin Lyon 3", "university", "Université Jean-Moulin-Lyon-III", "jean-moulin"],
  ["Université Lumière Lyon 2", "university", "Université Lumière-Lyon-II", "lumière"],
  ["Université de Poitiers", "university", "Université de Poitiers", "poitiers"],
  ["EDHEC", "business", "EDHEC Business School", "hautes études commerciales du nord"],
  ["NEOMA", "business", "NEOMA Business School", "neoma"],
  ["SKEMA", "business", "SKEMA Business School", "skema"],
  ["KEDGE", "business", "Kedge Business School", "kedge"],
  ["Audencia", "business", "Audencia", "audencia"],
  ["Grenoble École de Management", "business", "Grenoble École de management", "gem"],
  ["TBS Education", "business", "TBS Education", "tbs"],
  ["Mines Paris", "engineering", "Mines Paris - PSL", "mines"],
  ["Télécom Paris", "engineering", "Télécom Paris", "télécom paris"],
  ["ISAE-SUPAERO", "engineering", "Institut supérieur de l'aéronautique et de l'espace", "aéronautique"],
  ["Centrale Lyon", "engineering", "École centrale de Lyon", "centrale de lyon"],
  ["Grenoble INP", "engineering", "Grenoble INP", "grenoble"],
  ["ENSAE Paris", "engineering", "École nationale de la statistique et de l'administration économique", "ensae"],
  ["IMT Atlantique", "engineering", "IMT Atlantique", "imt atlantique"],
  ["Sciences Po Lyon", "politics", "Institut d'études politiques de Lyon", "lyon"],
  ["Sciences Po Bordeaux", "politics", "Institut d'études politiques de Bordeaux", "bordeaux"],
  ["Sciences Po Lille", "politics", "Institut d'études politiques de Lille", "lille"],
]
FREE = re.compile(r"^(public domain|pd|cc0|cc by(-sa)? [0-9.]+|cc-by(-sa)?-[0-9.]+)", re.I)
def get(url):
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r: return r.read()
        except Exception as e:
            if "429" in str(e): time.sleep(20 * (i + 1)); continue
            raise
    raise RuntimeError("rate limited")
credits = json.load(open("assets/logos/credits.json"))
have = {c["name"] for c in credits}
for name, cat, search, expect in WANTED:
    if name in have: continue
    try:
        sq = urllib.parse.urlencode({"action": "wbsearchentities", "search": search, "language": "fr", "uselang": "fr", "limit": 1, "format": "json"})
        hit = (json.loads(get("https://www.wikidata.org/w/api.php?" + sq)).get("search") or [None])[0]
        if not hit or expect not in (hit.get("label") or "").lower(): print("PAS TROUVÉ", name, hit and hit.get("label")); continue
        qid = hit["id"]; time.sleep(1.5)
        ent = json.loads(get(f"https://www.wikidata.org/wiki/Special:EntityData/{qid}.json"))["entities"]
        e = next(iter(ent.values()))
        label = (e.get("labels", {}).get("fr") or e.get("labels", {}).get("en") or {}).get("value", "?")
        claims = e.get("claims", {}).get("P154") or []
        if not claims: print("SANS LOGO", name, qid, label); continue
        file = claims[0]["mainsnak"]["datavalue"]["value"]
        q = urllib.parse.urlencode({"action": "query", "titles": "File:" + file, "prop": "imageinfo", "iiprop": "url|extmetadata", "iiurlwidth": 400, "format": "json"})
        page = next(iter(json.loads(get("https://commons.wikimedia.org/w/api.php?" + q))["query"]["pages"].values()))
        ii = page["imageinfo"][0]; md = ii.get("extmetadata", {})
        lic = md.get("LicenseShortName", {}).get("value", "")
        if not FREE.match(lic): print("LICENCE REFUSÉE", name, lic); continue
        url = ii.get("thumburl") or ii["url"]
        img = get(url)
        ext = ".png" if img.startswith(b"\x89PNG") else ".jpg"  # extension d'après le contenu réel
        slug = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFD", name.lower()).encode("ascii", "ignore").decode()).strip("-")
        open(f"assets/logos/{slug}{ext}", "wb").write(img)
        author = re.sub("<[^>]+>", "", md.get("Artist", {}).get("value", "")).strip()[:120] or "Inconnu"
        credits.append({"name": name, "cat": cat, "src": f"assets/logos/{slug}{ext}", "file": file, "license": lic,
                        "trademark": "Marque de son titulaire ; usage d'identification uniquement.",
                        "source": "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(file.replace(" ", "_")), "author": author,
                        "wikidata": qid, "wikidata_label": label})
        print("OK", name, "|", label, "|", lic); time.sleep(3)
    except Exception as x: print("ERREUR", name, qid, x)
json.dump(credits, open("assets/logos/credits.json", "w"), ensure_ascii=False, indent=1)
