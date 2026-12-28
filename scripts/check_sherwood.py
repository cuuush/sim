"""Reproduce the paired Sherwood broadcast table with Node 24 and a local git history.

    python3 scripts/check_sherwood.py > /tmp/sherwood.csv
    diff -u out/sherwood.csv /tmp/sherwood.csv

Optional --verify checks internal accounting on the published CSV without rerunning the RF engine.
"""
import csv
from io import StringIO
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BASE = "57c7725654a9285d0f416c63da42a9df0554de09"
CASES = {
    "old-day": ["--probe"],
    "old-night": ["--probe", "--night"],
    "new-day": ["--probe"],
    "new-night": ["--probe", "--night"],
    **{"compare-" + key: ["--" + key] for key in ["power", "old-carry", "outside"]},
    **{"series-" + key: ["--series", "--" + key] for key in ["fast", "experimental", "no-private-gps"]},
}


def collect():
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        # Extract the original web model and site data in isolation, without
        # modifying the working tree or using the current app's module cache.
        with tempfile.TemporaryFile() as archive:
            subprocess.run(["git", "archive", BASE, "web", "scripts"], cwd=ROOT, stdout=archive, check=True)
            archive.seek(0)
            subprocess.run(["tar", "-xf", "-"], cwd=tmp, stdin=archive, check=True)
        shutil.copyfile(ROOT / "scripts/sherwood.mjs", Path(tmp) / "scripts/sherwood.mjs")
        for case, flags in CASES.items():
            print(case, file=sys.stderr)
            output = subprocess.check_output(["node", "scripts/sherwood.mjs", *flags],
                                             cwd=tmp if case.startswith("old-") else ROOT, text=True)
            rows.extend(dict(run=case, **row) for row in csv.DictReader(StringIO(output)))
    return rows


def verify(rows):
    assert {r["run"] for r in rows} == CASES.keys()
    for case, flags in CASES.items():
        selection = [r for r in rows if r["run"] == case]
        primary = selection[0]["person"]
        times = list(range(10, 231, 20)) if "--series" in flags or "--probe" in flags else [130]
        for users in (250, 500):
            cases = [r for r in selection if int(r["users"]) == users and r["person"] == primary]
            assert sorted(int(r["at"]) for r in cases) == times, case
    for r in rows:
        misses = sum(int(r[k]) for k in ("weak", "locked", "collision", "half_duplex"))
        assert misses + int(r["received"]) + 1 == int(r["users"]), r
        assert int(r["outside"]) <= int(r["received"]), r
        assert r["live_received"] == r["received"], r
    print(f"{len(rows)} live and map delivery totals agree", file=sys.stderr)


if __name__ == "__main__":
    if sys.argv[1:] == ["--verify"]:
        with (ROOT / "out/sherwood.csv").open() as source:
            verify(list(csv.DictReader(source)))
    elif not sys.argv[1:]:
        runs = collect()
        writer = csv.DictWriter(sys.stdout, fieldnames=runs[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(runs)
        verify(runs)
    else:
        sys.exit(__doc__)
