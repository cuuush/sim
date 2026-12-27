"""From repo root run python3 scripts/run_camp_audit.py. Node 24 required."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from subprocess import run
import sys

seeds = (73171, 186053, 297157, 415817, 541363)
# Full movement, small networks, mass requests and normal daytime traffic.
cases = ("gradual", "rush", "day", "sparse", "small", "compact", "large", "exit", "lowTraffic", "adoption")
jobs = [(k, s) for k in cases for s in seeds[:5 if k in cases[:5] else 3]]


def one(job):
    mode, seed = job
    name = f"{mode}-{seed}"
    path = Path("out/raw/audit") / (name + ".csv")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w") as output:
        run(["node", "scripts/camp_audit.mjs", mode, str(seed)], check=True, stdout=output)
    print("Checked", name, flush=True)
    return path.read_text().splitlines()


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=int(sys.argv[1]) if len(sys.argv)>1 else 3) as pool:
        data = list(pool.map(one, jobs))
    columns = data[0][0]
    assert all(len(d)>1 and d[0]==columns for d in data)
    Path("out/camp-audit.csv").write_text(columns+"\n"+"".join(row+"\n" for d in data for row in d[1:]))
