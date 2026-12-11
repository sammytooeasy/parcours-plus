"""Tests unitaires sans réseau : file, reprise, backoff, limitation de débit, robots, cache, plafonds, validation."""
import json
import tempfile
import unittest
from pathlib import Path

from aie import normalise as N
from aie import schema
from aie.config import Caps
from aie.handlers import Ctx
from aie.httpclient import Blocked, Budget, BudgetExceeded, FetchError, Fetcher, RetryLater
from aie.jobqueue import JobQueue
from aie.registry import Registry
from aie.runlog import RunLog
from aie.runner import Runner

REG = Registry.from_dict({"user_agent": "TestBot/1", "sources": [
    {"id": "s", "base_url": "https://example.test", "licence": "LO", "kind": "open_data_file", "rate_limit_s": 2, "allowed_prefixes": ["/ok/", "/robots.txt"]}]})


class Clock:
    def __init__(self):
        self.t = 1000.0
        self.sleeps = []

    def __call__(self):
        return self.t

    def sleep(self, s):
        self.sleeps.append(s)
        self.t += s


class Resp:
    def __init__(self, status=200, body=b"", headers=None):
        self.status, self.headers, self._b = status, {k.lower(): v for k, v in (headers or {}).items()}, body

    def read(self, n=-1):
        b, self._b = (self._b, b"") if n < 0 else (self._b[:n], self._b[n:])
        return b

    def close(self):
        pass


class FakeNet:
    def __init__(self, routes):
        self.routes, self.calls = routes, []

    def __call__(self, url, headers, timeout):
        self.calls.append((url, dict(headers)))
        r = self.routes[url]
        if isinstance(r, list):
            r = r.pop(0) if len(r) > 1 else r[0]
        if isinstance(r, Exception):
            raise r
        return Resp(r.status, r._b, r.headers)


def mk(routes, **caps):
    clock = Clock()
    tmp = Path(tempfile.mkdtemp())
    net = FakeNet({"https://example.test/robots.txt": Resp(200, b"User-agent: *\nDisallow: /ok/private\n"), **routes})
    budget = Budget(Caps(**caps) if caps else Caps(), clock=clock)
    f = Fetcher(REG, tmp / "cache", RunLog(None), budget, transport=net, clock=clock, sleep=clock.sleep, rng=lambda: 0.5, retries=2)
    return f, net, clock, tmp


class QueueTests(unittest.TestCase):
    def test_dedup_and_priority(self):
        q = JobQueue()
        self.assertTrue(q.add("a", "k", priority=5))
        self.assertFalse(q.add("a", "k", priority=1))
        q.add("b", "k", priority=1)
        self.assertEqual(q.claim()["id"], "b")
        self.assertEqual(q.counts()["RUNNING"], 1)

    def test_dependencies_and_dead_dependency(self):
        q = JobQueue()
        q.add("a", "k")
        q.add("b", "k", depends_on=["a"])
        self.assertEqual(q.claim()["id"], "a")
        self.assertIsNone(q.claim())  # b attend a
        q.fail("a", "x", fatal=True)
        self.assertIsNone(q.claim())
        self.assertEqual(q.get("b")["status"], "BLOCKED")

    def test_resume_expired_lease(self):
        t = [100.0]
        q = JobQueue(clock=lambda: t[0])
        q.add("a", "k")
        q.claim(lease_s=10)
        t[0] += 5
        self.assertEqual(q.requeue_expired(), 0)
        t[0] += 6
        self.assertEqual(q.requeue_expired(), 1)
        self.assertEqual(q.get("a")["status"], "PENDING")

    def test_retry_then_failed_after_max_attempts(self):
        t = [0.0]
        q = JobQueue(clock=lambda: t[0])
        q.add("a", "k", max_attempts=2)
        q.claim()
        self.assertEqual(q.fail("a", "e", delay_s=30), "PENDING")
        self.assertIsNone(q.claim())  # not_before
        t[0] += 31
        q.claim()
        self.assertEqual(q.fail("a", "e", delay_s=30), "FAILED")

    def test_persistence(self):
        p = Path(tempfile.mkdtemp()) / "q.db"
        q = JobQueue(p)
        q.add("a", "k", params={"x": 1})
        q.checkpoint("a", {"page": 3})
        q.close()
        self.assertEqual(JobQueue(p).get("a")["checkpoint"], {"page": 3})


