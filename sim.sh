#!/bin/sh
# Run a Python entry point with the efmesh-ingest venv (meshtastic protobufs,
# cryptography) and the ingest repo on the path. Waits for the shared Mac's
# 1-min load to drop under 12 first, then runs under nice -n 10.
# Charts use /usr/bin/python3 (matplotlib), see plots.py.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
INGEST=${INGEST_DIR:-$HOME/code/efmesh-ingest}
PYTHON=${PYTHON:-$INGEST/.venv/bin/python}
waited=0
while [ "$(uname -s)" = Darwin ] && [ "${NO_WAIT:-0}" != 1 ]; do
  load=$(sysctl -n vm.loadavg | awk '{print $2}')
  awk "BEGIN{exit !($load < 12)}" && break
  [ $waited -ge 7200 ] && { echo "ABORT: load $load >= 12 for 2 h" >&2; exit 2; }
  [ $((waited % 300)) -eq 0 ] && echo "load $load >= 12, waiting" >&2
  sleep 30; waited=$((waited + 30))
done
cd "$HERE"
PYTHONPATH="$HERE:$INGEST" exec nice -n 10 "$PYTHON" "$@"
