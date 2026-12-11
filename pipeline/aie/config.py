"""Chemins et plafonds par défaut. Aucun secret : la pipeline n'en utilise aucun."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STATE_DIR = ROOT / "pipeline" / "state"
QUEUE_DB = STATE_DIR / "queue.db"
SOURCES_JSON = ROOT / "pipeline" / "sources.json"
RAW_DIR = ROOT / "data" / "raw"
OUT_DIR = ROOT / "data" / "opendata"
CACHE_DIR = ROOT / "research" / "overnight" / "cache"
LOG_DIR = ROOT / "research" / "overnight" / "logs"
SOURCES_CSV = ROOT / "research" / "overnight" / "SOURCES.csv"
KB_DIR = ROOT / "kb"

MAX_OUTPUT_BYTES = 25 * 1024 * 1024  # un fichier versionné reste < 25 Mo
MIN_INTERVAL_S = 1.0  # contrat : >= 1 s entre deux requêtes au même domaine
LEASE_S = 900  # un job RUNNING plus vieux que ce bail repasse en PENDING


@dataclass
class Caps:
    """Plafonds durs d'un run : le run s'arrête proprement quand l'un est atteint."""
    max_minutes: float = 30.0
    max_requests: int = 400
    max_bytes: int = 1_500_000_000
    disk_cap_bytes: int = 4_000_000_000
