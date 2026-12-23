"""Run the four defect regressions with a temporary database."""
import os
import sqlite3
import subprocess
from pathlib import Path

from verify import CampusAcceptance


def main():
    for key in ("CAMPUS_MODEL_BASE_URL", "CAMPUS_MODEL_API_KEY", "CAMPUS_MODEL_API_KEY_FILE"):
        os.environ.pop(key, None)
    os.environ["CAMPUS_SKIP_RUN_TIME"] = "0"

    try:
        CampusAcceptance.setUpClass()
        env = {**os.environ, "CAMPUS_URL": CampusAcceptance.url}
        if env.get("CAMPUS_CAPTURE"):
            Path(env["CAMPUS_CAPTURE"]).mkdir(parents=True, exist_ok=True)
        subprocess.run(
            ["node", str(Path(__file__).with_name("verify-fixes.cjs"))],
            env=env,
            check=True,
        )
        account = ("student",)
        with sqlite3.connect(Path(CampusAcceptance.temp.name) / "test.sqlite3") as db:
            assert db.execute("SELECT count FROM login_failures WHERE uid=?", account).fetchone() == (5,)
            db.execute("UPDATE login_failures SET locked_until=1 WHERE uid=?", account)
        CampusAcceptance.call("/login", {"id": "student", "password": "RunDemo2026"})
        with sqlite3.connect(Path(CampusAcceptance.temp.name) / "test.sqlite3") as db:
            assert db.execute("SELECT count FROM login_failures WHERE uid=?", account).fetchone() is None
        print("PASS ACC-TC-015: expired lock allows login and resets failures")
    finally:
        CampusAcceptance.doClassCleanups()


if __name__ == "__main__":
    main()
