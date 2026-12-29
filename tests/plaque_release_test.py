"""Regression for the plaque translation path from a draft to the site export."""

import json
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools" / "kb"))
import plaque_release  # noqa: E402


class PlaqueReleaseTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        schema = plaque_release.ROOT / "tools/kb/schema.sql"
        self.db.executescript(schema.read_text(encoding="utf-8"))
        self.db.executescript("""
            INSERT INTO source (id, key, kind) VALUES (1, 'book:example', 'book');
            INSERT INTO entity (id, entity_type, source_file, local_id)
            VALUES ('TB/plaque:one', 'plaque', 'plaques.json', 'one');
            INSERT INTO claim (id, entity_id, claim_type, lang, value, source_id, quote, status, visibility)
            VALUES (1, 'TB/plaque:one', 'description', 'en', 'A documented translation.',
                    1, 'A verbatim archival quote.', 'draft', 'private');
        """)
        self.base = b'{"items":[{"id":"one","d":{"ru":"Legacy"}}]}'
        self.selection = {"metadata": {}, "claims": []}

    def approve(self):
        self.db.execute("UPDATE claim SET status='verified', visibility='public' WHERE id=1")
        self.selection["claims"] = [plaque_release.public_claim(self.db, 1)]

    def test_draft_stays_out_and_approval_can_be_exported(self):
        self.assertEqual(plaque_release.build(self.base, self.selection), self.base)
        with self.assertRaisesRegex(ValueError, "approved public"):
            plaque_release.public_claim(self.db, 1)
        self.db.execute("UPDATE claim SET status='verified' WHERE id=1")
        with self.assertRaisesRegex(ValueError, "approved public"):
            plaque_release.public_claim(self.db, 1)
        self.approve()
        output = plaque_release.build(self.base, self.selection)
        self.assertEqual(
            json.loads(output)["items"][0]["d"],
            {"ru": "Legacy", "en": "A documented translation."},
        )
        plaque_release.check_site(output, output)

    def test_approved_claim_requires_source_and_quote(self):
        self.approve()
        self.db.execute("UPDATE claim SET source_id=NULL WHERE id=1")
        with self.assertRaisesRegex(ValueError, "with a source"):
            plaque_release.public_claim(self.db, 1)
        self.db.execute("UPDATE claim SET source_id=1, quote=' ' WHERE id=1")
        with self.assertRaisesRegex(ValueError, "quotation"):
            plaque_release.public_claim(self.db, 1)

    def test_manual_site_edit_and_removals_fail(self):
        self.approve()
        output = plaque_release.build(self.base, self.selection)
        with self.assertRaisesRegex(ValueError, r"one\.d\.en: site differs"):
            plaque_release.check_site(output, output.replace(b"A documented translation.", b"Manual edit."))
        with self.assertRaisesRegex(ValueError, r"one\.d\.en would disappear"):
            plaque_release.check_site(output, self.base)
        with self.assertRaisesRegex(ValueError, "plaque one would disappear"):
            plaque_release.check_site(output, b'{"items":[]}')

    def test_description_cannot_use_metadata_path(self):
        self.selection["metadata"]["one"] = {"d": {"en": "Manual edit."}}
        with self.assertRaisesRegex(ValueError, "descriptions require a selected claim"):
            plaque_release.build(self.base, self.selection)

    def test_retired_duplicate_requires_allowlist_and_survivor(self):
        dup_base = b'{"items":[{"id":"one","d":{"ru":"Main"}},{"id":"dup_one","d":{"ru":"Dup"}}]}'
        sel = {
            "metadata": {},
            "retired": {"dup_one": {"merged_into": "one", "reason": "dup"}},
            "claims": [],
        }
        with self.assertRaisesRegex(ValueError, "missing matching removal_allowlist"):
            plaque_release.build(dup_base, sel)


if __name__ == "__main__":
    unittest.main()
