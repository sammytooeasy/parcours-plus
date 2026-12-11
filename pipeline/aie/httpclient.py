"""Client HTTP poli : registre, robots.txt, limitation par domaine, Retry-After, backoff exponentiel + jitter,
cache conditionnel (ETag / Last-Modified) avec hash de contenu, plafonds de run (requêtes, octets, disque, temps).

Le transport est injectable (tests sans réseau) : transport(url, headers, timeout) -> objet avec
.status, .headers (clés en minuscules), .read(n), .close().
"""
from __future__ import annotations

import hashlib
import json
import os
import random
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from urllib import robotparser
from urllib.parse import urljoin, urlsplit

from .config import Caps
from .registry import Registry, Source
from .runlog import RunLog


class FetchError(Exception):
    """Erreur définitive pour cette URL (4xx hors 429, taille, etc.)."""


class Blocked(FetchError):
    """URL non autorisée (registre, robots.txt, licence)."""


class RetryLater(Exception):
    """Réessayer plus tard : le job doit être replanifié (not_before = now + delay_s)."""

    def __init__(self, msg: str, delay_s: float):
        super().__init__(msg)
        self.delay_s = delay_s


class BudgetExceeded(Exception):
    """Un plafond de run est atteint : arrêt propre, le job est relâché."""


@dataclass
class Response:
    url: str
    status: int
    path: Path | None
    sha256: str | None
    bytes: int
    from_cache: bool
    changed: bool
    headers: dict


class _UrllibResponse:
    def __init__(self, r):
        self._r = r
        self.status = getattr(r, "status", None) or getattr(r, "code", 0)
        self.headers = {k.lower(): v for k, v in r.headers.items()}

    def read(self, n=-1):
        return self._r.read(n)

    def close(self):
        self._r.close()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):  # chaque redirection est revérifiée (registre + robots.txt) par Fetcher
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def urllib_transport(url: str, headers: dict, timeout: float):
    req = urllib.request.Request(url, headers=headers)
    try:
        return _UrllibResponse(_OPENER.open(req, timeout=timeout))
    except urllib.error.HTTPError as e:  # 304, 4xx, 5xx : lisibles comme une réponse
        return _UrllibResponse(e)
    except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
        raise ConnectionError(str(e)) from e


class Budget:
    def __init__(self, caps: Caps, clock=time.monotonic, raw_dir: Path | None = None):
        self.caps, self.clock, self.raw_dir = caps, clock, raw_dir
        self.t0 = clock()
        self.requests = 0
        self.bytes = 0
        self.stop_reason: str | None = None

    def minutes(self) -> float:
        return (self.clock() - self.t0) / 60

    def disk_used(self) -> int:
        if not self.raw_dir or not self.raw_dir.exists():
            return 0
        return sum(f.stat().st_size for f in self.raw_dir.rglob("*") if f.is_file())

    def check(self):
        c = self.caps
        reason = None
        if self.minutes() >= c.max_minutes:
            reason = "max-minutes"
        elif self.requests >= c.max_requests:
            reason = "max-requests"
        elif self.bytes >= c.max_bytes:
            reason = "max-bytes"
        elif self.disk_used() >= c.disk_cap_bytes:
            reason = "disk-cap"
        if reason:
            self.stop_reason = reason
            raise BudgetExceeded(reason)


