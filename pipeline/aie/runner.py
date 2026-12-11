"""Boucle d'exécution : réclame les jobs, applique les gestionnaires, valide les sorties, s'arrête toujours
(plafonds --max-minutes/--max-requests/--max-bytes/disque, SIGTERM/SIGINT)."""
from __future__ import annotations

import json
import signal
import time
from pathlib import Path

from . import schema
from .handlers import HANDLERS, Ctx
from .httpclient import Blocked, BudgetExceeded, Fetcher, FetchError, RetryLater
from .jobqueue import JobQueue

SCHEMAS = {
    "table": lambda d: schema.validate_table(d, ["cod_aff_form"] if "cod_aff_form" in d.get("cols", []) else ["gta"]),
    "changes": schema.validate_changes,
    "institutions": schema.validate_institutions_out,
    "rncp": lambda d: schema.validate_table(d, ["numero_fiche", "intitule", "niveau"]),
}


def validate_outputs(outputs: list[dict]) -> list[str]:
    errs: list[str] = []
    for o in outputs:
        try:
            doc = json.loads(Path(o["path"]).read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            errs.append(f"{o['path']}: illisible ({e})")
            continue
        errs += [f"{Path(o['path']).name}: {e}" for e in SCHEMAS[o["schema"]](doc)]
    return errs


class Runner:
    def __init__(self, queue: JobQueue, ctx: Ctx, handlers=None, lease_s: float = 900, sleep=time.sleep, clock=time.time):
        self.queue, self.ctx, self.handlers = queue, ctx, handlers or HANDLERS
        self.lease_s, self.sleep, self.clock = lease_s, sleep, clock
        self.stop = False
        self.fetcher: Fetcher = ctx.fetcher
        self.log = ctx.fetcher.log
        self.fetcher.stop_flag = lambda: self.stop

    def install_signals(self):
        def handler(signum, _frame):
            self.stop = True
            self.log.event("signal", signum=signum)
        signal.signal(signal.SIGTERM, handler)
        signal.signal(signal.SIGINT, handler)

    def run(self) -> dict:
        budget = self.fetcher.budget
        self.log.event("run_start", caps=vars(budget.caps))
        requeued = self.queue.requeue_expired()
        if requeued:
            self.log.event("requeued_expired", n=requeued)
        done = 0
        reason = "queue-empty"
        while True:
            if self.stop:
                reason = "signal"
                break
            try:
                budget.check()
            except BudgetExceeded as e:
                reason = str(e)
                break
            job = self.queue.claim(self.lease_s)
            if job is None:
                nb = self.queue.next_ready_at()
                if self.queue.has_open_work() and nb is not None and nb > self.clock():
                    wait = min(nb - self.clock(), 5.0)
                    if budget.minutes() * 60 + wait >= budget.caps.max_minutes * 60:
                        reason = "max-minutes"
                        break
                    self.sleep(max(wait, 0.01))
                    continue
                break
            if self._execute(job):
                done += 1
            if self.stop or budget.stop_reason:
                reason = budget.stop_reason or "signal"
                break
        stats = {"stop_reason": reason, "jobs_executed": done, "requests": budget.requests, "bytes": budget.bytes,
                 "minutes": round(budget.minutes(), 2), "counts": self.queue.counts()}
        self.log.event("run_end", **stats)
        return stats

    def _execute(self, job: dict) -> bool:
        q, jid = self.queue, job["id"]
        handler = self.handlers.get(job["kind"])
        self.log.event("job_start", id=jid, kind=job["kind"], attempt=job["attempts"])
        if handler is None:
            q.fail(jid, f"type de job inconnu : {job['kind']}", fatal=True)
            return False
        try:
            result = handler(job, self.ctx) or {}
        except Blocked as e:
            q.block(jid, str(e))
            self.log.event("job_blocked", id=jid, reason=str(e)[:300])
            return False
        except BudgetExceeded as e:
            q.release(jid, f"plafond/arrêt : {e}")
            self.fetcher.budget.stop_reason = self.fetcher.budget.stop_reason or str(e)
            self.log.event("job_released", id=jid, reason=str(e))
            return False
        except RetryLater as e:
            status = q.fail(jid, str(e), delay_s=e.delay_s)
            self.log.event("job_retry", id=jid, status=status, delay_s=round(e.delay_s, 1), error=str(e)[:200])
            return False
        except FetchError as e:
            q.fail(jid, str(e), fatal=True)
            self.log.event("job_failed", id=jid, error=str(e)[:300])
            return False
        except Exception as e:  # bug ou donnée inattendue : on échoue le job, jamais le run entier
            status = q.fail(jid, f"{type(e).__name__}: {e}")
            self.log.event("job_error", id=jid, status=status, error=f"{type(e).__name__}: {e}"[:300])
            return False
        outputs = result.get("outputs") or []
        q.complete(jid, {k: v for k, v in result.items()})
        if outputs:
            errs = validate_outputs(outputs)
            if errs:
                q.fail(jid, "validation du schéma : " + "; ".join(errs[:3]), fatal=True)
                self.log.event("job_invalid", id=jid, errors=errs[:5])
                return False
            q.verify(jid)
        self.log.event("job_done", id=jid, status="VERIFIED" if outputs else "COMPLETED")
        return True
