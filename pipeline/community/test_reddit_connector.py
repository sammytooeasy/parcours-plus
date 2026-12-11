import os, sys, unittest
sys.path.insert(0, os.path.dirname(__file__))
import reddit_connector as rc

ENV = {"REDDIT_CONNECTOR_ENABLED": "1", "REDDIT_CLIENT_ID": "x", "REDDIT_CLIENT_SECRET": "y", "REDDIT_USER_AGENT": "z"}


class T(unittest.TestCase):
    def test_disabled_by_default(self):
        with self.assertRaises(rc.ConnectorDisabled):
            rc.check_enabled({})

    def test_needs_credentials(self):
        with self.assertRaises(rc.ConnectorDisabled):
            rc.check_enabled({"REDDIT_CONNECTOR_ENABLED": "1"})

    def test_enabled_flag_must_be_1(self):
        with self.assertRaises(rc.ConnectorDisabled):
            rc.check_enabled({**ENV, "REDDIT_CONNECTOR_ENABLED": "true"})

    def test_ok_when_configured(self):
        rc.check_enabled(ENV)

    def test_minimize_strips_personal_data(self):
        post = {"subreddit": "etudiants", "id": "abc123", "permalink": "/r/etudiants/comments/abc123/x/",
                "title": "Passerelle vers la deuxième année de kiné ?", "author": "someone", "selftext": "long body"}
        rec = rc.minimize(post, "passerelle_sante")
        self.assertEqual(set(rec), {"subreddit", "post_id_hash", "title_keywords", "topic", "url"})
        self.assertNotIn("abc123", str(rec["post_id_hash"]))
        self.assertNotIn("someone", str(rec))
        self.assertIn("passerelle", rec["title_keywords"])

    def test_minimize_rejects_bad_input(self):
        self.assertIsNone(rc.minimize({"subreddit": "a b", "id": "1", "permalink": "/r/x/"}, "t"))
        self.assertIsNone(rc.minimize({"id": "1"}, "t"))

    def test_dry_run_never_fetches(self):
        def boom(q, n):
            raise AssertionError("network")
        out = rc.collect([{"query": "q", "topic": "t"}], boom, dry_run=True, env=ENV)
        self.assertTrue(out[0]["dry_run"])

    def test_collect_refuses_when_disabled(self):
        with self.assertRaises(rc.ConnectorDisabled):
            rc.collect([{"query": "q"}], lambda q, n: [], env={})

    def test_collect_live_uses_injected_fetch(self):
        fake = lambda q, n: [{"subreddit": "france", "id": "p1", "permalink": "/r/france/comments/p1/t/", "title": "Admission parallèle", "author": "u"}]
        out = rc.collect([{"query": "q", "topic": "ap"}], fake, dry_run=False, env=ENV)
        self.assertEqual(len(out), 1)
        self.assertNotIn("author", out[0])

    def test_main_refuses_without_env(self):
        old = dict(os.environ)
        try:
            for k in list(os.environ):
                if k.startswith("REDDIT_"):
                    del os.environ[k]
            self.assertEqual(rc.main([]), 2)
        finally:
            os.environ.clear(); os.environ.update(old)


if __name__ == "__main__":
    unittest.main()
