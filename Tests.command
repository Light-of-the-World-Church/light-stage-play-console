#!/bin/bash
# Double-click: runs all the automatic tests (no sound, no ProPresenter, no change to any script).
cd "$(dirname "$0")"
tools/run_tests.sh
echo
read -n 1 -p "Press a key to close…"
