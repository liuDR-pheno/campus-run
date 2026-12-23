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
    def call(cls,path,data=None,token=None,expected=200):
        headers={"Content-Type":"application/json"}
        if token:
            headers["Authorization"]="Bearer "+token
        req=Request(cls.url+("/api"+path if path else "/"),data=None if data is None else json.dumps(data).encode(),headers=headers)
        try:
            with urlopen(req,timeout=5) as r:
                status,body=r.status,r.read()
        except HTTPError as e:
            status,body=e.code,e.read()
        if status!=expected:
            raise AssertionError(f"{path}: {status} != {expected}: {body!r}")
        return json.loads(body) if path else body
    def login(self,user,secret="RunDemo2026"):
        return self.call("/login",{"id":user,"password":secret})["token"]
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
        saved=self.call("/records",one,student)
        self.assertEqual(saved["status"],"counted")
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
        rows={r["id"]:r for r in self.call("/records",token=student)}
        self.assertEqual(len(rows),4)
        self.assertEqual(rows["early-end"]["status"],"rejected")
        self.assertIn("距离不足",rows["early-end"]["reason"])
        self.assertEqual([rows[k]["status"] for k in ("run-1","run-2","missing-cadence")],["counted","rejected","pending"])
        self.assertIn("缺少步频",rows["missing-cadence"]["reason"])
        self.assertEqual(self.call("/progress",token=student)["total"],1)
        supplemented=record("missing-cadence",start+timedelta(days=1))
        self.assertEqual(self.call("/records",supplemented,student)["status"],"counted")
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
