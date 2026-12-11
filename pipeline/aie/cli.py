"""CLI : python3 -m pipeline.aie run|status|report|retry-failed."""
from __future__ import annotations

import argparse
import fcntl
import sys
import time
from pathlib import Path

from . import config as C
from . import seed as S
from . import sources_csv
from .handlers import Ctx
from .httpclient import Budget, Fetcher
from .jobqueue import JobQueue
from .registry import Registry
from .runlog import RunLog
from .runner import Runner


def _queue(args) -> JobQueue:
    return JobQueue(Path(args.db))


def cmd_run(args) -> int:
    C.STATE_DIR.mkdir(parents=True, exist_ok=True)
    lock = open(C.STATE_DIR / "run.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print("Un autre run est en cours (pipeline/state/run.lock).", file=sys.stderr)
        return 2
    q = _queue(args)
    added = S.seed(q)
    if args.retry_failed:
        q.retry_failed()
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    log = RunLog(C.LOG_DIR / f"pipeline-{stamp}.jsonl")
    caps = C.Caps(args.max_minutes, args.max_requests, args.max_bytes, args.disk_cap)
    budget = Budget(caps, raw_dir=C.RAW_DIR)
    fetcher = Fetcher(Registry.load(), C.CACHE_DIR, log, budget)
    ctx = Ctx(fetcher, q, C.RAW_DIR, C.OUT_DIR, time.strftime("%Y-%m-%d", time.gmtime()), refresh=args.refresh)
    runner = Runner(q, ctx, lease_s=C.LEASE_S)
    runner.install_signals()
    log.event("seed", added=added)
    stats = runner.run()
    print(f"run terminé ({stats['stop_reason']}) : {stats['jobs_executed']} jobs, {stats['requests']} requêtes, "
          f"{stats['bytes']} octets, {stats['minutes']} min ; état {stats['counts']}")
    print(f"journal : {log.path}")
    return 0


def cmd_status(args) -> int:
    q = _queue(args)
    print("statuts :", {k: v for k, v in q.counts().items() if v})
    for j in q.all():
        print(f"{j['status']:<9} {j['id']:<60} tentatives={j['attempts']}" + (f"  {j['last_error'][:110]}" if j["last_error"] else ""))
    return 0


def cmd_report(args) -> int:
    q = _queue(args)
    today = time.strftime("%Y-%m-%d", time.gmtime())
    n = sources_csv.write(C.SOURCES_CSV, q, C.KB_DIR, today)
    print(f"SOURCES.csv : {n} lignes -> {C.SOURCES_CSV}")
    for j in q.all():
        r = j["result"] or {}
        if r.get("rows") is not None or j["status"] in ("BLOCKED", "FAILED"):
            print(f"{j['status']:<9} {j['id']:<55} rows={r.get('rows', '')} {(j['last_error'] or '')[:100]}")
    return 0


def cmd_retry(args) -> int:
    print(_queue(args).retry_failed(), "jobs FAILED remis en PENDING")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="pipeline.aie")
    ap.add_argument("--db", default=str(C.QUEUE_DB))
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--max-minutes", type=float, default=30)
    r.add_argument("--max-requests", type=int, default=400)
    r.add_argument("--max-bytes", type=int, default=1_500_000_000)
    r.add_argument("--disk-cap", type=int, default=4_000_000_000)
    r.add_argument("--refresh", action="store_true", help="re-télécharge (requêtes conditionnelles ETag/Last-Modified)")
    r.add_argument("--retry-failed", action="store_true")
    r.set_defaults(fn=cmd_run)
    sub.add_parser("status").set_defaults(fn=cmd_status)
    sub.add_parser("report").set_defaults(fn=cmd_report)
    sub.add_parser("retry-failed").set_defaults(fn=cmd_retry)
    args = ap.parse_args(argv)
    return args.fn(args)
