"""File de jobs persistante (SQLite). Statuts : PENDING, RUNNING, COMPLETED, FAILED, BLOCKED, VERIFIED.

- Dédoublonnage : l'id d'un job est sa clé primaire ; `add` d'un id existant est ignoré.
- Reprise : un job RUNNING dont le bail a expiré repasse en PENDING (`requeue_expired`).
- Backoff : `fail` replanifie avec `not_before`, jusqu'à `max_attempts`, puis FAILED.
- Dépendances : un job n'est réclamé que si tous ses `depends_on` sont COMPLETED/VERIFIED ;
  si une dépendance est FAILED/BLOCKED, le job devient BLOCKED.
"""
from __future__ import annotations

import json
import sqlite3
import time
from pathlib import Path

STATUSES = ("PENDING", "RUNNING", "COMPLETED", "FAILED", "BLOCKED", "VERIFIED")
DONE = ("COMPLETED", "VERIFIED")

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, source_id TEXT, params TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'PENDING', priority INTEGER NOT NULL DEFAULT 100,
  depends_on TEXT NOT NULL DEFAULT '[]', attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 4, lease_until REAL, not_before REAL NOT NULL DEFAULT 0,
  last_error TEXT, result TEXT, checkpoint TEXT, created_at REAL NOT NULL, updated_at REAL NOT NULL, seq INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status, priority);
"""


class JobQueue:
    def __init__(self, path: str | Path = ":memory:", clock=time.time):
        self.clock = clock
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(str(path), timeout=30)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)

    def close(self):
        self.db.close()

    # --- écriture -------------------------------------------------------------------------
    def add(self, id: str, kind: str, source_id: str | None = None, params: dict | None = None,
            depends_on: list[str] | None = None, priority: int = 100, max_attempts: int = 4) -> bool:
        now = self.clock()
        cur = self.db.execute(
            "INSERT OR IGNORE INTO jobs(id,kind,source_id,params,depends_on,priority,max_attempts,created_at,updated_at,seq) "
            "VALUES(?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(seq),0)+1 FROM jobs))",
            (id, kind, source_id, json.dumps(params or {}, sort_keys=True), json.dumps(depends_on or []),
             priority, max_attempts, now, now))
        self.db.commit()
        return cur.rowcount == 1

    def requeue_expired(self) -> int:
        now = self.clock()
        cur = self.db.execute(
            "UPDATE jobs SET status='PENDING', lease_until=NULL, updated_at=?, last_error='lease expired' "
            "WHERE status='RUNNING' AND lease_until IS NOT NULL AND lease_until < ?", (now, now))
        self.db.commit()
        return cur.rowcount

    def _dep_state(self, job: sqlite3.Row) -> str:
        deps = json.loads(job["depends_on"])
        if not deps:
            return "ready"
        marks = ",".join("?" * len(deps))
        rows = {r["id"]: r["status"] for r in self.db.execute(f"SELECT id,status FROM jobs WHERE id IN ({marks})", deps)}
        if any(d not in rows or rows[d] in ("FAILED", "BLOCKED") for d in deps):
            return "dead"
        return "ready" if all(rows[d] in DONE for d in deps) else "wait"

    def claim(self, lease_s: float = 900) -> dict | None:
        """Réclame le prochain job prêt (priorité croissante puis ordre d'insertion)."""
        self.requeue_expired()
        now = self.clock()
        rows = self.db.execute(
            "SELECT * FROM jobs WHERE status='PENDING' AND not_before<=? ORDER BY priority, seq", (now,)).fetchall()
        for job in rows:
            state = self._dep_state(job)
            if state == "dead":
                self.block(job["id"], "dépendance en échec ou bloquée")
                continue
            if state == "ready":
                self.db.execute("UPDATE jobs SET status='RUNNING', attempts=attempts+1, lease_until=?, updated_at=? WHERE id=?",
                                (now + lease_s, now, job["id"]))
                self.db.commit()
                return self.get(job["id"])
        return None

    def heartbeat(self, id: str, lease_s: float = 900):
        self.db.execute("UPDATE jobs SET lease_until=?, updated_at=? WHERE id=? AND status='RUNNING'",
                        (self.clock() + lease_s, self.clock(), id))
        self.db.commit()

    def checkpoint(self, id: str, data: dict):
        self.db.execute("UPDATE jobs SET checkpoint=?, updated_at=? WHERE id=?", (json.dumps(data, sort_keys=True), self.clock(), id))
        self.db.commit()

    def _set(self, id: str, status: str, **cols):
        sets = ["status=?", "updated_at=?", "lease_until=NULL"]
        vals: list = [status, self.clock()]
        for k, v in cols.items():
            sets.append(f"{k}=?")
            vals.append(v)
        self.db.execute(f"UPDATE jobs SET {','.join(sets)} WHERE id=?", (*vals, id))
        self.db.commit()

    def complete(self, id: str, result: dict | None = None):
        self._set(id, "COMPLETED", result=json.dumps(result or {}, sort_keys=True, ensure_ascii=False), last_error=None)

    def verify(self, id: str):
        self._set(id, "VERIFIED")

    def block(self, id: str, reason: str):
        self._set(id, "BLOCKED", last_error=reason[:500])

    def release(self, id: str, reason: str = "interrompu"):
        """Remet un job RUNNING en PENDING sans consommer de tentative (arrêt propre, plafond atteint)."""
        self.db.execute("UPDATE jobs SET status='PENDING', lease_until=NULL, attempts=MAX(attempts-1,0), last_error=?, updated_at=? WHERE id=?",
                        (reason, self.clock(), id))
        self.db.commit()

    def fail(self, id: str, error: str, delay_s: float = 0.0, fatal: bool = False) -> str:
        job = self.get(id)
        if fatal or job["attempts"] >= job["max_attempts"]:
            self._set(id, "FAILED", last_error=error[:500])
            return "FAILED"
        self._set(id, "PENDING", last_error=error[:500], not_before=self.clock() + delay_s)
        return "PENDING"

    def retry_failed(self) -> int:
        cur = self.db.execute("UPDATE jobs SET status='PENDING', attempts=0, not_before=0, updated_at=? WHERE status='FAILED'", (self.clock(),))
        self.db.commit()
        return cur.rowcount

    # --- lecture --------------------------------------------------------------------------
    def get(self, id: str) -> dict | None:
        r = self.db.execute("SELECT * FROM jobs WHERE id=?", (id,)).fetchone()
        if not r:
            return None
        d = dict(r)
        for k in ("params", "depends_on", "result", "checkpoint"):
            d[k] = json.loads(d[k]) if d[k] else None
        return d

    def counts(self) -> dict[str, int]:
        out = {s: 0 for s in STATUSES}
        for r in self.db.execute("SELECT status, COUNT(*) n FROM jobs GROUP BY status"):
            out[r["status"]] = r["n"]
        return out

    def all(self) -> list[dict]:
        return [self.get(r["id"]) for r in self.db.execute("SELECT id FROM jobs ORDER BY seq")]

    def has_open_work(self) -> bool:
        return bool(self.db.execute("SELECT 1 FROM jobs WHERE status IN ('PENDING','RUNNING') LIMIT 1").fetchone())

    def next_ready_at(self) -> float | None:
        r = self.db.execute("SELECT MIN(not_before) m FROM jobs WHERE status='PENDING'").fetchone()
        return r["m"]
