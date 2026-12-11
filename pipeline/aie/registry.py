"""Registre des sources autorisées (pipeline/sources.json). Toute URL hors registre est refusée."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

from .config import MIN_INTERVAL_S, SOURCES_JSON

KINDS = {"open_data_api", "open_data_file", "open_data_catalog", "official_page"}
ROBOTS = {"enforce"}  # aucune exception : robots.txt est toujours respecté


@dataclass
class Source:
    id: str
    base_url: str
    licence: str
    kind: str
    rate_limit_s: float = MIN_INTERVAL_S
    robots: str = "enforce"
    allowed_prefixes: list[str] = field(default_factory=lambda: ["/"])
    robots_note: str = ""
    max_bytes: int = 300_000_000
    notes: str = ""

    @property
    def host(self) -> str:
        return urlsplit(self.base_url).netloc.lower()


class Registry:
    def __init__(self, sources: list[Source], user_agent: str):
        self.sources = {s.id: s for s in sources}
        self.user_agent = user_agent

    @classmethod
    def load(cls, path: Path = SOURCES_JSON) -> "Registry":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls.from_dict(data)

    @classmethod
    def from_dict(cls, data: dict) -> "Registry":
        out = []
        for raw in data["sources"]:
            s = Source(**{k: v for k, v in raw.items() if k in Source.__dataclass_fields__})
            if s.kind not in KINDS:
                raise ValueError(f"source {s.id}: kind inconnu {s.kind}")
            if s.robots not in ROBOTS:
                raise ValueError(f"source {s.id}: robots inconnu {s.robots}")
            if not s.base_url.startswith("https://"):
                raise ValueError(f"source {s.id}: https obligatoire")
            s.rate_limit_s = max(float(s.rate_limit_s), MIN_INTERVAL_S)
            out.append(s)
        if len({s.id for s in out}) != len(out):
            raise ValueError("ids de sources dupliqués")
        return cls(out, data.get("user_agent", "ParcoursPlusBot/0.1"))

    def match(self, url: str) -> Source | None:
        u = urlsplit(url)
        for s in self.sources.values():
            if u.scheme == "https" and u.netloc.lower() == s.host and any(u.path.startswith(p) for p in s.allowed_prefixes):
                return s
        return None
