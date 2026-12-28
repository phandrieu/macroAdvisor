"""Tests de la correspondance ancien code → nouveau code (db/renumbering.py, migration 0013)."""

import json
import re
import unittest

from db.connection import ROOT
from db.migrate import MIGRATIONS
from db.renumbering import CODES, current

OLD_CODE = re.compile(r"\bD-0\d{3}\b")


class RenumberingTests(unittest.TestCase):
    def test_codes_are_unique_and_follow_each_other(self):
        self.assertEqual([new for _, new, _ in CODES], [f"D-{number}" for number in range(1001, 1023)])
        self.assertEqual(len({old for old, _, _ in CODES}), 22)
        self.assertEqual(len({identifier for _, _, identifier in CODES}), 22)

    def test_text_is_translated_once(self):
        self.assertEqual(current("Voir D-0397 et EZ-BCE-DFR."), "Voir D-1015 et EZ-ECB-DFR.")
        self.assertEqual(current(current("D-0001")), "D-1001")
        for unchanged in ("D-0355", "D-00012", "BCE (site)", None, 3.5):
            self.assertEqual(current(unchanged), unchanged)

    def test_migration_has_the_same_table(self):
        sql = (MIGRATIONS / "0013_renumbering.sql").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r"\('(D-\d{4})', '(D-\d{4})', '([A-Z0-9-]+)'\)", sql), list(CODES))

    def test_project_uses_current_codes(self):
        series = json.loads((ROOT / "data/sources/api_sources.json").read_text(encoding="utf-8"))["series"]
        self.assertEqual({e["code"]: e["identifiant"] for e in series}, {new: identifier for _, new, identifier in CODES})
        for folder, pattern in (("engine", "*.*"), ("db/ingest", "*.py"), ("frontend", "**/*.ts*"), ("server", "*.ts"), ("mcp", "*.ts")):
            for path in (ROOT / folder).glob(pattern):
                if path.is_file():
                    self.assertEqual(OLD_CODE.findall(path.read_text(encoding="utf-8")), [], path)


if __name__ == "__main__":
    unittest.main()
