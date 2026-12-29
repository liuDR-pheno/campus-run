"""Repeatable acceptance smoke test against a temporary SQLite database."""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT=Path(__file__).resolve().parent

class CampusAcceptance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        cls.url=f"http://127.0.0.1:{port}"
        cls.process=subprocess.Popen([sys.executable,str(ROOT/"server.py")],
            env={**os.environ,"CAMPUS_HOST":"127.0.0.1","CAMPUS_PORT":str(port),
                 "CAMPUS_DB":str(Path(cls.temp.name)/"test.sqlite3"),"CAMPUS_DEMO":"1"},
            stdout=subprocess.DEVNULL)
        cls.addClassCleanup(cls.stop)
        for _ in range(100):
            try:
                cls.call("")
                break
            except URLError:
                time.sleep(.05)
        else:
            raise RuntimeError("测试服务未能启动")
    @classmethod
    def stop(cls):
        cls.process.terminate()
        cls.process.wait(timeout=5)
    @classmethod
    def call(cls,path,data=None,token=None,expected=200,timing_names=()):
        headers={"Content-Type":"application/json"}
        if token:
            headers["Authorization"]="Bearer "+token
        req=Request(cls.url+("/api"+path if path else "/"),data=None if data is None else json.dumps(data).encode(),headers=headers)
        try:
            with urlopen(req,timeout=5) as r:
                status,body=r.status,r.read()
                timing=r.headers.get("Server-Timing","")
        except HTTPError as e:
            status,body=e.code,e.read()
            timing=e.headers.get("Server-Timing","")
        if status!=expected:
            raise AssertionError(f"{path}: {status} != {expected}: {body!r}")
        for name in timing_names:
            if f"{name};dur=" not in timing:
                raise AssertionError(f"{path}: missing Server-Timing metric {name}: {timing!r}")
        return json.loads(body) if path else body
    def login(self,user,secret="RunDemo2026"):
        return self.call("/login",{"id":user,"password":secret})["token"]

    def wait_for_record(self, token, record_id, status, reason=None):
        deadline=time.monotonic()+5
        while True:
            record=self.call("/records/"+record_id,token=token)
            if record["status"]==status and (reason is None or reason in record["reason"]):
                return record
            if time.monotonic()>=deadline:
                self.fail(f"Record {record_id} did not reach {status}: {record['reason']}")
            time.sleep(.05)
    def test_conversational_plan(self):
        account={"id":"00999998","name":"智能计划测试","grade":"2024","sex":"male",
                 "password":"PlanTestAccount2026"}
        session=self.call("/register",account)["token"]
        course=self.call("/me",token=session)["availableCourse"]
        self.call("/bind",{"course":course},session)

        def send(message, **context):
            return self.call("/plan/assistant",{"message":message,**context},session)

        original=send("周三下午2-4有课，周五晚上有空，这周想跑两次")
        self.assertEqual(original["status"],"draft")
        self.assertEqual(len(original["items"]),2)
        friday=next(slot for slot in original["items"] if slot.startswith("2026-09-25"))
        self.assertGreaterEqual(friday[11:16],"18:00")
        revised=send("周五不行，换周六",draft=original["id"])
        self.assertEqual(revised["status"],"draft")
        self.assertEqual(len(revised["items"]),2)
        self.assertNotIn(friday,revised["items"])
        self.assertTrue(set(original["items"])-{friday}<=set(revised["items"]))
        self.assertTrue(any(slot.startswith("2026-09-26") for slot in revised["items"]))

        follow_up=send("再换到周日",draft=revised["id"])
        self.assertEqual(follow_up["status"],"clarify")
        self.assertIn("2026-09-26",follow_up["options"])
        final=send("再换到周日",draft=revised["id"],source="周六")
        self.assertEqual(final["status"],"draft")
        self.assertEqual(len(final["items"]),2)
        self.assertTrue(any(slot.startswith("2026-09-27") for slot in final["items"]))
        self.assertEqual(self.call("/plan",token=session)["version"],0)
        self.assertEqual(self.call("/plan/confirm",{"id":final["id"]},session)["items"],final["items"])

    def test_student_registration(self):
        account={"id":"00999999","name":"联调学生","grade":"2024","sex":"male",
                 "password":"StudentRegistration2026"}
        self.call("/register",dict(account,id="admin"),expected=400)
        registered=self.call("/register",dict(account,role="admin"))
        self.assertEqual(registered["role"],"student")
        token=registered["token"]
        profile=self.call("/me",token=token)
        self.assertEqual(profile["id"],account["id"])
        self.assertIsNone(profile["course"])
        self.call("/admin/rules",token=token,expected=403)
        self.call("/register",dict(account,password="OtherPassword2026"),expected=409)
        self.call("/logout",{},token)
        token=self.login(account["id"],account["password"])
        self.call("/bind",{"course":profile["availableCourse"]},token)
        self.assertEqual(self.call("/records",token=token),[])

    def test_joint_workflow(self):
        student=self.login("student")
        other=self.login("student2")
        admin=self.login("admin","ManageDemo2026")
        profile=self.call("/me",token=student)
        self.call("/records",token=student,expected=409)
        self.call("/admin/rules",token=student,expected=403)
        for session in (student,student,other):
            self.call("/bind",{"course":profile["availableCourse"]},session)
        cfg=self.call("/rules",token=student)
        start=datetime.fromisoformat(profile["clock"])
        vertices=[(34.215,117.131),(34.215,117.139),(34.220,117.139),(34.220,117.147),(34.215,117.147)]
        def record(key,dt,cadence=155):
            return {"id":key,"version":cfg["version"],"zone":"a","mode":"score","paused":False,
                    "completed":True,"cadence":cadence,"points":[[*p,(dt+timedelta(minutes=5*i)).isoformat()] for i,p in enumerate(vertices)]}
        one=record("run-1",start)
        saved=self.call("/records",one,student,timing_names=("app","body","prepare","db_wait","persist"))
        self.assertEqual((saved["status"],saved["reason"]),("pending","已接收，待认定"))
        with ThreadPoolExecutor(max_workers=10) as pool:
            results=list(pool.map(lambda _:self.call("/records",one,student),range(20)))
        self.assertTrue(all(r["id"]=="run-1" for r in results))
        self.call("/records",dict(one,cadence=160),student,expected=409)
        self.call("/records/run-1",token=other,expected=404)
        self.call("/records",record("run-2",start+timedelta(minutes=30)),student)
        short=record("early-end",start-timedelta(minutes=30),None)
        short["points"]=short["points"][:2]
        short["completed"]=False
        self.call("/records",short,student)
        self.call("/records",record("missing-cadence",start+timedelta(days=1),None),student)
        self.wait_for_record(student,"run-1","counted")
        self.wait_for_record(student,"run-2","rejected","仅认定当日首次完成")
        self.wait_for_record(student,"early-end","rejected","距离不足")
        self.wait_for_record(student,"missing-cadence","pending","缺少步频")
        rows={r["id"]:r for r in self.call("/records",token=student,timing_names=("app","read"))}
        self.assertEqual(len(rows),4)
        self.assertEqual(rows["early-end"]["status"],"rejected")
        self.assertIn("距离不足",rows["early-end"]["reason"])
        self.assertEqual([rows[k]["status"] for k in ("run-1","run-2","missing-cadence")],["counted","rejected","pending"])
        self.assertIn("缺少步频",rows["missing-cadence"]["reason"])
        self.assertEqual(self.call("/progress",token=student)["total"],1)
        supplemented=record("missing-cadence",start+timedelta(days=1))
        self.assertEqual(self.call("/records",supplemented,student)["status"],"pending")
        self.wait_for_record(student,"missing-cadence","counted")
        self.assertEqual(self.call("/records",supplemented,student)["status"],"counted")
        self.assertEqual(self.call("/progress",token=student)["total"],2)
        slots=[(start+timedelta(days=i,hours=1)).isoformat() for i in range(1,101)]
        self.assertEqual(self.call("/plan/draft",{"slots":[]},student)["status"],"unreachable")
        a=self.call("/plan/draft",{"slots":slots},student)
        self.assertGreaterEqual(len(a["items"]),38)
        self.call("/plan/cancel",{"id":a["id"]},student)
        self.assertEqual(self.call("/plan",token=student)["version"],0)
        drafts=[self.call("/plan/draft",{"slots":slots},student)["id"] for _ in range(2)]
        def save(key):
            try:
                return self.call("/plan/confirm",{"id":key},student)
            except AssertionError as e:
                if ": 409 " in str(e): return None
                raise
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes=list(pool.map(save,drafts))
        self.assertEqual(sum(x is not None for x in outcomes),1)
        pos=next(i for i,r in enumerate(outcomes) if r)
        self.assertEqual(save(drafts[pos]),outcomes[pos])
        published=self.call("/admin/rules",dict(cfg,radius=40),admin)
        self.assertEqual(published["version"],2)
        self.assertEqual(self.call("/admin/rules?version=1",token=admin),cfg)
        self.assertEqual(self.call("/records/run-1",token=student)["version"],1)
        decision={"id":"review-1","student":"student","record":"run-1","revision":rows["run-1"]["revision"],"action":"invalid","reason":"课程验收"}
        self.call("/admin/review",decision,admin)
        self.call("/admin/review",decision,admin)
        self.call("/admin/review",dict(decision,id="review-2"),admin,expected=409)
        self.assertEqual(self.call("/progress",token=student)["total"],1)
        self.assertEqual(sum(a["action"]=="review" for a in self.call("/admin/audit",token=admin)),1)
        self.call("/logout",{},student)
        self.call("/me",token=student,expected=401)

if __name__=="__main__":
    unittest.main(verbosity=2)
