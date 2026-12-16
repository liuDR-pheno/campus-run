"""Score regression checks against the same temporary HTTP service as verify.py."""
import json
import time
import unittest
from datetime import datetime, timedelta

import verify


class ScoreAcceptance(verify.CampusAcceptance):
    # Run the original joint workflow separately on its own database.
    test_joint_workflow = None

    def test_score_lifecycle(self):
        student = self.login("student")
        admin = self.login("admin", "ManageDemo2026")
        profile = self.call("/me", token=student)
        self.call("/bind", {"course":profile["availableCourse"]}, student)
        start = datetime.fromisoformat(profile["clock"])
        vertices = [(34.215,117.131), (34.215,117.139), (34.220,117.139),
                    (34.220,117.147), (34.215,117.147)]

        def submit(key, days=0, minutes=0, **changes):
            base = start + timedelta(days=days, minutes=minutes)
            points = [[*p,(base+timedelta(minutes=5*i)).isoformat()] for i,p in enumerate(vertices)]
            data = dict(id=key,version=1,zone="a",mode="score",paused=False,
                        completed=True,cadence=155,points=points)
            data.update(changes)
            self.call("/records",data,student)
            for _ in range(80):
                row = self.call("/records/"+key,token=student)
                if row["status"] != "pending":
                    return row
                time.sleep(.025)
            self.fail("认定超时")

        def progress(week="2026-09-21"):
            result = self.call("/progress?week="+week,token=student)
            plan = self.call("/plan/progress?week="+week,token=student)
            self.assertEqual({k:v for k,v in result.items() if k!="records"},plan)
            return result

        self.assertEqual(progress()["week"],0)
        self.call("/progress?student=student2",token=student,expected=403)
        self.call("/progress?week=2027-02-01",token=student,expected=400)
        self.call("/progress?term=other",token=student,expected=404)
        self.assertEqual(progress("2026-12-31")["weekEnd"],"2026-12-31")
        self.assertEqual(submit("later",minutes=40)["status"],"counted")
        first = submit("earlier")
        self.assertEqual(first["status"],"counted")
        self.assertEqual(self.call("/records/later",token=student)["reasonCodes"],["DAILY_LIMIT"])
        self.assertEqual(progress()["percent"],2.5)
        optional = submit("no-sensor",1,cadence=None)
        self.assertEqual(optional["status"],"counted")
        self.assertIn("设备未提供步频",optional["reason"])
        self.assertEqual(submit("no-sensor",1,cadence=None)["revision"],optional["revision"])
        submit("third",2)
        self.assertTrue(progress()["weekMet"])
        bad = submit("bad",3,mode="group",paused=True,cadence=39,onCampus=False,abnormal=True)
        self.assertEqual(set(bad["reasonCodes"]),{"MODE","PAUSED","CADENCE","OFF_CAMPUS","ABNORMAL"})
        paused = submit("paused",4,paused=True,pauseBreaks=[1])
        self.assertIn("PAUSED",paused["reasonCodes"])
        self.assertLess(paused["distance"],first["distance"])
        submit("next",7)
        self.assertEqual(progress("2026-09-28")["week"],1)
        self.assertEqual(progress()["total"],4)

        decision = dict(id="approval",student="student",exemption="approved")
        self.call("/admin/score-profile",decision,student,expected=403)
        self.call("/admin/score-profile",decision,admin)
        self.assertEqual(progress()["targetState"],"exempt")
        self.assertEqual(progress()["total"],0)
        self.call("/admin/score-profile",dict(decision,id="restore",exemption=None),admin)
        self.call("/admin/score-profile",decision,admin)
        self.assertEqual(progress()["total"],4)
        first = self.call("/records/earlier",token=student)
        previous = progress()["revision"]
        review = dict(id="sanction",action="cheat",student="student",record="earlier",
                      reason="课程复核决定",revision=first["revision"])
        self.call("/admin/review",review,admin)
        self.call("/admin/review",review,admin)
        result = progress()
        self.assertNotEqual(previous,result["revision"])
        self.assertEqual((result["total"],result["week"]),(0,0))
        self.assertEqual(progress("2026-09-28")["week"],0)
        self.assertIn("课程复核决定",result["message"])
        self.assertEqual(submit("after",8)["reasonCodes"],["SANCTION"])
        audits = self.call("/admin/audit",token=admin)
        changes = json.loads(next(a["changes"] for a in audits if a["id"]=="sanction"))
        self.assertEqual(sum(r["status"]=="counted" for r in changes["before"]),4)
        self.assertTrue(all(r["status"]=="rejected" for r in changes["after"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