class Fetcher:
    def __init__(self, registry: Registry, cache_dir: Path, log: RunLog, budget: Budget, transport=urllib_transport,
                 clock=time.monotonic, sleep=time.sleep, rng=random.random, retries: int = 3, backoff_base: float = 2.0,
                 timeout: float = 60.0, max_retry_after: float = 120.0, stop_flag=None):
        self.registry, self.cache_dir, self.log, self.budget = registry, Path(cache_dir), log, budget
        self.transport, self.clock, self.sleep, self.rng = transport, clock, sleep, rng
        self.retries, self.backoff_base, self.timeout, self.max_retry_after = retries, backoff_base, timeout, max_retry_after
        self.stop_flag = stop_flag or (lambda: False)
        self.next_allowed: dict[str, float] = {}
        self.robots: dict[str, robotparser.RobotFileParser | None] = {}
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    # --- limitation et backoff -------------------------------------------------------------
    def _wait_turn(self, source: Source):
        wait = self.next_allowed.get(source.host, 0) - self.clock()
        if wait > 0:
            self.sleep(wait)
        self.next_allowed[source.host] = self.clock() + source.rate_limit_s

    def _backoff(self, attempt: int) -> float:
        return self.backoff_base * (2 ** attempt) * (0.5 + self.rng())  # jitter dans [0.5, 1.5[

    @staticmethod
    def _retry_after(headers: dict) -> float | None:
        v = headers.get("retry-after")
        if v is None:
            return None
        try:
            return max(0.0, float(v))
        except ValueError:
            return None  # format date HTTP : ignoré, le backoff s'applique

    # --- robots.txt ------------------------------------------------------------------------
    def _robots(self, source: Source):
        if source.host in self.robots:
            return self.robots[source.host]
        url = f"https://{source.host}/robots.txt"
        parser = robotparser.RobotFileParser()
        try:
            self.budget.check()
            self._wait_turn(source)
            self.budget.requests += 1
            r = self.transport(url, {"User-Agent": self.registry.user_agent}, self.timeout)
            body = r.read(512_000).decode("utf-8", "replace")
            r.close()
            if r.status == 200:
                parser.parse(body.splitlines())
            elif 400 <= r.status < 500:
                parser.parse([])  # pas de robots.txt : tout est permis (RFC 9309)
            else:
                parser = None  # 5xx : on considère tout interdit par prudence
        except ConnectionError:
            parser = None
        self.robots[source.host] = parser
        self.log.event("robots", host=source.host, ok=parser is not None)
        return parser

    def check_allowed(self, url: str) -> Source:
        source = self.registry.match(url)
        if not source:
            raise Blocked(f"URL hors registre des sources : {urlsplit(url).netloc}")
        parser = self._robots(source)
        allowed = parser is not None and parser.can_fetch(self.registry.user_agent, url)
        if not allowed:
            raise Blocked(f"robots.txt interdit ou illisible pour {urlsplit(url).path[:60]} sur {source.host}")
        return source

    # --- cache -----------------------------------------------------------------------------
    def _meta_path(self, url: str) -> Path:
        return self.cache_dir / (hashlib.sha256(url.encode()).hexdigest()[:24] + ".json")

    def _load_meta(self, url: str) -> dict | None:
        p = self._meta_path(url)
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8"))
            except ValueError:
                return None
        return None

    # --- requête ---------------------------------------------------------------------------
    def fetch(self, url: str, dest: Path, max_bytes: int | None = None, force: bool = False, _hops: int = 0) -> Response:
        source = self.check_allowed(url)
        max_bytes = min(max_bytes or source.max_bytes, source.max_bytes)
        dest = Path(dest)
        dest.parent.mkdir(parents=True, exist_ok=True)
        meta = self._load_meta(url)
        have_file = bool(meta) and dest.exists() and meta.get("sha256") and meta.get("dest") == str(dest)
        last_err = ""
        for attempt in range(self.retries + 1):
            if self.stop_flag():
                raise BudgetExceeded("signal")
            self.budget.check()
            headers = {"User-Agent": self.registry.user_agent, "Accept": "*/*"}
            if have_file and not force:
                if meta.get("etag"):
                    headers["If-None-Match"] = meta["etag"]
                if meta.get("last_modified"):
                    headers["If-Modified-Since"] = meta["last_modified"]
            self._wait_turn(source)
            self.budget.requests += 1
            t0 = self.clock()
            try:
                r = self.transport(url, headers, self.timeout)
            except ConnectionError as e:
                last_err = f"réseau : {e}"
                self.log.event("http_error", url=url, error=last_err[:200], attempt=attempt)
                if attempt < self.retries:
                    self.sleep(self._backoff(attempt))
                    continue
                raise RetryLater(last_err, self._backoff(attempt + 2))
            status = r.status
            if status == 304 and have_file:
                r.close()
                self.log.event("http", url=url, status=304, cached=True, source=source.id)
                return Response(url, 304, dest, meta["sha256"], meta.get("bytes", 0), True, False, r.headers)
            if status in (301, 302, 303, 307, 308):
                loc = r.headers.get("location")
                r.close()
                if not loc or _hops >= 3:
                    raise FetchError("redirection invalide ou trop longue")
                target = urljoin(url, loc)
                self.log.event("redirect", url=url, to=urlsplit(target).netloc + urlsplit(target).path[:60])
                return self.fetch(target, dest, max_bytes, force, _hops + 1)  # revérifie registre et robots.txt
            if status == 429 or status >= 500:
                ra = self._retry_after(r.headers)
                r.close()
                self.log.event("http", url=url, status=status, retry_after=ra, attempt=attempt, source=source.id)
                if ra is not None and ra > self.max_retry_after:
                    self.next_allowed[source.host] = self.clock() + ra
                    raise RetryLater(f"HTTP {status}, Retry-After {ra:.0f}s", ra)
                if attempt < self.retries:
                    delay = ra if ra is not None else self._backoff(attempt)
                    self.next_allowed[source.host] = max(self.next_allowed.get(source.host, 0), self.clock() + delay)
                    continue
                raise RetryLater(f"HTTP {status} persistant", self._backoff(attempt + 2))
            if status != 200:
                r.close()
                self.log.event("http", url=url, status=status, source=source.id)
                raise FetchError(f"HTTP {status} pour {urlsplit(url).path}")
            length = r.headers.get("content-length")
            if length and length.isdigit() and int(length) > max_bytes:
                r.close()
                raise FetchError(f"contenu trop gros ({length} octets > {max_bytes})")
            tmp = dest.with_suffix(dest.suffix + ".part")
            h, n = hashlib.sha256(), 0
            try:
                with open(tmp, "wb") as fh:
                    while True:
                        chunk = r.read(1 << 20)
                        if not chunk:
                            break
                        n += len(chunk)
                        if n > max_bytes:
                            raise FetchError(f"contenu au-delà du plafond de {max_bytes} octets")
                        h.update(chunk)
                        fh.write(chunk)
                        self.budget.bytes += len(chunk)
                        if self.budget.bytes >= self.budget.caps.max_bytes or self.stop_flag():
                            raise BudgetExceeded("max-bytes" if not self.stop_flag() else "signal")
            except (BudgetExceeded, FetchError):
                tmp.unlink(missing_ok=True)
                raise
            except (ConnectionError, TimeoutError, OSError) as e:
                tmp.unlink(missing_ok=True)
                last_err = f"lecture interrompue : {e}"
                if attempt < self.retries:
                    self.sleep(self._backoff(attempt))
                    continue
                raise RetryLater(last_err, self._backoff(attempt + 2))
            finally:
                r.close()
            sha = h.hexdigest()
            changed = not (meta and meta.get("sha256") == sha)
            os.replace(tmp, dest)
            newmeta = {"url": url, "etag": r.headers.get("etag"), "last_modified": r.headers.get("last-modified"),
                       "sha256": sha, "bytes": n, "dest": str(dest), "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
            self._meta_path(url).write_text(json.dumps(newmeta), encoding="utf-8")
            self.log.event("http", url=url, status=200, bytes=n, sha256=sha[:16], changed=changed,
                           seconds=round(self.clock() - t0, 2), source=source.id)
            return Response(url, 200, dest, sha, n, False, changed, r.headers)
        raise RetryLater(last_err or "échec", self._backoff(self.retries + 1))