class HttpTests(unittest.TestCase):
    def test_rate_limit_between_requests(self):
        f, net, clock, tmp = mk({"https://example.test/ok/a": Resp(200, b"A"), "https://example.test/ok/b": Resp(200, b"B")})
        f.fetch("https://example.test/ok/a", tmp / "a")
        t1 = clock.t
        f.fetch("https://example.test/ok/b", tmp / "b")
        self.assertGreaterEqual(clock.t - t1, 2.0 - 1e-9)

    def test_robots_disallow_and_registry(self):
        f, _, _, tmp = mk({"https://example.test/ok/private/x": Resp(200, b"x")})
        with self.assertRaises(Blocked):
            f.fetch("https://example.test/ok/private/x", tmp / "x")
        with self.assertRaises(Blocked):
            f.fetch("https://other.test/ok/a", tmp / "y")
        with self.assertRaises(Blocked):
            f.fetch("https://example.test/secret", tmp / "z")

    def test_retry_after_honoured_and_backoff(self):
        u = "https://example.test/ok/a"
        f, net, clock, tmp = mk({u: [Resp(429, b"", {"Retry-After": "30"}), Resp(503), Resp(200, b"OK")]})
        r = f.fetch(u, tmp / "a")
        self.assertEqual(r.status, 200)
        self.assertTrue(any(s >= 30 - 1e-9 for s in clock.sleeps), clock.sleeps)
        self.assertEqual(len([c for c in net.calls if c[0] == u]), 3)

    def test_retry_after_too_long_reschedules(self):
        u = "https://example.test/ok/a"
        f, _, _, tmp = mk({u: Resp(429, b"", {"Retry-After": "3600"})})
        with self.assertRaises(RetryLater) as cm:
            f.fetch(u, tmp / "a")
        self.assertEqual(cm.exception.delay_s, 3600)

    def test_network_error_backoff_exponential(self):
        u = "https://example.test/ok/a"
        f, net, clock, tmp = mk({u: ConnectionError("boom")})
        with self.assertRaises(RetryLater):
            f.fetch(u, tmp / "a")
        self.assertEqual([f._backoff(n) for n in range(3)], [2.0, 4.0, 8.0])  # base 2 * 2**n * (0.5+0.5)
        self.assertGreaterEqual(sum(clock.sleeps), 6.0)  # attente exponentielle effectivement appliquée
        self.assertEqual(len([c for c in net.calls if c[0] == u]), 3)

    def test_conditional_get_and_hash(self):
        u = "https://example.test/ok/a"
        f, net, clock, tmp = mk({u: [Resp(200, b"DATA", {"ETag": '"v1"'}), Resp(304)]})
        r1 = f.fetch(u, tmp / "a")
        self.assertTrue(r1.changed)
        r2 = f.fetch(u, tmp / "a")
        self.assertTrue(r2.from_cache and not r2.changed)
        self.assertEqual(net.calls[-1][1].get("If-None-Match"), '"v1"')
        self.assertEqual(r1.sha256, r2.sha256)

    def test_unchanged_content_detected_by_hash(self):
        u = "https://example.test/ok/a"
        f, _, _, tmp = mk({u: [Resp(200, b"SAME"), Resp(200, b"SAME")]})
        f.fetch(u, tmp / "a")
        self.assertFalse(f.fetch(u, tmp / "a", force=True).changed)

    def test_size_cap(self):
        u = "https://example.test/ok/a"
        f, _, _, tmp = mk({u: Resp(200, b"x" * 100)})
        with self.assertRaises(FetchError):
            f.fetch(u, tmp / "a", max_bytes=10)
        self.assertFalse((tmp / "a").exists())

    def test_request_cap_stops(self):
        u = "https://example.test/ok/a"
        f, _, _, tmp = mk({u: Resp(200, b"A")}, max_requests=2)
        f.fetch(u, tmp / "a")  # robots + 1 requête = 2
        with self.assertRaises(BudgetExceeded):
            f.fetch(u, tmp / "a", force=True)

    def test_redirect_is_rechecked(self):
        u = "https://example.test/ok/a"
        f, _, _, tmp = mk({u: Resp(302, b"", {"Location": "https://evil.test/x"})})
        with self.assertRaises(Blocked):
            f.fetch(u, tmp / "a")


