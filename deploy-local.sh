#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ -f schedule-ocr.swift ]] && command -v swiftc >/dev/null; then
  ocr_dir="$HOME/Library/Application Support/CampusRun"
  mkdir -p "$ocr_dir"
  swiftc schedule-ocr.swift -o "$ocr_dir/schedule-ocr"
fi
export CAMPUS_SKIP_RUN_TIME="${CAMPUS_SKIP_RUN_TIME:-0}"
export CAMPUS_DEMO="${CAMPUS_DEMO:-1}"
python3 - <<'PY'
import os
import plistlib
import shutil
from pathlib import Path

source=Path.cwd()
dest=Path.home()/"Library/Application Support/CampusRun"
(dest/"data").mkdir(parents=True,exist_ok=True)
for name in ("server.py","plan_assistant.py"):
    shutil.copy2(source/name,dest)
shutil.copytree(source/"static",dest/"static",dirs_exist_ok=True)
agent=Path.home()/"Library/LaunchAgents/cn.edu.campusrunning.local.plist"
agent.parent.mkdir(parents=True,exist_ok=True)
config=dict(Label="cn.edu.campusrunning.local",
            ProgramArguments=["/usr/bin/python3",str(dest/"server.py")],
            WorkingDirectory=str(dest),RunAtLoad=True,KeepAlive=True,
            StandardOutPath=str(dest/"data/local.log"),
            StandardErrorPath=str(dest/"data/local-error.log"),
            EnvironmentVariables={"CAMPUS_HOST":"127.0.0.1","CAMPUS_PORT":"8765","CAMPUS_DEMO":os.environ["CAMPUS_DEMO"],"CAMPUS_SKIP_RUN_TIME":os.environ["CAMPUS_SKIP_RUN_TIME"]})
with agent.open("wb") as f:
    plistlib.dump(config,f)
PY
scope="gui/$(id -u)"
label=cn.edu.campusrunning.local
if launchctl print "$scope/$label" >/dev/null 2>&1; then
  launchctl bootout "$scope/$label"
fi
launchctl bootstrap "$scope" "$HOME/Library/LaunchAgents/$label.plist"
curl --fail --silent --retry 4 --retry-delay 1 --retry-connrefused -o /dev/null http://127.0.0.1:8765/
echo "校园跑已启动：http://127.0.0.1:8765/"
