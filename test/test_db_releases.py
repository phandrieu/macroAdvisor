"""Tests de la reconstitution des publications complètes (db/ingest/releases.py), sans base ni réseau. Chiffres inventés."""

import datetime as dt
import unittest
from decimal import Decimal

from db.ingest import releases, routes
from db.ingest.sources import Point

D = dt.date
OPEN = D(9999, 12, 31)


def point(month, value, start, end=OPEN):
    return Point(month, month, None if value is None else Decimal(str(value)), start, None, end)


class PlanReleasesTests(unittest.TestCase):
    def test_each_release_holds_every_month_even_unchanged(self):
        points = {"A": [point(D(2020, 10, 1), 10, D(2020, 11, 6)),                                        # jamais révisé
                        point(D(2020, 11, 1), 11, D(2020, 12, 4), D(2021, 1, 7)), point(D(2020, 11, 1), 12, D(2021, 1, 8)),
                        point(D(2020, 12, 1), 13, D(2021, 1, 8))]}
        plan = releases.plan_releases(points, D(2020, 12, 1))
        self.assertEqual([(r.day, r.kind, r.new_months) for r in plan],
                         [(D(2020, 11, 6), "baseline", 1), (D(2020, 12, 4), "regular", 1), (D(2021, 1, 8), "regular", 1)])
        self.assertEqual([len(r.values["A"]) for r in plan], [1, 2, 3])
        self.assertEqual((plan[1].values["A"][D(2020, 11, 1)], plan[2].values["A"][D(2020, 11, 1)]), (11, 12))

    def test_history_starts_with_the_last_release_before_the_first_day(self):
        points = {"A": [point(D(2020, 1, 1), 1, D(2020, 2, 7)), point(D(2020, 2, 1), 2, D(2020, 3, 6)), point(D(2020, 3, 1), 3, D(2020, 4, 3))]}
        self.assertEqual([r.day for r in releases.plan_releases(points, D(2020, 4, 1))], [D(2020, 3, 6), D(2020, 4, 3)])
        with self.assertRaises(releases.ReleaseError):
            releases.plan_releases(points, D(2020, 1, 1))

    def test_interim_two_months_and_unchanged_day(self):
        points = {"A": [point(D(2025, 9, 1), 1, D(2025, 10, 24), D(2025, 11, 2)), point(D(2025, 9, 1), 5, D(2025, 11, 3)),
                        point(D(2025, 10, 1), None, D(2025, 12, 18)), point(D(2025, 11, 1), 3, D(2025, 12, 18), D(2025, 12, 28)),
                        point(D(2025, 11, 1), 3, D(2025, 12, 29))]}                                       # même valeur : pas de publication
        plan = releases.plan_releases(points, D(2025, 11, 1))
        self.assertEqual([(r.kind, r.new_months) for r in plan], [("baseline", 1), ("interim", 1), ("regular", 2)])
        self.assertIsNone(plan[2].values["A"][D(2025, 10, 1)])

    def test_withdrawn_value_and_unordered_answer(self):
        """Une valeur retirée par le producteur disparaît, et l'ordre des lignes d'ALFRED ne compte pas."""
        points = {"A": [point(D(2021, 1, 1), 2, D(2021, 3, 5)), point(D(2021, 1, 1), 1, D(2021, 2, 5), D(2021, 3, 4)),
                        point(D(2020, 12, 1), 9, D(2021, 2, 5), D(2021, 3, 4))]}
        plan = releases.plan_releases(points, D(2021, 3, 1))
        self.assertEqual(plan[1].values["A"], {D(2021, 1, 1): 2})

    def test_yearly_revision_is_deduced_from_old_months_changed_early_in_the_year(self):
        def yearly(day, month, newest):
            before, after = {"A": {month: Decimal(1)}}, {"A": {month: Decimal(2), newest: Decimal(3)}}
            return releases.is_yearly(day, newest, before, after)

        self.assertTrue(yearly(D(2021, 2, 5), D(2020, 6, 1), D(2021, 1, 1)))
        self.assertFalse(yearly(D(2021, 2, 5), D(2020, 11, 1), D(2021, 1, 1)))     # 3e estimation ordinaire
        self.assertFalse(yearly(D(2021, 6, 4), D(2020, 6, 1), D(2021, 5, 1)))      # hors du début d'année
        self.assertFalse(releases.is_yearly(D(2021, 2, 5), D(2021, 1, 1), {"A": {}}, {"A": {D(2020, 6, 1): Decimal(2)}}))

    def test_only_the_same_day_is_dated_by_our_clock(self):
        now = dt.datetime(2021, 5, 7, 14, tzinfo=dt.timezone.utc)
        self.assertEqual(releases.published_text(D(2021, 5, 7), now), ("2021-05-07T14:00:00+00:00", True))
        self.assertEqual(releases.published_text(D(2021, 5, 6), now), ("2021-05-06", False))
        # 3 h UTC le 8 mai : encore le 7 mai à New York.
        self.assertTrue(releases.published_text(D(2021, 5, 7), dt.datetime(2021, 5, 8, 3, 59, tzinfo=dt.timezone.utc))[1])
        self.assertFalse(releases.published_text(D(2021, 5, 7), dt.datetime(2021, 5, 8, 4, tzinfo=dt.timezone.utc))[1])

    def test_declared_groups_follow_the_routes(self):
        by_code = routes.by_code()
        for name, group in routes.RELEASE_GROUPS.items():
            self.assertFalse(group["active"], f"{name} : l'activation est une décision de l'équipe, à prendre dans sa propre PR")
            self.assertEqual({by_code[c]["adapter"] for c in group["codes"]}, {"fred_alfred"})
            self.assertEqual(len({by_code[c]["supplier"] for c in group["codes"]}), 1)
            self.assertIsNone(routes.active_group(group["codes"][0]))


if __name__ == "__main__":
    unittest.main()
