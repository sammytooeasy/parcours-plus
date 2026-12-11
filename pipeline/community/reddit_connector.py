"""Connecteur Reddit (API officielle) — DÉSACTIVÉ par défaut.

Voir research/queries/REDDIT.md : un usage commercial exige un accord écrit de
Reddit. Ce module refuse de s'exécuter sans REDDIT_CONNECTOR_ENABLED=1 et sans
identifiants dans l'environnement. Aucun secret n'est lu depuis un fichier.
Stocke uniquement : subreddit, hash du post_id, mots-clés du titre, sujet, url.
Pas de pseudo, pas de corps de message. Aucun scraping de reddit.com.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from typing import Any, Callable, Iterable, Mapping, Optional

REQUIRED_ENV = ("REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET", "REDDIT_USER_AGENT")
ENABLE_ENV = "REDDIT_CONNECTOR_ENABLED"
MAX_POSTS = 25
MAX_QUERY_LEN = 200
STOPWORDS = frozenset(
    "le la les un une des de du et ou en à au aux pour par sur dans que qui est the a an of and or to in for on is are with how what".split()
)


class ConnectorDisabled(RuntimeError):
    """Levée quand le connecteur n'est pas explicitement activé et configuré."""


def check_enabled(env: Optional[Mapping[str, str]] = None) -> None:
    env = os.environ if env is None else env
    if env.get(ENABLE_ENV) != "1":
        raise ConnectorDisabled(f"connecteur désactivé : définir {ENABLE_ENV}=1 (accord Reddit requis)")
    missing = [k for k in REQUIRED_ENV if not env.get(k)]
    if missing:
        raise ConnectorDisabled("variables d'environnement manquantes : " + ", ".join(missing))


def hash_post_id(post_id: str) -> str:
    return hashlib.sha256(post_id.encode("utf-8")).hexdigest()[:16]


def title_keywords(title: str, limit: int = 8) -> list[str]:
    words = re.findall(r"[\wÀ-ÿ'-]{3,}", title.lower())
    out: list[str] = []
    for w in words:
        if w not in STOPWORDS and w not in out:
            out.append(w)
        if len(out) >= limit:
            break
    return out


def minimize(post: Mapping[str, Any], topic: str) -> Optional[dict]:
    """Ne conserve que les champs autorisés ; ignore auteur, corps, etc."""
    sub = post.get("subreddit")
    pid = post.get("id")
    permalink = post.get("permalink")
    if not (isinstance(sub, str) and isinstance(pid, str) and isinstance(permalink, str)):
        return None
    if not re.fullmatch(r"[A-Za-z0-9_]{2,21}", sub) or not permalink.startswith("/r/"):
        return None
    return {
        "subreddit": sub,
        "post_id_hash": hash_post_id(pid),
        "title_keywords": title_keywords(str(post.get("title", ""))),
        "topic": topic[:80],
        "url": "https://www.reddit.com" + permalink,
    }


def collect(
    queries: Iterable[Mapping[str, str]],
    fetch: Callable[[str, int], list[Mapping[str, Any]]],
    dry_run: bool = True,
    env: Optional[Mapping[str, str]] = None,
) -> list[dict]:
    """`fetch(query, limit)` doit appeler l'API officielle OAuth (injectée ; aucun réseau ici).
    En dry-run, `fetch` n'est jamais appelé."""
    check_enabled(env)
    results: list[dict] = []
    for q in queries:
        text = str(q.get("query", ""))[:MAX_QUERY_LEN]
        if not text:
            continue
        if dry_run:
            results.append({"dry_run": True, "query": text, "topic": q.get("topic", "")})
            continue
        for post in fetch(text, MAX_POSTS):
            rec = minimize(post, str(q.get("topic", "")))
            if rec:
                results.append(rec)
    return results


def main(argv: Optional[list[str]] = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    dry = "--dry-run" in argv or "--live" not in argv
    try:
        check_enabled()
    except ConnectorDisabled as e:
        print(f"REFUS : {e}", file=sys.stderr)
        return 2
    path = os.path.join(os.path.dirname(__file__), "..", "..", "research", "queries", "queries.json")
    with open(path, encoding="utf-8") as f:
        queries = json.load(f)["queries"][:5]
    if not dry:
        print("REFUS : le mode live n'est pas implémenté (aucun accord Reddit).", file=sys.stderr)
        return 2
    print(json.dumps(collect(queries, lambda q, n: [], dry_run=True), ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
