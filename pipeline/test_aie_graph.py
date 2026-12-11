import unittest

from aie.graph_build import build_graph, freshness, parse_levels


class GraphBuildTests(unittest.TestCase):
    def test_parse_levels(self):
        self.assertEqual(parse_levels("terminale"), ["terminale"])
        self.assertEqual(parse_levels("bac+3 à bac+8"), ["bac+3", "bac+4", "bac+5"])
        self.assertEqual(parse_levels("bac+1/bac+2"), ["bac+1", "bac+2"])
        self.assertEqual(parse_levels("bac+1 et plus"), ["bac+1", "bac+2", "bac+3", "bac+4", "bac+5"])
        self.assertEqual(parse_levels("emploi public"), [])

    def test_freshness_flags_old_verified(self):
        f = freshness("2026-2027", "VERIFIED")
        self.assertEqual(f["freshness"], "reconfirm")
        self.assertIn("à reconfirmer pour 2027", f["freshness_note"])
        self.assertEqual(freshness("2027-2028", "VERIFIED")["freshness"], "current")
        self.assertEqual(freshness("campagne 2027", "VERIFIED")["freshness"], "current")
        self.assertEqual(freshness("2027-2028", "DISCOVERED")["freshness"], "not_verified")

    def test_real_graph_builds_without_dangling(self):
        g = build_graph()
        ids = {n["id"] for n in g["nodes"]}
        self.assertTrue(all(e["from"] in ids and e["to"] in ids for e in g["edges"]))
        self.assertEqual(g["report"]["summary"]["dangling_institutions"], 0)
        for e in g["edges"]:
            if e["kind"] == "opportunity":
                self.assertIn("freshness", e)


if __name__ == "__main__":
    unittest.main()


class TestInvalidVerifiedIsDowngraded(unittest.TestCase):
    """Revue n°1 : une fiche VERIFIED invalide ne doit jamais devenir une arête VERIFIED."""

    def test_verified_without_eligibility_becomes_unverified(self):
        import json, tempfile, pathlib
        with tempfile.TemporaryDirectory() as d:
            kb = pathlib.Path(d)
            (kb / "pathways").mkdir()
            opp = {"id": "x-test", "type": "admission_sur_titre", "title": "t", "from": {"level": "bac+3"},
                   "to": {"institution_id": "inst-x", "programme": "P"}, "status": "VERIFIED",
                   "academic_year": "2027-2028", "eligibility": [], "last_verified": "2026-12-11"}
            (kb / "pathways" / "t.json").write_text(json.dumps({"discipline": "t", "opportunities": [opp]}))
            g = build_graph(institutions={"institutions": [{"id": "inst-x", "name": "X"}], "meta": {}}, kb_dir=kb)
            e = [x for x in g["edges"] if x.get("opportunity_id") == "x-test"]
            self.assertTrue(e)
            self.assertTrue(all(x["status"] == "UNVERIFIED" for x in e))
