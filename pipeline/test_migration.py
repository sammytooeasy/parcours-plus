"""Contrôle statique de supabase/migrations/003_academic_kb.sql (pas de PostgreSQL local : vérifications structurelles)."""
import re
import unittest
from pathlib import Path

SQL = (Path(__file__).resolve().parents[1] / "supabase" / "migrations" / "003_academic_kb.sql").read_text(encoding="utf-8")
EXPECTED = ["institutions", "programmes", "academic_levels", "degrees", "admission_pathways", "eligibility_requirements", "competitions",
            "application_rules", "application_rule_versions", "pathway_edges", "admission_statistics", "scholarships", "sources", "source_versions",
            "discovered_opportunities", "verification_records", "research_jobs", "ingestion_logs"]
INTERNAL = {"source_versions", "discovered_opportunities", "verification_records", "research_jobs", "ingestion_logs"}


class MigrationTests(unittest.TestCase):
    def test_all_tables_exist_with_rls(self):
        created = re.findall(r"create table if not exists public\.(\w+)", SQL)
        self.assertEqual(sorted(created), sorted(EXPECTED))
        for t in EXPECTED:
            self.assertIn(f"alter table public.{t} enable row level security;", SQL, t)
            self.assertIn(f"revoke all on public.{t} from anon, authenticated;", SQL, t)

    def test_no_public_write_and_internal_tables_not_readable(self):
        self.assertNotRegex(SQL, r"(?i)for (insert|update|delete|all)\s+to\s+(anon|authenticated)")
        self.assertNotRegex(SQL, r"(?i)grant\s+(insert|update|delete|all)")
        for t in INTERNAL:
            self.assertNotIn(f"grant select on public.{t} ", SQL, t)
        for t in set(EXPECTED) - INTERNAL:
            self.assertIn(f"{t}_public_read", SQL, t)

    def test_additive_only_and_balanced(self):
        body = SQL.split("-- Retour arrière")[0]
        self.assertNotRegex(body, r"(?im)^\s*(drop table|truncate|alter table .* drop column|delete from)")
        self.assertEqual(body.count("("), body.count(")"))
        self.assertNotRegex(SQL, r"(?i)service_role|password|secret")

    def test_verified_requires_source(self):
        self.assertIn("check (status <> 'VERIFIED' or source_id is not null)", SQL)


if __name__ == "__main__":
    unittest.main()
