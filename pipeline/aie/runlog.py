"""Journal JSONL (un objet par ligne). Jamais de secret : les en-têtes ne sont pas journalisés."""
from __future__ import annotations

import json
import time
from pathlib import Path


class RunLog:
    def __init__(self, path: Path | None, clock=time.time):
        self.path = path
        self.clock = clock
        self.records: list[dict] = []  # utile aux tests
        if path:
            path.parent.mkdir(parents=True, exist_ok=True)

    def event(self, name: str, /, **fields) -> dict:
        rec = {"ts": round(self.clock(), 3), "event": name, **fields}
        self.records.append(rec)
        if len(self.records) > 5000:
            del self.records[:2500]
        if self.path:
            with open(self.path, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(rec, ensure_ascii=False, sort_keys=True) + "\n")
        return rec
