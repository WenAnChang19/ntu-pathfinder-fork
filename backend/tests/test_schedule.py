"""執行方式：在 backend 目錄執行 python -m unittest tests.test_schedule。"""
import unittest

from app.seed_data import COURSE_INDEX, PATHS
from app.services import check_plan, suggest_schedule


class TestSchedule(unittest.TestCase):
    def test_ai_from_sophomore_to_graduation(self):
        ai = next(path for path in PATHS if path["id"] == "ai-engineer")
        plan = suggest_schedule(COURSE_INDEX, ai, [], "大二上", "上", 6)
        self.assertEqual(plan["unscheduled"], [])
        report = check_plan(COURSE_INDEX, [], plan["semesters"], min_credits=0)
        self.assertEqual(sum(sem["credits"] for sem in report["semesters"]), 47)
        self.assertEqual(report["summary"]["warning"], 0)
        self.assertTrue(report["ok"])
        self.assertIn("rl", plan["semesters"][4]["course_ids"])

    def test_all_paths_account_for_every_course(self):
        for path in PATHS:
            expected = {cid for stage in path["stages"] for cid in stage["course_ids"]}
            for completed, start, term, count in [([], "大一上", "上", 8), (["prog"], "大三下", "下", 3)]:
                with self.subTest(path=path["id"], start=start):
                    plan = suggest_schedule(COURSE_INDEX, path, completed, start, term, count, 12, 14)
                    report = check_plan(COURSE_INDEX, completed, plan["semesters"], 0, 12, 14)
                    self.assertTrue(report["ok"])
                    for sem in report["semesters"]:
                        self.assertLessEqual(sem["workload"], 14)
                        self.assertFalse(any(issue["kind"] in ("term", "duplicate") for issue in sem["issues"]))
                    placed = [cid for sem in plan["semesters"] for cid in sem["course_ids"]]
                    missing = [item["course_id"] for item in plan["unscheduled"]]
                    self.assertCountEqual(placed + missing, expected - set(completed))

    def test_outdated_path_reports_unknown_course(self):
        path = {"stages": [{"course_ids": ["unknown", "unknown"]}]}
        plan = suggest_schedule(COURSE_INDEX, path, [], "大一下", "下", 2)
        self.assertEqual([item["course_id"] for item in plan["unscheduled"]], ["unknown"])

    def test_missing_prerequisite_survives_closed_semester(self):
        path = {"stages": [{"course_ids": ["calc2"]}]}
        plan = suggest_schedule(COURSE_INDEX, path, [], "大一下", "下", 2)
        self.assertIn(COURSE_INDEX["calc1"]["name"], plan["unscheduled"][0]["reason"])

    def test_preserve_only_slot_for_required_course(self):
        path = {"stages": [{"course_ids": ["prog", "calc1", "calc2"]}]}
        plan = suggest_schedule(COURSE_INDEX, path, [], "大一上", "上", 2, max_credits=4)
        self.assertEqual([s["course_ids"] for s in plan["semesters"]], [["calc1"], ["calc2"]])
        self.assertIn("學分", plan["unscheduled"][0]["reason"])