class RunnerTests(unittest.TestCase):
    def make(self, handlers, **caps):
        f, net, clock, tmp = mk({}, **caps)
        q = JobQueue(clock=clock)
        ctx = Ctx(f, q, tmp / "raw", tmp / "out", "2026-12-11")
        return Runner(q, ctx, handlers=handlers, sleep=clock.sleep, clock=clock), q, tmp

    def test_runs_retries_and_stops(self):
        calls = []

        def flaky(job, ctx):
            calls.append(1)
            if len(calls) < 2:
                raise RetryLater("tmp", 10)
            return {"ok": True}
        r, q, _ = self.make({"flaky": flaky})
        q.add("a", "flaky")
        stats = r.run()
        self.assertEqual(q.get("a")["status"], "COMPLETED")
        self.assertEqual(stats["stop_reason"], "queue-empty")
        self.assertEqual(len(calls), 2)

    def test_blocked_and_invalid_output(self):
        def blocked(job, ctx):
            raise Blocked("licence")

        def bad(job, ctx):
            p = ctx.out_dir / "x.json"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(json.dumps({"cols": ["cod_aff_form"], "rows": [["1"], ["1"]], "source": "s", "licence": "l"}))
            return {"outputs": [{"path": str(p), "schema": "table"}]}
        r, q, _ = self.make({"b": blocked, "bad": bad})
        q.add("a", "b")
        q.add("c", "bad")
        r.run()
        self.assertEqual(q.get("a")["status"], "BLOCKED")
        self.assertEqual(q.get("c")["status"], "FAILED")
        self.assertIn("dupliqué", q.get("c")["last_error"])

    def test_valid_output_is_verified(self):
        def good(job, ctx):
            p = ctx.out_dir / "x.json"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(json.dumps({"cols": ["cod_aff_form"], "rows": [["1"], ["2"]], "source": "s", "licence": "l"}))
            return {"outputs": [{"path": str(p), "schema": "table"}]}
        r, q, _ = self.make({"g": good})
        q.add("a", "g")
        r.run()
        self.assertEqual(q.get("a")["status"], "VERIFIED")

    def test_signal_stops_and_releases(self):
        r, q, _ = self.make({"k": lambda job, ctx: setattr(r, "stop", True) or {}})
        q.add("a", "k")
        q.add("b", "k")
        stats = r.run()
        self.assertEqual(stats["stop_reason"], "signal")
        self.assertEqual(q.get("b")["status"], "PENDING")

    def test_max_minutes_cap(self):
        clock_holder = {}

        def slow(job, ctx):
            clock_holder["c"].t += 120
            return {}
        r, q, _ = self.make({"s": slow}, max_minutes=1)
        clock_holder["c"] = r.clock
        q.add("a", "s")
        q.add("b", "s")
        self.assertEqual(r.run()["stop_reason"], "max-minutes")
        self.assertEqual(q.get("b")["status"], "PENDING")


class NormaliseTests(unittest.TestCase):
    REC = [{"cod_aff_form": "2", "fili": "BTS", "g_ea_lib_vx": "B", "cod_uai": "U2", "capa_fin": 10.0, "pct_ab": 30.04,
            "g_olocalisation_des_formations": {"lat": 48.123456, "lon": 2.1}},
           {"cod_aff_form": "1", "fili": "BUT", "g_ea_lib_vx": "A", "cod_uai": "U1", "capa_fin": 20}]
    META = {"dataset_id": "d", "licence": "LO", "url": "u", "saved": "11/12/2026"}

    def test_parcoursup_normalise_and_validate(self):
        t = N.normalise_parcoursup(self.REC, "2025", self.META)
        self.assertEqual(len(t["rows"]), 2)
        i = t["cols"].index
        self.assertEqual(t["rows"][0][i("cod_aff_form")], "2")  # trié par filière : BTS avant BUT
        self.assertEqual(t["rows"][0][i("capa_fin")], 10)
        self.assertEqual(t["rows"][0][i("lat")], 48.1235)
        self.assertEqual(schema.validate_table(t, ["cod_aff_form"]), [])

    def test_missing_id_rejected(self):
        with self.assertRaises(ValueError):
            N.normalise_parcoursup([{"fili": "x"}], "2020", self.META)

    def test_diff_sessions(self):
        a = N.normalise_parcoursup(self.REC, "2024", self.META)
        b = N.normalise_parcoursup([{**self.REC[0], "capa_fin": 12}, {"cod_aff_form": "3", "fili": "X", "g_ea_lib_vx": "C", "cod_uai": "U3"}], "2025", self.META)
        d = N.diff_sessions(a, b)
        self.assertEqual((d["summary"]["added"], d["summary"]["removed"], d["summary"]["changed"]), (1, 1, 1))
        self.assertEqual(d["changed"][0][1]["capa_fin"], [10, 12])
        self.assertEqual(schema.validate_changes({"source": "s", "licence": "l", "generated": "x", "pairs": [d]}), [])

    def test_institutions_dedup_ids(self):
        f = N.normalise_parcoursup(self.REC, "2025", self.META)
        doc = N.normalise_institutions([{"uai": "U1", "uo_lib": "Univ A", "etablissement_id_paysage": "p"}], f, {"licence": "LO", "saved": "x"})
        self.assertEqual(len(doc["institutions"]), 2)
        self.assertEqual(schema.validate_institutions_out(doc), [])


class SchemaTests(unittest.TestCase):
    def test_verified_requires_eligibility_source(self):
        o = {"id": "x-y", "type": "concours_externe", "title": "t", "from": {}, "to": {}, "status": "VERIFIED", "academic_year": "2027-2028",
             "eligibility": [{"text": "t"}]}
        self.assertTrue(any("source_id" in e for e in schema.validate_opportunity(o)))
        o["eligibility"][0]["source_id"] = "src-x"
        self.assertTrue(any("last_verified" in e for e in schema.validate_opportunity(o)))
        o["last_verified"] = "2026-12-11"
        self.assertEqual(schema.validate_opportunity(o), [])

    def test_registry_requires_official_sources_format(self):
        errs = schema.validate_source_registry({"sources": [{"id": "a", "url": "u", "title": "t", "publisher": "p", "kind": "zzz", "official": True, "accessed": "11/12/2026"}]})
        self.assertEqual(len(errs), 2)


if __name__ == "__main__":
    unittest.main()
